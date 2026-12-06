(function () {
  function detect(bytes) {
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
    return 'utf-8';
  }

  function label(encoding) {
    return encoding === 'shift_jis' ? 'Shift_JIS / CP932' : encoding.toUpperCase();
  }

  function decode(buffer, choice) {
    const bytes = new Uint8Array(buffer);
    let encoding = choice === 'auto'
      ? detect(bytes)
      : choice === 'utf-8-bom'
        ? 'utf-8'
        : choice;

    if (choice === 'auto' && encoding === 'utf-8') {
      try {
        return {
          text: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
          encoding: 'UTF-8'
        };
      } catch (_) {
        encoding = 'shift_jis';
      }
    }

    try {
      return {
        text: new TextDecoder(encoding).decode(bytes),
        encoding: label(encoding)
      };
    } catch (_) {
      const ja = typeof document !== 'undefined' && document.documentElement.lang === 'ja';
      throw new Error(ja
        ? `この環境では文字コード ${encoding} を読み込めません。文字コードを変更してください`
        : `Encoding ${encoding} is not available in this environment. Choose another encoding`);
    }
  }

  window.EncodingUtil = { decode };
})();
