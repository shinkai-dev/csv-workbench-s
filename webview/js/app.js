(function () {
  const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;
  const $ = (id) => document.getElementById(id);
  let currentBuffer = null;
  let currentName = '';
  let searchTimer = null;
  let lastEncoding = 'auto';
  let lastDelimiter = 'auto';
  const defaults = { language: 'ja', theme: 'dark', fontSize: 'medium' };
  let settings = { ...defaults };

  function message(text) {
    const notice = $('notice');
    notice.textContent = text;
    notice.hidden = false;
    clearTimeout(message.timer);
    message.timer = setTimeout(() => { notice.hidden = true; }, 4200);
  }
  function saveSettings() {
    if (vscode) vscode.postMessage({ type: 'saveSettings', settings });
  }
  function applySettings(persist) {
    I18n.setLanguage(settings.language);
    document.body.dataset.theme = settings.theme;
    document.body.dataset.fontSize = settings.fontSize;
    $('languageSelect').value = settings.language;
    $('themeSelect').value = settings.theme;
    $('fontSizeSelect').value = settings.fontSize;
    renderLanguage();
    if (persist) saveSettings();
  }
  function renderLanguage() {
    const t = I18n.t;
    const map = {
      reloadButton: 'reload', settingsLabel: 'settings', settingsTitle: 'settings',
      exportFormatLabel: 'exportFormat', exportFormatHint: 'exportFormatHint',
      exportQuoteLabel: 'exportQuote', exportQuoteHint: 'exportQuoteHint',
      exportBomLabel: 'exportBom', exportBomHint: 'exportBomHint', exportBomText: 'exportBomText',
      exportNewlineLabel: 'exportNewline', exportVisibleHint: 'exportVisibleHint',
      exportWarning: 'exportWarning', exportTitle: 'exportTitle', exportDescription: 'exportDescription',
      cancelExport: 'exportCancel', confirmExport: 'exportSave', settingsDescription: 'settingsDescription',
      languageSettingLabel: 'language', languageSettingHint: 'languageHint',
      themeSettingLabel: 'theme', themeSettingHint: 'themeHint',
      fontSettingLabel: 'fontSize', fontSettingHint: 'fontHint', settingsSavedHint: 'saved',
      doneSettings: 'done', encodingLabel: 'encoding', delimiterLabel: 'delimiter',
      headerToggleLabel: 'header', clearFilters: 'clearFilters', clearSort: 'clearSort',
      exportButton: 'save', emptyTitle: 'emptyTitle', emptyDescription: 'emptyDescription', emptyHint: 'emptyHint'
    };
    for (const [id, key] of Object.entries(map)) {
      const el = $(id);
      if (el) el.textContent = t(key);
    }
    $('settingsButton').title = t('settings');
    $('reloadButton').title = t('reloadHint');
    $('restoreCell').textContent = '↶ ' + t('restore');
    $('closeSettings').ariaLabel = t('close');
    $('closeExport').ariaLabel = t('close');
    $('globalSearch').placeholder = t('search');
    $('globalSearch').ariaLabel = t('search');
    if (!currentName) $('fileName').textContent = t('loading');
    if ($('fileState').dataset.loaded !== 'true') $('fileState').textContent = t('noFile');
    const ja = settings.language === 'ja';
    $('encodingSelect').options[0].text = ja ? '自動判定' : 'Auto detect';
    $('delimiterSelect').options[0].text = ja ? '自動判定' : 'Auto detect';
    $('delimiterSelect').options[1].text = ja ? 'カンマ (,)' : 'Comma (,)';
    $('delimiterSelect').options[2].text = ja ? 'タブ (TSV)' : 'Tab (TSV)';
    $('delimiterSelect').options[3].text = ja ? 'セミコロン (;)' : 'Semicolon (;)';
    $('delimiterSelect').options[4].text = ja ? 'パイプ (|)' : 'Pipe (|)';
    $('exportFormat').setAttribute('aria-label', t('exportFormat'));
    $('exportQuote').options[0].text = t('quoteMinimal');
    $('exportQuote').options[1].text = t('quoteAll');
    $('exportQuote').options[2].text = t('quoteNone');
    $('exportNewline').options[0].text = 'CRLF' + (ja ? '（Windows）' : ' (Windows)');
    $('exportNewline').options[1].text = 'LF' + (ja ? '（Unix）' : ' (Unix)');
    $('themeSelect').options[0].text = ja ? 'ダーク' : 'Dark';
    $('themeSelect').options[1].text = ja ? 'ライト' : 'Light';
    $('themeSelect').options[2].text = ja ? 'ハイコントラスト' : 'High contrast';
    $('fontSizeSelect').options[0].text = ja ? '小' : 'Small';
    $('fontSizeSelect').options[1].text = ja ? '標準' : 'Medium';
    $('fontSizeSelect').options[2].text = ja ? '大' : 'Large';
  }
  function preferredDelimiter() {
    return /\.tsv$/i.test(currentName) ? '\t' : ',';
  }
  function parseFile() {
    if (!currentBuffer) return;
    try {
      const decoded = EncodingUtil.decode(currentBuffer, $('encodingSelect').value);
      let delimiter = $('delimiterSelect').value;
      if (delimiter === 'auto') delimiter = CSVParser.detectDelimiter(decoded.text, preferredDelimiter());
      if (delimiter === '\\t') delimiter = '\t';
      const parsed = CSVParser.parseCSV(decoded.text, delimiter);
      if (!parsed.length) throw new Error(I18n.t('noData'));
      GridApp.load(parsed, currentName, decoded.encoding, delimiter);
      applyExportDefaults(decoded.text, delimiter);
      lastEncoding = $('encodingSelect').value;
      lastDelimiter = $('delimiterSelect').value;
      $('fileState').dataset.loaded = 'true';
    } catch (error) {
      message(error.message || String(error));
    }
  }
  function sourceHasBom() {
    if (!currentBuffer) return false;
    const bytes = new Uint8Array(currentBuffer);
    return (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) ||
      (bytes[0] === 0xff && bytes[1] === 0xfe) ||
      (bytes[0] === 0xfe && bytes[1] === 0xff);
  }
  function applyExportDefaults(text, delimiter) {
    const defaults = Exporter.detectDefaults(text, delimiter, { hasBom: sourceHasBom() });
    $('exportFormat').value = defaults.format;
    $('exportQuote').value = defaults.quoteMode;
    $('exportBom').checked = defaults.bom;
    $('exportNewline').value = defaults.newline;
    $('exportWarning').hidden = defaults.quoteMode !== 'none';
  }
  function base64ToBuffer(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }
  window.addEventListener('message', (event) => {
    const data = event.data || {};
    if (data.type === 'loadFile') {
      if (data.settings) {
        settings = { ...defaults, ...data.settings };
        applySettings(false);
      }
      currentName = data.name || 'data.csv';
      currentBuffer = base64ToBuffer(data.base64 || '');
      parseFile();
      if (data.reload) message(I18n.t('reloaded'));
      return;
    }
    if (data.type === 'confirmReparseResult') {
      if (data.confirmed) {
        $('encodingSelect').value = data.encoding;
        $('delimiterSelect').value = data.delimiter;
        parseFile();
      } else {
        $('encodingSelect').value = lastEncoding;
        $('delimiterSelect').value = lastDelimiter;
      }
      return;
    }
    if (data.type === 'fileChanged') { message(I18n.t('fileChanged')); return; }
    if (data.type === 'fileDeleted') { message(I18n.t('fileDeleted')); return; }
    if (data.type === 'exportResult') {
      if (data.status === 'success') message(I18n.t('savedFile') + (data.name ? ' ' + data.name : ''));
      else if (data.status === 'blocked') message(I18n.t('exportBlocked'));
      else if (data.status === 'cancelled') message(I18n.t('exportCancelled'));
      else message(I18n.t('saveError'));
    }
  });

  $('reloadButton').addEventListener('click', () => {
    if (vscode) vscode.postMessage({ type: 'reload', modified: GridApp.modifiedCount(), language: settings.language });
  });
  function requestReparse() {
    if (vscode && GridApp.modifiedCount() > 0) {
      vscode.postMessage({
        type: 'confirmReparse',
        modified: GridApp.modifiedCount(),
        encoding: $('encodingSelect').value,
        delimiter: $('delimiterSelect').value,
        language: settings.language
      });
      return;
    }
    parseFile();
  }
  $('encodingSelect').addEventListener('change', requestReparse);
  $('delimiterSelect').addEventListener('change', requestReparse);
  $('headerToggle').addEventListener('change', (event) => GridApp.setHeader(event.target.checked));
  $('globalSearch').addEventListener('input', (event) => {
    clearTimeout(searchTimer);
    const value = event.target.value;
    searchTimer = setTimeout(() => GridApp.setSearch(value), 120);
  });
  $('clearFilters').addEventListener('click', () => {
    $('globalSearch').value = '';
    GridApp.clearFilters();
  });
  $('clearSort').addEventListener('click', () => GridApp.clearSort());
  $('exportButton').addEventListener('click', () => {
    if (!GridApp.exportRows().length) { message(I18n.t('nothingToExport')); return; }
    openExport();
  });
  function openExport() { $('exportBackdrop').hidden = false; $('closeExport').focus(); }
  function closeExport() { $('exportBackdrop').hidden = true; $('exportButton').focus(); }
  $('closeExport').addEventListener('click', closeExport);
  $('cancelExport').addEventListener('click', closeExport);
  $('exportBackdrop').addEventListener('click', (event) => {
    if (event.target === $('exportBackdrop')) closeExport();
  });
  $('exportQuote').addEventListener('change', () => {
    $('exportWarning').hidden = $('exportQuote').value !== 'none';
  });
  $('confirmExport').addEventListener('click', () => {
    try {
      const rows = GridApp.exportRows();
      if (!rows.length) { message(I18n.t('nothingToExport')); closeExport(); return; }
      const format = $('exportFormat').value;
      const delimiter = format === 'tsv' ? '\t' : ',';
      const quoteMode = $('exportQuote').value;
      const newline = $('exportNewline').value === 'lf' ? '\n' : '\r\n';
      const content = ($('exportBom').checked ? '\uFEFF' : '') +
        Exporter.serialize(rows, delimiter, { quoteMode, newline: $('exportNewline').value }) + newline;
      if (vscode) {
        vscode.postMessage({
          type: 'export', format, content,
          unsafe: quoteMode === 'none' && Exporter.hasUnsafeFields(rows, delimiter),
          language: settings.language
        });
      }
      closeExport();
    } catch (error) {
      message(I18n.t('saveError') + (error.message || String(error)));
    }
  });
  $('exportWarning').hidden = $('exportQuote').value !== 'none';

  function openSettings() { $('settingsBackdrop').hidden = false; $('closeSettings').focus(); }
  function closeSettings() { $('settingsBackdrop').hidden = true; $('settingsButton').focus(); }
  $('settingsButton').addEventListener('click', openSettings);
  $('closeSettings').addEventListener('click', closeSettings);
  $('doneSettings').addEventListener('click', closeSettings);
  $('settingsBackdrop').addEventListener('click', (event) => {
    if (event.target === $('settingsBackdrop')) closeSettings();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !$('settingsBackdrop').hidden) closeSettings();
    if (event.key === 'Escape' && !$('exportBackdrop').hidden) closeExport();
  });
  $('languageSelect').addEventListener('change', (event) => {
    settings.language = event.target.value;
    applySettings(true);
    if (GridApp.refreshLanguage) GridApp.refreshLanguage();
  });
  $('themeSelect').addEventListener('change', (event) => {
    settings.theme = event.target.value;
    applySettings(true);
  });
  $('fontSizeSelect').addEventListener('change', (event) => {
    settings.fontSize = event.target.value;
    applySettings(true);
  });

  applySettings(false);
  if (vscode) vscode.postMessage({ type: 'ready' });
})();
