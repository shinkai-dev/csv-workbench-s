# CSV Workbench S

CSV Workbench S is a VS Code extension for viewing CSV and TSV files as a table, focused on **search, Excel-like column filtering, and sorting without changing the original file**. It also provides temporary cell edits and timestamped export to help you inspect and prepare data efficiently.

## Demo

### Table View, Search, and Filtering

Open a CSV or TSV file as a table, then search, filter, and sort the rows you need.

![CSV Workbench S Demo](https://raw.githubusercontent.com/shinkai-dev/cdn/main/vscode-extensions/csv-workbench-s/csv-workbench.gif)

---

## Features

### Table Viewing

- Open CSV and TSV files as a table inside VS Code
- Keep the default text editor unchanged
- Treat the first row as headers or as data
- Resize columns and wrap long cell text
- Keep values as text, so leading zeros and date-like values are not converted
- Render rows in chunks while scrolling (the file itself is loaded into memory, with a warning above 50 MB)

### Search, Filtering, and Sorting

- Search across all columns
- Filter columns with value checkboxes
- Use Excel-like text and number filter conditions
- Combine two filter conditions with AND or OR
- Sort by a single column by clicking its header
- Clear filters and sorting independently

### Encoding and Delimiters

- Detect Shift_JIS, EUC-JP, ISO-2022-JP, and UTF-16 without a BOM automatically, with manual selection as a fallback
- Select UTF-8, UTF-8 BOM, Shift_JIS / CP932, EUC-JP, ISO-2022-JP, UTF-16 LE/BE, or Windows-1252 manually
- Support comma, tab, semicolon, and pipe delimiters
- Notify when the original file changes, with manual reload

### Temporary Edits and Export

- Double-click a cell to make a temporary edit
- Show edited cells in yellow and mark edited columns in the header
- Right-click an edited cell to restore its original value
- Export the visible rows with search, filters, sorting, and temporary edits applied
- Save exports as a new timestamped file, such as `data_20261206-150526.csv`
- Follow the loaded file for export format, quote mode, BOM, and line endings by default
- Choose CSV or TSV, quote mode, UTF-8 BOM, and CRLF or LF manually when needed
- Never overwrite the original file

### Display and Privacy

- English and Japanese interface
- Dark, Light, and High Contrast themes
- Small, Medium, and Large font sizes
- Process file contents locally within VS Code
- No external server, account, or API is required

## Supported File Extensions

- `.csv`
- `.tsv`

## Usage

### From the Explorer

1. Select a CSV or TSV file in the VS Code Explorer.
2. Right-click the file.
3. Select `CSV Workbench S: Open as Table`.

### From the Editor Tab

1. Open a CSV or TSV file in VS Code.
2. Right-click the file's editor tab or inside the editor.
3. Select `CSV Workbench S: Open as Table`.

### From the Command Palette

1. Open the Command Palette.
2. Run `CSV Workbench S: Open as Table`.
3. Select a CSV or TSV file if no supported editor is active.

### Filtering and Exporting

1. Search across all columns or apply column filters.
2. Click a column header to sort the rows.
3. Double-click a cell only when a temporary correction is needed.
4. Select **Export** to save the visible rows as a new timestamped file.
