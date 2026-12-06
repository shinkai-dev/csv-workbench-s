(function () {
  function needsQuotes(text, delimiter) {
    return /["\r\n]/.test(text) || text.includes(delimiter);
  }

  function escapeField(value, delimiter, quoteMode) {
    const text = String(value ?? '');
    if (quoteMode === 'all') return '"' + text.replace(/"/g, '""') + '"';
    if (quoteMode === 'none') return text;
    return needsQuotes(text, delimiter)
      ? '"' + text.replace(/"/g, '""') + '"'
      : text;
  }

  function serialize(rows, delimiter, options = {}) {
    const quoteMode = options.quoteMode || 'minimal';
    const newline = options.newline === 'lf' ? '\n' : '\r\n';
    return rows
      .map((row) => Array.from(row, (value) => escapeField(value, delimiter, quoteMode)).join(delimiter))
      .join(newline);
  }

  function hasUnsafeFields(rows, delimiter) {
    return rows.some((row) =>
      Array.from(row, (value) => needsQuotes(String(value ?? ''), delimiter)).some(Boolean)
    );
  }

  function detectDefaults(text, delimiter, options = {}) {
    const source = String(text ?? '').replace(/^\uFEFF/, '');
    let totalFields = 0;
    let quotedFields = 0;
    let unnecessaryQuotedFields = 0;
    let newline = 'crlf';
    let newlineFound = false;

    let inQuotes = false;
    let fieldQuoted = false;
    let fieldStarted = false;
    let fieldText = '';
    let pendingField = source.length > 0;

    function endField() {
      if (fieldText !== '') {
        totalFields++;
        if (fieldQuoted) {
          quotedFields++;
          if (!needsQuotes(fieldText, delimiter)) unnecessaryQuotedFields++;
        }
      }
      fieldQuoted = false;
      fieldStarted = false;
      fieldText = '';
      pendingField = true;
    }

    for (let i = 0; i < source.length; i++) {
      const c = source[i];
      if (inQuotes) {
        if (c === '"') {
          if (source[i + 1] === '"') {
            fieldText += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          fieldText += c;
        }
        continue;
      }

      if (c === '"' && fieldText.trim() === '') {
        inQuotes = true;
        fieldQuoted = true;
        fieldStarted = true;
        fieldText = '';
        pendingField = true;
      } else if (c === delimiter) {
        endField();
      } else if (c === '\r' || c === '\n') {
        if (!newlineFound) {
          newline = c === '\n' ? 'lf' : 'crlf';
          newlineFound = true;
        }
        if (c === '\r' && source[i + 1] === '\n') i++;
        endField();
        pendingField = false;
      } else {
        fieldStarted = true;
        fieldText += c;
        pendingField = true;
      }
    }
    if (pendingField) endField();

    let quoteMode = 'minimal';
    if (totalFields > 0 && quotedFields === 0) quoteMode = 'none';
    else if (quotedFields > 0 && (quotedFields === totalFields || unnecessaryQuotedFields > 0)) {
      quoteMode = 'all';
    }

    const format = delimiter === '\t' ? 'tsv' : 'csv';
    if (format === 'csv' && delimiter !== ',' && quoteMode === 'none') {
      quoteMode = 'minimal';
    }

    return {
      format,
      quoteMode,
      bom: Boolean(options.hasBom),
      newline
    };
  }

  window.Exporter = { serialize, hasUnsafeFields, detectDefaults };
})();
