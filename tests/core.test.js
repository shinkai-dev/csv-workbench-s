'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {
  isSupportedFileName,
  timestampedExportName,
  fileNameFromPath,
  isLargeFile,
  LARGE_FILE_BYTES,
  normalizeUriForCompare,
  sameFileIdentity
} = require('../lib/helpers');

const root = path.join(__dirname, '..');
const context = {
  window: {},
  document: { documentElement: { lang: 'ja' } },
  TextDecoder,
  console
};
context.globalThis = context;
vm.createContext(context);

for (const file of ['csv-parser.js', 'encoding.js', 'filter.js', 'sort.js', 'exporter.js']) {
  const code = fs.readFileSync(path.join(root, 'webview', 'js', file), 'utf8');
  vm.runInContext(code, context, { filename: file });
}

const { CSVParser, EncodingUtil, FilterUtil, SortUtil, Exporter } = context.window;
let passed = 0;
function eq(actual, expected) {
  assert.strictEqual(JSON.stringify(actual), JSON.stringify(expected));
}
function check(name, fn) {
  fn();
  passed++;
  console.log(`ok ${passed} - ${name}`);
}

check('parses quoted commas, quotes, and line breaks', () => {
  eq(
    CSVParser.parseCSV('id,name,note\r\n001,"A, B","say ""hi""\nnext"\r\n002,C,plain', ','),
    [
      ['id', 'name', 'note'],
      ['001', 'A, B', 'say "hi"\nnext'],
      ['002', 'C', 'plain']
    ]
  );
});

check('parses TSV and pads short rows', () => {
  eq(
    CSVParser.parseCSV('a\tb\tc\n1\t2\n3\t4\t5\n', '\t'),
    [['a', 'b', 'c'], ['1', '2', ''], ['3', '4', '5']]
  );
});

check('supports CR-only line endings', () => {
  eq(
    CSVParser.parseCSV('a,b\r1,2\r3,4', ','),
    [['a', 'b'], ['1', '2'], ['3', '4']]
  );
});

check('rejects an unclosed quoted field', () => {
  assert.throws(() => CSVParser.parseCSV('a,b\n"broken,2', ','), /引用符/);
});

check('preferred delimiter wins when present', () => {
  assert.strictEqual(CSVParser.detectDelimiter('a;b,c\n1;2,3', ','), ',');
  assert.strictEqual(CSVParser.detectDelimiter('a\tb,c\n1\t2,3', '\t'), '\t');
});

check('falls back to semicolon detection for a CSV without commas', () => {
  assert.strictEqual(CSVParser.detectDelimiter('a;b;c\n1;2;3', ','), ';');
});

check('semicolon detection wins over comma decimals in values', () => {
  assert.strictEqual(
    CSVParser.detectDelimiter('id;name;amount;note\n001;Alice;1,25;comma decimal\n002;Bob;2,50;plain', ','),
    ';'
  );
});

check('pipe detection wins over commas in values', () => {
  assert.strictEqual(
    CSVParser.detectDelimiter('id|name|note\n001|Alice|comma, inside\n002|Bob|plain', ','),
    '|'
  );
});

check('auto-detects Shift_JIS when bytes are not valid UTF-8', () => {
  // 名前,値 / あ,1 in Shift_JIS
  const bytes = new Uint8Array([
    0x96, 0xbc, 0x91, 0x4f, 0x2c, 0x92, 0x6c, 0x0a,
    0x82, 0xa0, 0x2c, 0x31
  ]);
  const decoded = EncodingUtil.decode(bytes.buffer, 'auto');
  assert.strictEqual(decoded.encoding, 'Shift_JIS / CP932');
  eq(CSVParser.parseCSV(decoded.text, ','), [['名前', '値'], ['あ', '1']]);
});

check('decodes UTF-8 BOM', () => {
  const bytes = new TextEncoder().encode('\uFEFFid,name\n001,A');
  const decoded = EncodingUtil.decode(bytes.buffer, 'auto');
  assert.strictEqual(decoded.encoding, 'UTF-8');
  eq(CSVParser.parseCSV(decoded.text, ','), [['id', 'name'], ['001', 'A']]);
});

