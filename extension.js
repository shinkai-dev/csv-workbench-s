'use strict';

const vscode = require('vscode');
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const {
  isSupportedFileName,
  timestampedExportName,
  fileNameFromPath,
  isLargeFile,
  normalizeUriForCompare,
  sameFileIdentity
} = require('./lib/helpers');

const SETTINGS_KEY = 'csvWorkbenchS.settings';
const panels = new Map();
const opening = new Map();
const SUPPORTED_SCHEMES = new Set(['file', 'vscode-remote']);
let extensionContext;

const MESSAGES = {
  ja: {
    openAsTable: '表で開く',
    csvTsvFiles: 'CSV / TSV ファイル',
    csvFiles: 'CSV ファイル',
    tsvFiles: 'TSV ファイル',
    notFile: '選択された項目はファイルではありません',
    unsupported: 'CSVとTSVファイルだけに対応しています',
    reloadWarning: '再読み込みすると、この画面の一時修正は破棄されます。元ファイルは変更されていません',
    reload: '再読み込み',
    reparseWarning: '文字コードや区切り文字を変更すると、この画面の一時修正は破棄されます。元ファイルは変更されていません',
    continue: '続行',
    unsafeExport: 'ダブルクォーテーションを使用しない設定ですが、区切り文字、改行、引用符を含む値があります。出力したファイルを正しく読み込めない可能性があります',
    exportAnyway: 'このままエクスポート',
    export: 'エクスポート',
    overwriteOriginal: '元ファイルには上書きできません。別のファイル名を選んでください',
    largeFile: (sizeMb) => `ファイルサイズが約${sizeMb}MBあります。読み込みに時間がかかり、メモリを多く使う場合があります。開きますか`,
    openAnyway: '開く'
  },
  en: {
    openAsTable: 'Open as Table',
    csvTsvFiles: 'CSV / TSV files',
    csvFiles: 'CSV files',
    tsvFiles: 'TSV files',
    notFile: 'The selected item is not a file.',
    unsupported: 'Only CSV and TSV files are supported.',
    reloadWarning: 'Reloading will discard temporary cell edits in this view. The original file has not been changed.',
    reload: 'Reload',
    reparseWarning: 'Changing the encoding or delimiter will discard temporary cell edits in this view. The original file has not been changed.',
    continue: 'Continue',
    unsafeExport: 'Quotes are disabled, but some values contain delimiters, line breaks, or quotes. The exported file may not be parsed correctly.',
    exportAnyway: 'Export Anyway',
    export: 'Export',
    overwriteOriginal: 'The original file cannot be overwritten. Choose a different file name.',
    largeFile: (sizeMb) => `This file is about ${sizeMb} MB. Loading it may take time and use a lot of memory. Open it?`,
    openAnyway: 'Open'
  }
};

function uiLanguage(language) {
  if (language === 'ja' || language === 'en') return language;
  const settings = extensionContext ? getSettings() : null;
  if (settings && (settings.language === 'ja' || settings.language === 'en')) {
    return settings.language;
  }
  return vscode.env.language.toLowerCase().startsWith('ja') ? 'ja' : 'en';
}

function t(key, language, ...args) {
  const value = MESSAGES[uiLanguage(language)][key];
  return typeof value === 'function' ? value(...args) : value;
}

async function confirmLargeFile(size, language) {
  if (!isLargeFile(size)) return true;
  const openLabel = t('openAnyway', language);
  const sizeMb = Math.ceil(Number(size) / (1024 * 1024));
  const answer = await vscode.window.showWarningMessage(
    t('largeFile', language, sizeMb),
    { modal: true },
    openLabel
  );
  return answer === openLabel;
}

