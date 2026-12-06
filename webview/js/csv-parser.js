(function () {
  function parseCSV(text, delimiter) {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;

    function endField() {
      row.push(field);
      field = '';
    }
    function endRow() {
      endField();
      rows.push(row);
      row = [];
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
          }
        } else {
          field += c;
        }
      } else if (c === '"' && field === '') {
        quoted = true;
      } else if (c === delimiter) {
        endField();
      } else if (c === '\n') {
        endRow();
      } else if (c === '\r') {
        if (text[i + 1] === '\n') i++;
        endRow();
      } else {
        field += c;
      }
    }

    if (quoted) {
      const ja = typeof document !== 'undefined' && document.documentElement.lang === 'ja';
      throw new Error(ja
        ? '引用符が閉じられていないため、解析できません'
        : 'Could not parse the file because a quoted field is not closed');
    }
    if (field !== '' || row.length) endRow();
    while (rows.length && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') {
      rows.pop();
    }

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
      const limit = Math.min(text.length, 12000);
      for (let i = 0; i < limit; i++) {
        const c = text[i];
        if (c === '"') {
          quoted = !quoted;
        } else if (!quoted && c === delimiter) {
          count++;
        } else if (!quoted && (c === '\n' || c === '\r')) {
          if (c === '\r' && text[i + 1] === '\n') i++;
          counts.push(count);
          count = 0;
          lines++;
          if (lines >= 12) break;
        }
      }
      if (count > 0 || counts.length === 0) counts.push(count);
      const avg = counts.reduce((a, b) => a + b, 0) / counts.length;
      if (avg === 0) continue;
      const variance = counts.reduce((a, b) => a + Math.abs(b - avg), 0) / counts.length;
      const score = avg * 10 - variance * 4 + (delimiter === preferred ? 0.5 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = delimiter;
      }
    }
    return best;
  }

  window.CSVParser = { parseCSV, detectDelimiter };
})();