check('filter combines search, selected values, and numeric condition', () => {
  const rows = [
    Object.assign(['001', 'apple', '10'], { __rid: 1 }),
    Object.assign(['002', 'banana', '3'], { __rid: 2 }),
    Object.assign(['003', 'apricot', '20'], { __rid: 3 })
  ];
  const filters = new Map([
    ['2', { selected: null, condition: { kind: 'number', op1: 'gte', val1: '10', second: false } }]
  ]);
  const result = FilterUtil.apply(rows, 'ap', filters, (row, col) => row[col]);
  eq(result.map((row) => row[0]), ['001', '003']);
});

check('sort keeps blanks last in both directions', () => {
  const rows = [
    Object.assign(['b'], { __rid: 1 }),
    Object.assign([''], { __rid: 2 }),
    Object.assign(['a'], { __rid: 3 })
  ];
  const value = (row, col) => row[col];
  eq(SortUtil.apply(rows, 0, 'asc', value).map((row) => row[0]), ['a', 'b', '']);
  eq(SortUtil.apply(rows, 0, 'desc', value).map((row) => row[0]), ['b', 'a', '']);
});

check('export serialization quotes only when needed by default', () => {
  assert.strictEqual(
    Exporter.serialize([['001', 'A, B'], ['002', 'say "hi"']], ',', { newline: 'lf' }),
    '001,"A, B"\n002,"say ""hi"""'
  );
});

check('export serialization supports quote-all and TSV', () => {
  assert.strictEqual(
    Exporter.serialize([['a', 'b']], '\t', { quoteMode: 'all', newline: 'lf' }),
    '"a"\t"b"'
  );
});

check('unsafe fields are detected for quote-none export', () => {
  assert.strictEqual(Exporter.hasUnsafeFields([['a,b']], ','), true);
  assert.strictEqual(Exporter.hasUnsafeFields([['ab']], ','), false);
});

check('supported file names are CSV and TSV only', () => {
  assert.strictEqual(isSupportedFileName('data.csv'), true);
  assert.strictEqual(isSupportedFileName('data.TSV'), true);
  assert.strictEqual(isSupportedFileName('data.json'), false);
  assert.strictEqual(isSupportedFileName('data.txt'), false);
});

check('export file name includes a timestamp', () => {
  const date = new Date(2026, 11, 6, 15, 5, 26);
  assert.strictEqual(timestampedExportName('sales.csv', 'csv', date), 'sales_20261206-150526.csv');
  assert.strictEqual(timestampedExportName('sales.tsv', 'csv', date), 'sales_20261206-150526.csv');
});

check('export defaults follow an all-quoted BOM LF source', () => {
  eq(
    Exporter.detectDefaults('"id","name"\n"001","A"', ',', { hasBom: true }),
    { format: 'csv', quoteMode: 'all', bom: true, newline: 'lf' }
  );
});

check('export defaults follow an unquoted CRLF source', () => {
  eq(
    Exporter.detectDefaults('id,name\r\n001,A\r\n', ',', { hasBom: false }),
    { format: 'csv', quoteMode: 'none', bom: false, newline: 'crlf' }
  );
});

check('export defaults use minimal quotes for a mixed source', () => {
  eq(
    Exporter.detectDefaults('id,note\n001,"A, B"', ',', { hasBom: false }),
    { format: 'csv', quoteMode: 'minimal', bom: false, newline: 'lf' }
  );
});

check('export defaults follow TSV format', () => {
  eq(
    Exporter.detectDefaults('id\tname\n001\tA', '\t', { hasBom: false }),
    { format: 'tsv', quoteMode: 'none', bom: false, newline: 'lf' }
  );
});

check('semicolon source exports safely as comma CSV', () => {
  eq(
    Exporter.detectDefaults('id;note\n001;A, B', ';', { hasBom: false }),
    { format: 'csv', quoteMode: 'minimal', bom: false, newline: 'lf' }
  );
});

