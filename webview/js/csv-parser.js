(function () {
  function parseCSV(text, delimiter) {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    let afterQuote = false;
    let pendingField = text.length > 0;

    function endField() {
      row.push(field);
      field = '';
      afterQuote = false;
      pendingField = true;
    }
    function endRow() {
      endField();
      rows.push(row);
      row = [];
      pendingField = false;
    }
    function invalidAfterQuote() {
      const ja = typeof document !== 'undefined' && document.documentElement.lang === 'ja';
      throw new Error(ja
        ? '閉じ引用符の後に区切り文字以外の文字があるため、解析できません'
        : 'Could not parse the file because characters follow a closing quote');
    }

    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            quoted = false;
            afterQuote = true;
          }
        } else {
          field += c;
        }
      } else if (afterQuote && (c === ' ' || c === '\t') && c !== delimiter) {
        field += c;
      } else if (afterQuote && c !== delimiter && c !== '\n' && c !== '\r') {
        invalidAfterQuote();
      } else if (c === '"' && field === '' && !afterQuote) {
        quoted = true;
        pendingField = true;
      } else if (c === delimiter) {
        endField();
      } else if (c === '\n') {
        endRow();
      } else if (c === '\r') {
        if (text[i + 1] === '\n') i++;
        endRow();
      } else {
        field += c;
        pendingField = true;
      }
    }

    if (quoted) {
      const ja = typeof document !== 'undefined' && document.documentElement.lang === 'ja';
      throw new Error(ja
        ? '引用符が閉じられていないため、解析できません'
        : 'Could not parse the file because a quoted field is not closed');
    }
    if (pendingField || row.length) endRow();

    let width = 0;
    for (const r of rows) width = Math.max(width, r.length);
    for (const r of rows) {
      while (r.length < width) r.push('');
    }
    return rows;
  }

  function detectDelimiter(text, preferred) {
    const candidates = [',', '\t', ';', '|'];
    let best = preferred || ',';
    let bestScore = -Infinity;
    for (const delimiter of candidates) {
      const counts = [];
      let quoted = false;
      let count = 0;
      let lines = 0;
      let currentLine = '';
      const limit = Math.min(text.length, 262144);
      for (let i = 0; i < limit; i++) {
        const c = text[i];
        if (currentLine.length < 4096) currentLine += c;
        if (c === '"') {
          quoted = !quoted;
        } else if (!quoted && c === delimiter) {
          count++;
        } else if (!quoted && (c === '\n' || c === '\r')) {
          if (c === '\r' && text[i + 1] === '\n') i++;
          // Title or comment lines without any candidate delimiter do
          // not vote, so data further down still decides.
          if (count > 0 || /[,\t;|]/.test(currentLine)) {
            counts.push(count);
            lines++;
          }
          count = 0;
          currentLine = '';
          if (lines >= 12) break;
        }
      }
      if ((count > 0 && limit >= text.length) || counts.length === 0) counts.push(count);
      const avg = counts.reduce((a, b) => a + b, 0) / counts.length;
      if (avg === 0) continue;
      const variance = counts.reduce((a, b) => a + Math.abs(b - avg), 0) / counts.length;
      const consistency = counts.filter((count) => count > 0).length / counts.length;
      // A .tsv extension is a strong signal: tabs rarely appear inside
      // values, while commas often do (thousands separators). A .csv
      // extension is generic, so it only gets a small bonus and a
      // semicolon or pipe file can still win on consistency.
      const preferredBonus = delimiter === preferred
        ? (preferred === '\t' ? 20 : 0.5)
        : 0;
      const headerBonus = counts[0] > 0 ? 2 : 0;
      const score = consistency * 30 - variance * 4 + avg * 2 +
        preferredBonus + headerBonus;
      if (score > bestScore) {
        bestScore = score;
        best = delimiter;
      }
    }
    return best;
  }

  window.CSVParser = { parseCSV, detectDelimiter };
})();
