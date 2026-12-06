'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {
  isSupportedFileName,
  timestampedExportName,
  escapeGlob,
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

check('export defaults detect quotes after spaces', () => {
  eq(
    Exporter.detectDefaults('"id", "name"\n"001", "Alice"', ',', { hasBom: false }),
    { format: 'csv', quoteMode: 'all', bom: false, newline: 'lf' }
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

check('host helpers handle glob names, percent names, and large files', () => {
  assert.strictEqual(escapeGlob('data[1]*?.csv'), 'data[[]1[]][*][?].csv');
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

console.log(`\n${passed} tests passed`);