check('export defaults keep quote-all when empty fields are unquoted', () => {
  eq(
    Exporter.detectDefaults('"id","name","note"\r\n"001","Alice",\r\n\r\n', ',', { hasBom: false }),
    { format: 'csv', quoteMode: 'all', bom: false, newline: 'crlf' }
  );
});

check('export defaults use quote-all when text fields are quoted', () => {
  eq(
    Exporter.detectDefaults('"id","name","amount"\n"001","Alice",1200', ',', { hasBom: false }),
    { format: 'csv', quoteMode: 'all', bom: false, newline: 'lf' }
  );
});

check('export defaults match the parser for quotes after spaces', () => {
  eq(CSVParser.parseCSV('id, "name"\n1, "Alice"', ','), [['id', ' "name"'], ['1', ' "Alice"']]);
  eq(
    Exporter.detectDefaults('id, "name"\n1, "Alice"', ',', { hasBom: false }),
    { format: 'csv', quoteMode: 'none', bom: false, newline: 'lf' }
  );
});

check('keeps a trailing quoted empty value', () => {
  eq(CSVParser.parseCSV('x\n""\n', ','), [['x'], ['']]);
  eq(CSVParser.parseCSV('x\n\n', ','), [['x'], ['']]);
  eq(CSVParser.parseCSV('x\n', ','), [['x']]);
});

check('manual tab delimiter option matches the app mapping', () => {
  const html = fs.readFileSync(path.join(root, 'webview', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'webview', 'js', 'app.js'), 'utf8');
  assert.ok(html.includes('<option value="\\t">'));
  assert.ok(app.includes("if (delimiter === '\\\\t') delimiter = '\\t';"));
});

check('host helpers handle percent names and large files', () => {
  assert.strictEqual(fileNameFromPath('/tmp/100%20.csv'), '100%20.csv');
  assert.strictEqual(isLargeFile(LARGE_FILE_BYTES), false);
  assert.strictEqual(isLargeFile(LARGE_FILE_BYTES + 1), true);
});

check('host guards cover symlinks, overwrite, and nonce generation', () => {
  const extension = fs.readFileSync(path.join(root, 'extension.js'), 'utf8');
  assert.ok(extension.includes('stat.type & vscode.FileType.File'));
  assert.ok(extension.includes('await isSameFile(target, state.uri)'));
  assert.ok(extension.includes("status: 'blocked'"));
  assert.ok(extension.includes('crypto.randomBytes(24)'));
});

check('overwrite guard compares case and file identity', () => {
  assert.strictEqual(
    normalizeUriForCompare('file:///tmp/Data.csv', 'darwin'),
    normalizeUriForCompare('file:///tmp/data.csv', 'darwin')
  );
  assert.notStrictEqual(
    normalizeUriForCompare('file:///tmp/Data.csv', 'linux'),
    normalizeUriForCompare('file:///tmp/data.csv', 'linux')
  );
  assert.strictEqual(sameFileIdentity({ dev: 1, ino: 2 }, { dev: 1, ino: 2 }), true);
  assert.strictEqual(sameFileIdentity({ dev: 1, ino: 2 }, { dev: 1, ino: 3 }), false);
});

check('tab extension wins over thousands separators in a TSV', () => {
  const rows = ['id\tamount\ttotal'];
  for (let i = 0; i < 12; i++) rows.push(`00${i}\t1,234,567\t2,345,678`);
  assert.strictEqual(CSVParser.detectDelimiter(rows.join('\n'), '\t'), '\t');
});

check('keeps a final empty field without a trailing newline', () => {
  eq(CSVParser.parseCSV('x\n""', ','), [['x'], ['']]);
  eq(CSVParser.parseCSV('""', ','), [['']]);
  eq(CSVParser.parseCSV('', ','), []);
});

check('rejects characters after a closing quote', () => {
  assert.throws(() => CSVParser.parseCSV('id,name\n1,"Alice"unexpected', ','), /閉じ引用符/);
});

check('export defaults count quoted empty fields', () => {
  eq(
    Exporter.detectDefaults('""\n""', ',', { hasBom: false }),
    { format: 'csv', quoteMode: 'all', bom: false, newline: 'lf' }
  );
});