function activate(context) {
  extensionContext = context;
  context.subscriptions.push(
    vscode.commands.registerCommand('csvWorkbenchS.open', async (resource) => {
      try {
        const uri = await resolveTargetUri(resource);
        if (!uri) return;
        await openPanel(uri);
      } catch (error) {
        vscode.window.showErrorMessage(
          `CSV Workbench S: ${error && error.message ? error.message : error}`
        );
      }
    })
  );
  context.subscriptions.push(
    vscode.window.registerWebviewPanelSerializer('csvWorkbenchS', {
      async deserializeWebviewPanel(panel, state) {
        try {
          if (!state || typeof state.uri !== 'string') throw new Error(t('unsupported'));
          const uri = vscode.Uri.parse(state.uri);
          if (!SUPPORTED_SCHEMES.has(uri.scheme) || !isSupportedFileName(uri.path)) {
            throw new Error(t('unsupported'));
          }
          const existing = panels.get(uri.toString());
          if (existing && existing.panel !== panel) {
            panel.dispose();
            existing.panel.reveal(vscode.ViewColumn.Active);
            return;
          }
          const stat = await vscode.workspace.fs.stat(uri);
          if (!(stat.type & vscode.FileType.File)) throw new Error(t('notFile'));
          if (!(await confirmLargeFile(stat.size))) {
            panel.dispose();
            return;
          }
          const fileName = fileNameFromUri(uri) || 'data.csv';
          panel.title = fileName;
          const restored = setupPanel(panel, uri, fileName);
          await loadFile(restored, false);
        } catch (error) {
          panel.dispose();
          vscode.window.showErrorMessage(
            `CSV Workbench S: ${error && error.message ? error.message : error}`
          );
        }
      }
    })
  );
}

async function resolveTargetUri(resource) {
  if (resource instanceof vscode.Uri) return resource;

  const activeUri = vscode.window.activeTextEditor?.document?.uri;
  if (activeUri && isSupportedFileName(activeUri.path)) return activeUri;

  const selected = await vscode.window.showOpenDialog({
    canSelectFiles: true,
    canSelectFolders: false,
    canSelectMany: false,
    openLabel: t('openAsTable'),
    filters: {
      [t('csvTsvFiles')]: ['csv', 'tsv']
    }
  });
  return selected && selected[0];
}

async function openPanel(uri) {
  const key = uri.toString();
  const existing = panels.get(key);
  if (existing) {
    existing.panel.reveal(vscode.ViewColumn.Active);
    return;
  }
  if (opening.has(key)) {
    await opening.get(key);
    const opened = panels.get(key);
    if (opened) opened.panel.reveal(vscode.ViewColumn.Active);
    return;
  }
  const task = openPanelNow(uri);
  opening.set(key, task);
  try {
    await task;
  } finally {
    opening.delete(key);
  }
}

async function openPanelNow(uri) {
  if (!SUPPORTED_SCHEMES.has(uri.scheme)) {
    throw new Error(t('unsupported'));
  }

  const stat = await vscode.workspace.fs.stat(uri);
  if (!(stat.type & vscode.FileType.File)) {
    throw new Error(t('notFile'));
  }
  if (!isSupportedFileName(uri.path)) {
    throw new Error(t('unsupported'));
  }
  if (!(await confirmLargeFile(stat.size))) return;

  const fileName = fileNameFromUri(uri) || 'data.csv';
  const panel = vscode.window.createWebviewPanel(
    'csvWorkbenchS',
    fileName,
    vscode.ViewColumn.Active,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [
        vscode.Uri.file(path.join(__dirname, 'webview')),
        vscode.Uri.file(path.join(__dirname, 'media'))
      ]
    }
  );

  const state = setupPanel(panel, uri, fileName);
  await loadFile(state, false);
}

function setupPanel(panel, uri, fileName) {
  const key = uri.toString();
  panel.webview.options = {
    enableScripts: true,
    localResourceRoots: [
      vscode.Uri.file(path.join(__dirname, 'webview')),
      vscode.Uri.file(path.join(__dirname, 'media'))
    ]
  };
  const state = {
    uri,
    fileName,
    panel,
    ready: false,
    pendingLoad: null,
    watcher: null
  };
  panels.set(key, state);

  panel.webview.html = getWebviewContent(panel.webview);

  panel.onDidDispose(() => {
    if (state.watcher) state.watcher.dispose();
    if (panels.get(key) === state) panels.delete(key);
  });

  panel.webview.onDidReceiveMessage(async (message) => {
    try {
      await handleMessage(state, message);
    } catch (error) {
      vscode.window.showErrorMessage(
        `CSV Workbench S: ${error && error.message ? error.message : error}`
      );
    }
  });

  try {
    watchFile(state);
  } catch (_) {
    state.watcher = null;
  }
  return state;
}

function fileNameFromUri(uri) {
  return fileNameFromPath(uri.path);
}

