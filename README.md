# CSV Workbench S

CSV Workbench S opens CSV and TSV files as a table inside VS Code, without changing the original file and without sending anything to a server.

## Features

### Viewing

- Open a CSV or TSV file from the Explorer context menu, the editor context menu, or the Command Palette
- The default text editor is not replaced
- UTF-8, UTF-8 BOM, Shift_JIS / CP932, EUC-JP, ISO-2022-JP, UTF-16 LE/BE, and Windows-1252 can be selected manually
- Shift_JIS files are detected automatically when the bytes are not valid UTF-8
- Comma, tab, semicolon, and pipe delimiters are supported
- The first row can be treated as headers or as data
- Values are kept as text, so leading zeros and date-like values are not converted

### Search, Filter, and Sort

- Search across all columns
- Excel-like column filters with value checkboxes, text conditions, numeric conditions, and an optional second condition
- Single-column sorting by clicking a column header
- Resizable columns with wrapped cell text

### Temporary Edits and Export

- Double-click a cell to make a temporary edit
- Edited cells are shown in yellow, and columns containing edits are marked in the header
- Right-click an edited cell to restore its original value
- The original file is never overwritten
- Export the visible rows, with search, filters, sorting, and temporary edits applied, to a new timestamped CSV file such as `data_20261206-150526.csv`
- Export defaults follow the loaded file: CSV/TSV format, quote mode, BOM presence, and CRLF/LF line endings
- TSV export, quote mode, UTF-8 BOM, and CRLF/LF line endings can also be selected manually

### Display and Privacy

- English / Japanese UI
- Dark, light, and high-contrast themes
- Adjustable font size
- No network access, account, or external service is used

## Installation

### From the Visual Studio Marketplace

1. Open the Extensions view in VS Code (`Ctrl+Shift+X`).
2. Search for **CSV Workbench S** and click **Install**.

### From a VSIX file

1. Download the `.vsix` file from the [GitHub Releases](https://github.com/shinkai-dev/csv-workbench-s/releases) page.
2. In VS Code, open the Extensions view, click the `…` menu, and choose **Install from VSIX…**.

## Usage

1. Right-click a `.csv` or `.tsv` file in Explorer.
2. Choose **CSV Workbench S: Open as Table**.
3. Use search, column filters, and sorting to inspect the data.
4. Double-click a cell only when a temporary correction is needed.
5. Choose **Export** to save the visible rows as a new timestamped file.

The same command is available from the Command Palette. When no CSV or TSV editor is active, a file picker is shown.

## Notes

- Large files are rendered in chunks while scrolling, but the whole file is still loaded into memory.
- Encoding auto-detection is intentionally simple: BOM first, then UTF-8 validation, then Shift_JIS. Choose the encoding manually for EUC-JP or other legacy encodings.
- Export is UTF-8. The BOM option follows whether the loaded file had a BOM.