check('auto-detects EUC-JP, ISO-2022-JP, and UTF-16 without BOM', () => {
  const expected = 'id,名前,金額\n001,山田太郎,1200\n002,佐藤花子,3400\n';
  const samples = [
    ['EUC-JP', [105,100,44,204,190,193,176,44,182,226,179,219,10,48,48,49,44,187,179,197,196,194,192,207,186,44,49,50,48,48,10,48,48,50,44,186,180,198,163,178,214,187,210,44,51,52,48,48,10]],
    ['ISO-2022-JP', [105,100,44,27,36,66,76,62,65,48,27,40,66,44,27,36,66,54,98,51,91,27,40,66,10,48,48,49,44,27,36,66,59,51,69,68,66,64,79,58,27,40,66,44,49,50,48,48,10,48,48,50,44,27,36,66,58,52,70,35,50,86,59,82,27,40,66,44,51,52,48,48,10]],
    ['UTF-16LE', [105,0,100,0,44,0,13,84,77,82,44,0,209,145,77,152,10,0,48,0,48,0,49,0,44,0,113,92,48,117,42,89,206,144,44,0,49,0,50,0,48,0,48,0,10,0,48,0,48,0,50,0,44,0,80,79,228,133,177,130,80,91,44,0,51,0,52,0,48,0,48,0,10,0]],
    ['UTF-16BE', [0,105,0,100,0,44,84,13,82,77,0,44,145,209,152,77,0,10,0,48,0,48,0,49,0,44,92,113,117,48,89,42,144,206,0,44,0,49,0,50,0,48,0,48,0,10,0,48,0,48,0,50,0,44,79,80,133,228,130,177,91,80,0,44,0,51,0,52,0,48,0,48,0,10]]
  ];
  for (const [encoding, bytes] of samples) {
    const decoded = EncodingUtil.decode(new Uint8Array(bytes).buffer, 'auto');
    assert.strictEqual(decoded.encoding, encoding);
    assert.strictEqual(decoded.text, expected);
    assert.strictEqual(decoded.hasReplacement, false);
  }
  const shiftJis = [105,100,44,150,188,145,79,44,139,224,138,122,10,48,48,49,44,142,82,147,99,145,190,152,89,44,49,50,48,48,10,48,48,50,44,141,178,147,161,137,212,142,113,44,51,52,48,48,10];
  const decoded = EncodingUtil.decode(new Uint8Array(shiftJis).buffer, 'auto');
  assert.strictEqual(decoded.encoding, 'Shift_JIS / CP932');
  assert.strictEqual(decoded.text, expected);
});

check('mixed column sort uses one comparison rule', () => {
  const rows = [['1e1'], ['9'], ['1z']].map((row, i) => { row.__rid = i; return row; });
  eq(SortUtil.apply(rows, 0, 'asc', (row, col) => row[col]).map((row) => row[0]), ['1e1', '1z', '9']);
  const numeric = [['10'], ['9'], ['']].map((row, i) => { row.__rid = i; return row; });
  eq(SortUtil.apply(numeric, 0, 'asc', (row, col) => row[col]).map((row) => row[0]), ['9', '10', '']);
});