function watchFile(state) {
  const dir = path.posix.dirname(state.uri.path);
  // Watch the parent directory and filter by URI, so file names with
  // glob characters such as [ ] { } cannot silently disable watching.
  const pattern = new vscode.RelativePattern(
    state.uri.with({ path: dir === '.' ? '/' : dir }),
    '*'
  );
  const watcher = vscode.workspace.createFileSystemWatcher(pattern);
  const targetKey = normalizeUriForCompare(
    state.uri.with({ query: '', fragment: '' }).toString()
  );
  const isTarget = (uri) => !uri || normalizeUriForCompare(
    uri.with({ query: '', fragment: '' }).toString()
  ) === targetKey;
  watcher.onDidChange((uri) => {
    if (isTarget(uri)) state.panel.webview.postMessage({ type: 'fileChanged' });
  });
  watcher.onDidCreate((uri) => {
    if (isTarget(uri)) state.panel.webview.postMessage({ type: 'fileChanged' });
  });
  watcher.onDidDelete((uri) => {
    if (isTarget(uri)) state.panel.webview.postMessage({ type: 'fileDeleted' });
  });
  state.watcher = watcher;
}

async function loadFile(state, isReload, language) {
  let message;
  try {
    if (isReload) {
      const stat = await vscode.workspace.fs.stat(state.uri);
      if (!(await confirmLargeFile(stat.size, language))) return false;
    }
    const bytes = await vscode.workspace.fs.readFile(state.uri);
    message = {
      type: 'loadFile',
      name: state.fileName,
      uri: state.uri.toString(),
      base64: Buffer.from(bytes).toString('base64'),
      settings: getSettings(),
      reload: Boolean(isReload)
    };
  } catch (error) {
    message = {
      type: 'loadFailed',
      name: state.fileName,
      uri: state.uri.toString(),
      message: error && error.message ? error.message : String(error),
      reload: Boolean(isReload)
    };
  }
  if (state.ready) {
    state.panel.webview.postMessage(message);
  } else {
    state.pendingLoad = message;
  }
  return message.type === 'loadFile';
}

function getSettings() {
  const saved = extensionContext.globalState.get(SETTINGS_KEY);
  if (saved && typeof saved === 'object') {
    return {
      language: saved.language === 'en' ? 'en' : 'ja',
      theme: ['dark', 'light', 'contrast'].includes(saved.theme) ? saved.theme : 'dark',
      fontSize: ['small', 'medium', 'large'].includes(saved.fontSize) ? saved.fontSize : 'medium'
    };
  }

  const kind = vscode.window.activeColorTheme.kind;
  return {
    language: vscode.env.language.toLowerCase().startsWith('ja') ? 'ja' : 'en',
    theme: kind === vscode.ColorThemeKind.Light || kind === vscode.ColorThemeKind.HighContrastLight
      ? 'light'
      : kind === vscode.ColorThemeKind.HighContrast
        ? 'contrast'
        : 'dark',
    fontSize: 'medium'
  };
}

async function handleMessage(state, message) {
  if (!message || typeof message.type !== 'string') return;

  if (message.type === 'ready') {
    state.ready = true;
    if (state.pendingLoad) {
      state.panel.webview.postMessage(state.pendingLoad);
      state.pendingLoad = null;
    }
    return;
  }

  if (message.type === 'saveSettings' && message.settings && typeof message.settings === 'object') {
    const settings = {
      language: message.settings.language === 'en' ? 'en' : 'ja',
      theme: ['dark', 'light', 'contrast'].includes(message.settings.theme)
        ? message.settings.theme
        : 'dark',
      fontSize: ['small', 'medium', 'large'].includes(message.settings.fontSize)
        ? message.settings.fontSize
        : 'medium'
    };
    await extensionContext.globalState.update(SETTINGS_KEY, settings);
    return;
  }

  if (message.type === 'reload') {
    const modified = Number(message.modified) || 0;
    if (modified > 0) {
      const reloadLabel = t('reload', message.language);
      const answer = await vscode.window.showWarningMessage(
        t('reloadWarning', message.language),
        { modal: true },
        reloadLabel
      );
      if (answer !== reloadLabel) return;
    }
    await loadFile(state, true, message.language);
    return;
  }

  if (message.type === 'confirmReparse') {
    const continueLabel = t('continue', message.language);
    const answer = await vscode.window.showWarningMessage(
      t('reparseWarning', message.language),
      { modal: true },
      continueLabel
    );
    state.panel.webview.postMessage({
      type: 'confirmReparseResult',
      confirmed: answer === continueLabel,
      encoding: ['auto', 'utf-8', 'utf-8-bom', 'shift_jis', 'euc-jp', 'iso-2022-jp',
        'utf-16le', 'utf-16be', 'windows-1252'].includes(message.encoding)
        ? message.encoding : 'auto',
      delimiter: ['auto', ',', '\t', ';', '|'].includes(message.delimiter)
        ? message.delimiter : 'auto'
    });
    return;
  }

  if (message.type === 'export') {
    await exportFile(state, message);
  }
}

