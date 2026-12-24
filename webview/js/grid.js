(function(){
  const $=id=>document.getElementById(id);let rows=[],headers=[],rawHeaders=[],headerOn=true,fileEncoding='',fileDelimiter=',',edits=new Map(),filters=new Map(),sortCol=null,sortDir='desc',globalQuery='',delimiter=',',fileBase='data',activeCell=null,filterPop=null,fileChangedFlag=false,fileDeletedFlag=false;
  const CHUNK=500;let visible=[],renderedCount=CHUNK;
  const key=(rid,col)=>rid+':'+col;function value(r,c){return edits.has(key(r.__rid,c))?edits.get(key(r.__rid,c)):r[c]??'';}
  function dataRows(){return rows.slice(headerOn?1:0);}function shownRows(){let list=dataRows();list=FilterUtil.apply(list,globalQuery,filters,value);return SortUtil.apply(list,sortCol,sortDir,value);}
  function notify(msg){const n=$('notice');if(n.dataset.persistent==='true')return;n.textContent=msg;n.hidden=false;clearTimeout(n._noticeTimer);n._noticeTimer=setTimeout(()=>n.hidden=true,2600);}
  const colWidths=new Map();
  function renderFileState(){
    const labels={',':'commaDelimited','\t':'tabDelimited',';':'semicolonDelimited','|':'pipeDelimited'};
    $('fileState').textContent=fileEncoding+' · '+I18n.t(labels[fileDelimiter]||'commaDelimited')+(fileDeletedFlag?' · '+I18n.t('fileDeletedShort'):fileChangedFlag?' · '+I18n.t('fileChangedShort'):'');
    $('fileState').classList.toggle('alert',fileChangedFlag||fileDeletedFlag);
  }
  function columnLabel(c){return document.documentElement.lang==='ja'?'列 '+(c+1):'Column '+(c+1);}
  function editedColumns(){const set=new Set();for(const k of edits.keys())set.add(Number(k.split(':')[1]));return set;}
  function displayWidth(text){let n=0;for(const ch of String(text??'').slice(0,200))n+=ch.codePointAt(0)>255?2:1;return n;}
  function estimateWidths(){colWidths.clear();const sample=rows.slice(0,201);headers.forEach((h,c)=>{let max=displayWidth(h);for(const r of sample)max=Math.max(max,displayWidth(value(r,c)));colWidths.set(c,Math.max(100,Math.min(320,36+max*8)));});}
  function renderHead(){
    const table=$('dataTable');let cg=table.querySelector('colgroup');if(cg)cg.remove();cg=document.createElement('colgroup');const rowCol=document.createElement('col');rowCol.style.width='64px';cg.append(rowCol);headers.forEach((_,c)=>{const col=document.createElement('col');col.style.width=(colWidths.get(c)||180)+'px';cg.append(col);});table.insertBefore(cg,table.firstChild);
    const head=$('tableHead');head.innerHTML='';const tr=document.createElement('tr');const rn=document.createElement('th');rn.scope='col';rn.textContent=I18n.t('row');tr.append(rn);
    const editedCols=editedColumns();headers.forEach((h,c)=>{const th=document.createElement('th');th.scope='col';if(editedCols.has(c)){th.classList.add('edited-column');th.title=I18n.t('editedColumn');}th.setAttribute('aria-sort',sortCol===c?(sortDir==='asc'?'ascending':'descending'):'none');const label=document.createElement('span');label.className='head-label';label.textContent=h||columnLabel(c);label.title=I18n.t('sort');th.append(label);if(!editedCols.has(c))th.title=I18n.t('sort');th.addEventListener('click',()=>{if(sortCol!==c){sortCol=c;sortDir='desc';}else if(sortDir==='desc')sortDir='asc';else if(sortDir==='asc'){sortCol=null;sortDir='desc';}render(true);});if(sortCol===c){const mark=document.createElement('span');mark.className='sort-mark';mark.textContent=sortDir==='asc'?'▲':'▼';mark.setAttribute('aria-hidden','true');th.append(mark);}
      th.oncontextmenu=e=>{if(edits.has(key(0,c))){e.preventDefault();showContext(e.clientX,e.clientY,0,c);}};
      const fb=document.createElement('button');fb.className='filter-button'+(filters.has(String(c))?' active':'');fb.innerHTML='<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 3h12L9.5 8v4l-3 1V8L2 3z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';fb.title=I18n.t('filter');fb.setAttribute('aria-label',I18n.t('filter')+': '+(h||columnLabel(c)));fb.setAttribute('aria-pressed',filters.has(String(c))?'true':'false');fb.onclick=e=>{e.stopPropagation();openFilter(c,fb);};th.append(fb);
      const grip=document.createElement('span');grip.className='column-resizer';grip.title=settingsTextResize();grip.onclick=e=>e.stopPropagation();grip.onpointerdown=e=>{e.preventDefault();e.stopPropagation();const x=e.clientX,start=colWidths.get(c)||180;grip.setPointerCapture(e.pointerId);let raf=0;const move=ev=>{if(raf)return;raf=requestAnimationFrame(()=>{raf=0;const w=Math.max(80,Math.min(800,start+ev.clientX-x));colWidths.set(c,w);const col=cg.children[c+1];if(col)col.style.width=w+'px';});};const up=()=>{grip.removeEventListener('pointermove',move);grip.removeEventListener('pointerup',up);grip.removeEventListener('pointercancel',up);};grip.addEventListener('pointermove',move);grip.addEventListener('pointerup',up);grip.addEventListener('pointercancel',up);};th.append(grip);tr.append(th);});head.append(tr);
  }
  function settingsTextResize(){return I18n.t('resizeColumn');}
  function appendRows(start,end){
    const body=$('tableBody'),fragment=document.createDocumentFragment();
    for(let i=start;i<end;i++){
      const r=visible[i],tr=document.createElement('tr');
      const num=document.createElement('th');num.scope='row';num.className='row-number';
      num.textContent=String(r.__rid+1-(headerOn?1:0));tr.append(num);
      for(let c=0;c<headers.length;c++){
        const td=document.createElement('td'),v=String(value(r,c)??'');
        td.textContent=v;td.title=v;
        if(edits.has(key(r.__rid,c))){td.classList.add('edited');td.setAttribute('aria-label',v+' ('+I18n.t('editedCell')+')');}
        td.dataset.rid=r.__rid;td.dataset.col=c;
        td.ondblclick=()=>editCell(td,r.__rid,c);
        td.oncontextmenu=e=>{e.preventDefault();if(edits.has(key(r.__rid,c)))showContext(e.clientX,e.clientY,r.__rid,c);};
        tr.append(td);
      }
      fragment.append(tr);
    }
    body.append(fragment);
  }
  function renderStatus(){
    const lang=document.documentElement.lang||'ja';
    $('statusRows').textContent=Math.max(0,rows.length-(headerOn?1:0)).toLocaleString(lang)+' '+I18n.t('rows');
    $('statusColumns').textContent=headers.length+' '+I18n.t('columns');
    $('statusFiltered').textContent=I18n.t('display')+' '+visible.length.toLocaleString(lang)+' '+I18n.t('rows');
    $('statusModified').textContent=I18n.t('modified')+' '+edits.size+' '+I18n.t('cells');
    $('statusSort').textContent=sortCol===null?I18n.t('noSort'):I18n.t('sort')+': '+(headers[sortCol]||columnLabel(sortCol))+' '+(sortDir==='asc'?I18n.t('ascending'):I18n.t('descending'));
    $('statusSort').title=$('statusSort').textContent;
  }
  function render(reset){
    const viewport=$('tableViewport'),keepScroll=reset?0:viewport.scrollTop;
    if(reset)renderedCount=CHUNK;
    visible=shownRows();renderHead();
    const body=$('tableBody');body.innerHTML='';
    appendRows(0,Math.min(renderedCount,visible.length));
    if(!reset)viewport.scrollTop=keepScroll;else viewport.scrollTop=0;
    renderStatus();
  }
  $('tableViewport').addEventListener('scroll',()=>{
    const el=$('tableViewport');
    if(renderedCount<visible.length&&el.scrollTop+el.clientHeight>=el.scrollHeight-600){
      const start=renderedCount;
      renderedCount=Math.min(visible.length,renderedCount+CHUNK);
      appendRows(start,renderedCount);
    }
  });
  function editCell(td,rid,col){if(td.querySelector('textarea'))return;const old=value(rows[rid],col),input=document.createElement('textarea');input.rows=2;input.className='cell-editor';input.value=old;td.textContent='';td.append(input);input.focus();input.select();let done=false;function finish(save){if(done)return;done=true;const next=input.value;if(save){if(next===String(rows[rid][col]??''))edits.delete(key(rid,col));else edits.set(key(rid,col),next);}render();}input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();finish(true);}if(e.key==='Escape'){e.preventDefault();finish(false);} };input.onblur=()=>finish(true);}
  function showContext(x,y,rid,col){activeCell={rid,col};const m=$('contextMenu');m.hidden=false;m.style.left=Math.min(x,innerWidth-180)+'px';m.style.top=Math.min(y,innerHeight-50)+'px';$('restoreCell').focus();}
  function closeContext(){$('contextMenu').hidden=true;activeCell=null;}
  $('restoreCell').onclick=()=>{if(activeCell)edits.delete(key(activeCell.rid,activeCell.col));closeContext();buildHeaders();render();};document.addEventListener('click',e=>{if(!e.target.closest('#contextMenu'))closeContext();});
  function openFilter(col,anchor){
    closeFilter();
    filterCol=col;const colKey=String(col),pop=document.createElement('div');
    pop.className='filter-pop';pop.setAttribute('role','dialog');pop.setAttribute('aria-label',I18n.t('filter'));filterPop=pop;
    const unique=[...new Set(dataRows().map(r=>String(value(r,col))))].sort((a,b)=>a.localeCompare(b,document.documentElement.lang||'ja',{numeric:true}));
    const numericValues=unique.filter(v=>v.trim()!=='');
    const isNumeric=numericValues.length>0&&numericValues.every(v=>/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(v.trim())&&Number.isFinite(Number(v)));
    const kind=isNumeric?'number':'text';
    const old=filters.get(colKey);const oldFilter=old instanceof Set?{selected:new Set(old),condition:null}:(old||{});
    let selected=oldFilter.selected instanceof Set?new Set(oldFilter.selected):new Set(unique);
    const oldCondition=oldFilter.condition||null;
    const section=document.createElement('section');section.className='filter-condition-section';
    const heading=document.createElement('div');heading.className='filter-section-title';heading.textContent=I18n.t('conditionFilter')+' · '+I18n.t(kind==='number'?'numberFilter':'textFilter');section.append(heading);
    const operatorOptions=kind==='number'?[['eq','equal'],['ne','notEqual'],['gt','greaterThan'],['gte','greaterOrEqual'],['lt','lessThan'],['lte','lessOrEqual'],['between','between']]:[['eq','equal'],['ne','notEqual'],['starts','startsWith'],['ends','endsWith'],['contains','contains'],['notContains','notContains']];
    function makeSelect(options,selectedValue){const el=document.createElement('select');options.forEach(([v,k])=>{const o=document.createElement('option');o.value=v;o.textContent=I18n.t(k);el.append(o);});el.value=selectedValue;return el;}
    const op1=makeSelect(operatorOptions,oldCondition?.op1||(kind==='number'?'gte':'contains'));
    const val1=document.createElement('input');val1.type='text';val1.className='filter-condition-value';val1.placeholder=I18n.t('conditionValue');val1.value=oldCondition?.val1??'';
    const val1b=document.createElement('input');val1b.type='text';val1b.className='filter-condition-value';val1b.placeholder=I18n.t('upperValue');val1b.value=oldCondition?.val1b??'';
    const row1=document.createElement('div');row1.className='filter-condition-row';row1.append(op1,val1);section.append(row1);
    const row1b=document.createElement('div');row1b.className='filter-condition-row filter-range-row';row1b.append(document.createTextNode(I18n.t('to')),val1b);section.append(row1b);
    const secondToggle=document.createElement('label');secondToggle.className='filter-second-toggle';const secondCheck=document.createElement('input');secondCheck.type='checkbox';secondCheck.checked=!!oldCondition?.second;secondToggle.append(secondCheck,document.createTextNode(I18n.t('addCondition')));section.append(secondToggle);
    const join=makeSelect([['and','and'],['or','or']],oldCondition?.join||'and');join.className='filter-join';
    const op2=makeSelect(operatorOptions,oldCondition?.op2||(kind==='number'?'lte':'ends'));
    const val2=document.createElement('input');val2.type='text';val2.className='filter-condition-value';val2.placeholder=I18n.t('conditionValue');val2.value=oldCondition?.val2??'';
    const val2b=document.createElement('input');val2b.type='text';val2b.className='filter-condition-value';val2b.placeholder=I18n.t('upperValue');val2b.value=oldCondition?.val2b??'';
    const secondArea=document.createElement('div');secondArea.className='filter-second-area';secondArea.append(join);const row2=document.createElement('div');row2.className='filter-condition-row';row2.append(op2,val2);secondArea.append(row2);const row2b=document.createElement('div');row2b.className='filter-condition-row filter-range-row';row2b.append(document.createTextNode(I18n.t('to')),val2b);secondArea.append(row2b);section.append(secondArea);
    function updateRangeRows(){row1b.hidden=op1.value!=='between';row2b.hidden=!secondCheck.checked||op2.value!=='between';secondArea.hidden=!secondCheck.checked;}
    op1.onchange=updateRangeRows;op2.onchange=updateRangeRows;secondCheck.onchange=updateRangeRows;updateRangeRows();pop.append(section);
    const divider=document.createElement('div');divider.className='filter-section-divider';pop.append(divider);
    const valueHeading=document.createElement('div');valueHeading.className='filter-section-title';valueHeading.textContent=I18n.t('valueFilter');pop.append(valueHeading);
    const search=document.createElement('input');search.type='search';search.placeholder=I18n.t('filterSearch');search.setAttribute('aria-label',I18n.t('filterSearch'));pop.append(search);
    const actions=document.createElement('div');actions.className='filter-actions';const all=document.createElement('button');all.type='button';all.textContent=I18n.t('selectAll');const none=document.createElement('button');none.type='button';none.textContent=I18n.t('selectNone');actions.append(all,none);pop.append(actions);
    const list=document.createElement('div');list.className='filter-values';pop.append(list);
    function fill(){list.innerHTML='';const q=search.value.toLocaleLowerCase();let count=0,shown=0;for(const v of unique){if(q&&!v.toLocaleLowerCase().includes(q))continue;count++;if(shown>=500)break;shown++;const lab=document.createElement('label'),cb=document.createElement('input'),span=document.createElement('span');cb.type='checkbox';cb.checked=selected.has(v);cb.onchange=()=>{if(cb.checked)selected.add(v);else selected.delete(v);};span.textContent=v===''?I18n.t('blank'):v;lab.append(cb,span);list.append(lab);}if(!count){const empty=document.createElement('div');empty.className='filter-empty';empty.textContent=I18n.t('noValues');list.append(empty);}else if(count>shown){const note=document.createElement('div');note.className='filter-empty';note.textContent=I18n.t('tooManyValues');list.append(note);}}
    search.oninput=fill;
    const matching=()=>{const q=search.value.toLocaleLowerCase();return q?unique.filter(v=>v.toLocaleLowerCase().includes(q)):unique;};
    all.onclick=()=>{matching().forEach(v=>selected.add(v));fill();};
    none.onclick=()=>{matching().forEach(v=>selected.delete(v));fill();};
    const footer=document.createElement('div');footer.className='filter-modal-footer';const cancel=document.createElement('button');cancel.type='button';cancel.className='filter-cancel';cancel.textContent=I18n.t('cancel');const apply=document.createElement('button');apply.type='button';apply.className='filter-apply';apply.textContent=I18n.t('apply');footer.append(cancel,apply);pop.append(footer);
    function readCondition(){const active1=val1.value.trim()!=='';const active2=secondCheck.checked&&val2.value.trim()!=='';if(!active1&&!active2)return null;if(active1&&kind==='number'&&!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(val1.value.trim()))throw new Error(I18n.t('invalidNumber'));if(active1&&op1.value==='between'&&(!val1b.value.trim()||!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(val1b.value.trim())))throw new Error(I18n.t('invalidNumber'));if(active2&&kind==='number'&&!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(val2.value.trim()))throw new Error(I18n.t('invalidNumber'));if(active2&&op2.value==='between'&&(!val2b.value.trim()||!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(val2b.value.trim())))throw new Error(I18n.t('invalidNumber'));const c={kind,op1:op1.value,val1:val1.value,val1b:val1b.value,second:active2,join:join.value,op2:op2.value,val2:val2.value,val2b:val2b.value};if(!active1){c.op1=c.op2;c.val1=c.val2;c.val1b=c.val2b;c.second=false;}return c;}
    apply.onclick=()=>{try{const condition=readCondition();if(search.value.trim()&&selected.size===unique.length)selected=new Set(matching());const allSelected=selected.size===unique.length&&unique.every(v=>selected.has(v)); if(allSelected&&!condition)filters.delete(colKey);else filters.set(colKey,{selected:allSelected?null:new Set(selected),condition});closeFilter();render(true);const btn=document.querySelectorAll('#tableHead .filter-button')[col];if(btn)btn.focus();}catch(e){notify(e.message);}};
    cancel.onclick=()=>closeFilter(true);fill();document.body.append(pop);
    const rect=anchor.getBoundingClientRect();pop.style.left=Math.max(8,Math.min(rect.left,innerWidth-pop.offsetWidth-8))+'px';pop.style.top=Math.max(8,Math.min(rect.bottom+4,innerHeight-500))+'px';
    search.focus();
  }
  let filterCol=null;
  function closeFilter(restoreFocus){if(filterPop){filterPop.remove();filterPop=null;if(restoreFocus&&filterCol!==null){const btn=document.querySelectorAll('#tableHead .filter-button')[filterCol];if(btn)btn.focus();}filterCol=null;}}
  document.addEventListener('pointerdown',e=>{if(filterPop&&!filterPop.contains(e.target)&&!e.target.closest('.filter-button'))closeFilter();},true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&filterPop)closeFilter(true);if(e.key==='Escape')closeContext();});
  function buildHeaders(){
    let width=0;
    for(const r of rows)width=Math.max(width,r.length);
    rawHeaders=headerOn?(rows[0]||[]).map((v,c)=>edits.has(key(0,c))?edits.get(key(0,c)):v):[];
    while(rawHeaders.length<width)rawHeaders.push('');
    headers=Array.from({length:width},(_,i)=>headerOn?(rawHeaders[i]||columnLabel(i)):columnLabel(i));
  }
  function load(parsed,name,enc,delim){
    rows=parsed.map((r,i)=>{const a=r.slice();a.__rid=i;return a;});
    fileBase=name.replace(/\.[^.]+$/,'')||'data';
    headerOn=$('headerToggle').checked;
    delimiter=delim;fileEncoding=enc;fileDelimiter=delim;fileChangedFlag=false;fileDeletedFlag=false;
    buildHeaders();
    edits.clear();filters.clear();sortCol=null;sortDir='desc';globalQuery='';
    $('globalSearch').value='';
    estimateWidths();
    $('fileName').textContent=name;$('fileName').title=name;
    renderFileState();
    $('emptyState').hidden=true;
    $('tableViewport').hidden=false;
    $('tableViewport').style.display='block';
    $('exportButton').disabled=false;
    render(true);
  }
  window.GridApp={
    refreshLanguage:()=>{buildHeaders();renderFileState();if(edits.size)render(false);else{renderHead();renderStatus();}},
    load,
    getRows:()=>rows,
    headers:()=>headers,
    headerOn:()=>headerOn,
    edits,filters,value,
    modifiedCount:()=>edits.size,
    setFileChanged:()=>{fileChangedFlag=true;fileDeletedFlag=false;renderFileState();},
    setFileDeleted:()=>{fileDeletedFlag=true;renderFileState();},
    exportRows:()=>{
      visible=shownRows();
      const out=visible.map(r=>headers.map((_,c)=>value(r,c)));
      if(headerOn)out.unshift(headers.map((_,c)=>rawHeaders[c]??''));
      return out;
    },
    getDelimiter:()=>delimiter,
    getFileBase:()=>fileBase,
    setSearch:q=>{globalQuery=q||'';render(true);},
    clearFilters:()=>{filters.clear();globalQuery='';render(true);},
    clearSort:()=>{sortCol=null;sortDir='desc';render(true);},
    visibleCount:()=>visible.length+(headerOn?1:0),
    setHeader:on=>{
      if(!rows.length)return;
      const cleared=filters.size>0||sortCol!==null;
      headerOn=on;buildHeaders();filters.clear();sortCol=null;sortDir='desc';render(true);
      if(cleared)notify(I18n.t('headerToggleCleared'));
    }
  };
})();