check('host watches recreated files and restores panels', () => {
  const extension = fs.readFileSync(path.join(root, 'extension.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'webview', 'js', 'app.js'), 'utf8');
  assert.ok(extension.includes('watcher.onDidCreate'));
  assert.ok(extension.includes('registerWebviewPanelSerializer'));
  assert.ok(app.includes('vscode.setState'));
  assert.ok(app.includes('if (loaded && data.reload && !lastReplacementWarning)'));
  assert.ok(extension.includes("'loadFailed'"));
});


check('ragged comma rows win over semicolons in values', () => {
  const rows = ['id,name,note,extra,more'];
  for (let i = 0; i < 10; i++) {
    rows.push(i % 2 ? `${i},Alice,hello;world` : `${i},Alice,hello;world,x,y`);
  }
  assert.strictEqual(CSVParser.detectDelimiter(rows.join('\n'), ','), ',');
});

check('spaces after a closing quote stay in the value', () => {
  eq(CSVParser.parseCSV('"a" ,b\n"1" ,2', ','), [['a ', 'b'], ['1 ', '2']]);
  assert.throws(() => CSVParser.parseCSV('"a" x,b', ','), /閉じ引用符/);
});

check('escape bytes inside UTF-8 do not trigger ISO-2022-JP', () => {
  const head = new TextEncoder().encode('id,name,note\n001,');
  const name = new TextEncoder().encode('山田');
  const bytes = new Uint8Array([...head, ...name, 44, 0x1b, 0x24, 0x42, 10]);
  const decoded = EncodingUtil.decode(bytes.buffer, 'auto');
  assert.strictEqual(decoded.encoding, 'UTF-8');
  assert.ok(decoded.text.includes('山田'));
});

check('Shift_JIS halfwidth kana is not read as EUC-JP', () => {
  const bytes = new Uint8Array([105,100,44,110,97,109,101,10,48,48,49,44,177,178,179,180,181,10,48,48,50,44,182,183,184,185,186,10]);
  const decoded = EncodingUtil.decode(bytes.buffer, 'auto');
  assert.strictEqual(decoded.encoding, 'Shift_JIS / CP932');
});


check('large EUC-JP detection survives the sample boundary', () => {
  const head = [105,100,44,204,190,193,176,10,120,120,120,120,120,44,187,179,197,196,194,192,207,186,10];
  const row = [48,48,49,44,187,179,197,196,194,192,207,186,44,49,50,48,48,10];
  const bytes = new Uint8Array(head.length + row.length * 6000);
  bytes.set(head, 0);
  for (let i = 0; i < 6000; i++) bytes.set(row, head.length + i * row.length);
  const decoded = EncodingUtil.decode(bytes.buffer, 'auto');
  assert.strictEqual(decoded.encoding, 'EUC-JP');
  assert.strictEqual(decoded.hasReplacement, false);
});


check('i18n keys match between ja and en', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'webview/js/i18n.js'), 'utf8');
  const ja = src.split('ja:{')[1].split('},\n  en:{')[0];
  const en = src.split('en:{')[1];
  const keys = (b) => [...b.matchAll(/(\w+):'/g)].map((m) => m[1]).sort();
  assert.deepStrictEqual(keys(ja), keys(en));
});

check('late Japanese and exact big integers', () => {
  const rows = ['9007199254740993', '9007199254740992'].map((v, i) => {
    const r = [v]; r.__rid = i; return r;
  });
  const sorted = SortUtil.apply(rows, 0, 'asc', (r) => r[0]).map((r) => r[0]);
  assert.deepStrictEqual(sorted, ['9007199254740992', '9007199254740993']);
  const title = Array.from({ length: 12 }, (_, i) => 'title ' + i).join('\n') +
    '\nid;name\n001;Alice\n002;Bob\n';
  assert.strictEqual(CSVParser.detectDelimiter(title, ','), ';');
});

check('huge exponents compare without expansion', () => {
  assert.ok(FilterUtil.compareNumbers('1e999999999', '2e999999999') < 0);
  assert.ok(FilterUtil.compareNumbers('1e-999999999', '0') > 0);
  assert.strictEqual(FilterUtil.compareNumbers('1.0e10', '10000000000'), 0);
  const rows = ['1e999999999', '2', '1e-999999999'].map((v, i) => {
    const r = [v]; r.__rid = i; return r;
  });
  assert.deepStrictEqual(
    SortUtil.apply(rows, 0, 'asc', (r) => r[0]).map((r) => r[0]),
    ['1e-999999999', '2', '1e999999999']
  );
});

check('confirmReparse allowlist accepts the literal tab option value', () => {
  const extension = fs.readFileSync(path.join(root, 'extension.js'), 'utf8');
  assert.ok(extension.includes("['auto', ',', '\\t', ';', '|']"));
});

console.log(`\n${passed} tests passed`);