async function exportFile(state, message) {
  const format = message.format === 'tsv' ? 'tsv' : 'csv';
  const content = typeof message.content === 'string' ? message.content : '';

  if (message.unsafe) {
    const exportAnywayLabel = t('exportAnyway', message.language);
    const answer = await vscode.window.showWarningMessage(
      t('unsafeExport', message.language),
      { modal: true },
      exportAnywayLabel
    );
    if (answer !== exportAnywayLabel) {
      state.panel.webview.postMessage({ type: 'exportResult', status: 'cancelled' });
      return;
    }
  }

  const fileName = timestampedExportName(state.fileName, format, new Date());
  const dir = path.posix.dirname(state.uri.path);
  const defaultUri = state.uri.with({
    path: path.posix.join(dir === '.' ? '/' : dir, fileName),
    query: '',
    fragment: ''
  });

  const target = await vscode.window.showSaveDialog({
    defaultUri,
    saveLabel: t('export', message.language),
    filters: format === 'tsv'
      ? { [t('tsvFiles', message.language)]: ['tsv'], [t('csvFiles', message.language)]: ['csv'] }
      : { [t('csvFiles', message.language)]: ['csv'], [t('tsvFiles', message.language)]: ['tsv'] }
  });

  if (!target) {
    state.panel.webview.postMessage({ type: 'exportResult', status: 'cancelled' });
    return;
  }

  if (await isSameFile(target, state.uri)) {
    vscode.window.showErrorMessage(t('overwriteOriginal', message.language));
    state.panel.webview.postMessage({ type: 'exportResult', status: 'blocked' });
    return;
  }

  try {
    await vscode.workspace.fs.writeFile(target, Buffer.from(content, 'utf8'));
    state.panel.webview.postMessage({
      type: 'exportResult',
      status: 'success',
      name: fileNameFromUri(target)
    });
  } catch (error) {
    state.panel.webview.postMessage({ type: 'exportResult', status: 'error' });
    throw error;
  }
}

async function isSameFile(target, source) {
  if (normalizeUriForCompare(target.toString()) === normalizeUriForCompare(source.toString())) {
    return true;
  }
  if (target.scheme !== 'file' || source.scheme !== 'file') return false;
  try {
    const [targetStat, sourceStat] = await Promise.all([
      fs.promises.stat(target.fsPath),
      fs.promises.stat(source.fsPath)
    ]);
    return sameFileIdentity(targetStat, sourceStat);
  } catch (_) {
    return false;
  }
}

function getWebviewContent(webview) {
  const htmlPath = path.join(__dirname, 'webview', 'index.html');
  let html = fs.readFileSync(htmlPath, 'utf8');
  const nonce = getNonce();

  const asset = (relativePath) => webview.asWebviewUri(
    vscode.Uri.file(path.join(__dirname, relativePath))
  ).toString();

  html = html
    .replace(/css\/theme\.css/g, asset('webview/css/theme.css'))
    .replace(/css\/app\.css/g, asset('webview/css/app.css'))
    .replace(/js\/csv-parser\.js/g, asset('webview/js/csv-parser.js'))
    .replace(/js\/encoding\.js/g, asset('webview/js/encoding.js'))
    .replace(/js\/filter\.js/g, asset('webview/js/filter.js'))
    .replace(/js\/sort\.js/g, asset('webview/js/sort.js'))
    .replace(/js\/exporter\.js/g, asset('webview/js/exporter.js'))
    .replace(/js\/grid\.js/g, asset('webview/js/grid.js'))
    .replace(/js\/i18n\.js/g, asset('webview/js/i18n.js'))
    .replace(/js\/app\.js/g, asset('webview/js/app.js'))
    .replace(/\.\.\/media\/icon\.svg/g, asset('media/icon.svg'));

  html = html.replace(
    '<head>',
    `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; font-src ${webview.cspSource};">`
  );

  html = html.replace(/<script src=/g, `<script nonce="${nonce}" src=`);
  const settings = getSettings();
  html = html
    .replace('<html lang="ja">', `<html lang="${settings.language}">`)
    .replace('<body>', `<body data-theme="${settings.theme}">`);
  return html;
}

function getNonce() {
  return crypto.randomBytes(24).toString('base64url');
}

function deactivate() {}

module.exports = { activate, deactivate };
