(function () {
  function hasIso2022Escape(bytes) {
    let found = false;
    for (let i = 0; i < bytes.length; i++) {
      // ISO-2022-JP is a 7-bit encoding. Any high byte means the escape
      // sequence is literal data inside another encoding, such as UTF-8.
      if (bytes[i] >= 0x80) return false;
      if (bytes[i] !== 0x1b || i + 2 >= bytes.length) continue;
      const next = bytes[i + 1];
      const third = bytes[i + 2];
      if (next === 0x24 && (third === 0x42 || third === 0x40 || third === 0x28)) found = true;
      if (next === 0x28 && (third === 0x42 || third === 0x4a || third === 0x49)) found = true;
    }
    return found;
  }

  function sniffUtf16WithoutBom(bytes) {
    const pairs = Math.min(Math.floor(bytes.length / 2), 8192);
    if (pairs < 2) return null;
    let nulEven = 0;
    let nulOdd = 0;
    let leMarks = 0;
    let beMarks = 0;
    for (let i = 0; i < pairs; i++) {
      const a = bytes[i * 2];
      const b = bytes[i * 2 + 1];
      if (a === 0) nulEven++;
      if (b === 0) nulOdd++;
      if (b === 0 && (a === 0x0a || a === 0x0d || a === 0x2c || a === 0x09)) leMarks++;
      if (a === 0 && (b === 0x0a || b === 0x0d || b === 0x2c || b === 0x09)) beMarks++;
    }
    if (nulOdd >= 2 && nulOdd > nulEven * 4 && nulOdd / pairs > 0.02) return 'utf-16le';
    if (nulEven >= 2 && nulEven > nulOdd * 4 && nulEven / pairs > 0.02) return 'utf-16be';
    // Long Japanese lines have few NUL bytes, but line breaks and
    // delimiters still land on one side only.
    if (leMarks >= 2 && beMarks === 0 && nulOdd > nulEven) return 'utf-16le';
    if (beMarks >= 2 && leMarks === 0 && nulEven > nulOdd) return 'utf-16be';
    return null;
  }

  function detect(bytes) {
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
    if (hasIso2022Escape(bytes)) return 'iso-2022-jp';
    return sniffUtf16WithoutBom(bytes) || 'utf-8';
  }

  function label(encoding) {
    if (encoding === 'shift_jis') return 'Shift_JIS / CP932';
    if (encoding === 'windows-1252') return 'Windows-1252';
    if (encoding === 'utf-8-bom') return 'UTF-8 BOM';
    return encoding.toUpperCase();
  }

  const COMMON_KANJI = new Set('日月火水木金土年時分秒円万億兆曜午前後今昨明週上下左右大小中高低長短新古多少強弱暗重軽早遅近遠広狭太細厚薄深浅暑寒冷暖熱涼忙暇便利不自由安全危険有名元気病院医者薬会社員仕事家庭学校先生友達族父母兄弟姉妹子供人男女住所電話番号質問題答間世界本東京阪都北海道九州沖縄国韓米英仏独伊西露印豪加伯墨亜欧山川田内外南春夏秋冬朝昼夜晩毎半佐藤鈴橋渡辺村林吉花郎一次三四五六七八十');
  function scoreDecoded(text) {
    let score = 0;
    for (const ch of text) {
      const code = ch.codePointAt(0);
      if (code === 0xfffd) score -= 10;
      else if (code >= 0xff61 && code <= 0xff9f) score -= 3;
      else if (code < 0x20 && ch !== '\t' && ch !== '\n' && ch !== '\r') score -= 5;
      else if ((code >= 0x3040 && code <= 0x30ff) ||
               (code >= 0x3400 && code <= 0x9fff) ||
               (code >= 0xf900 && code <= 0xfaff)) score += COMMON_KANJI.has(ch) ? 5 : 2;
    }
    return score;
  }

  function legacySample(bytes) {
    if (bytes.length <= 65536) return bytes;
    // Sample around the first non-ASCII byte so Japanese text that only
    // appears late in the file still decides the encoding.
    let first = 0;
    while (first < bytes.length && bytes[first] < 0x80) first++;
    let start = Math.max(0, first - 1024);
    const startNewline = bytes.lastIndexOf(0x0a, start);
    if (startNewline >= 0 && start - startNewline <= 4096) start = startNewline + 1;
    let end = Math.min(bytes.length, start + 65536);
    if (end < bytes.length) {
      // Do not split a multibyte character at the sample boundary.
      // 0x0A never appears inside a Shift_JIS or EUC-JP sequence.
      const lastNewline = bytes.lastIndexOf(0x0a, end - 1);
      if (lastNewline > start + 32768) end = lastNewline + 1;
    }
    return bytes.subarray(start, end);
  }

  function scoreWindows1252(text) {
    let score = 0;
    for (const ch of text) {
      const code = ch.codePointAt(0);
      if ('\u201c\u201d\u2018\u2019\u2013\u2014\u2026'.includes(ch)) score += 3;
      else if (code >= 0xa1 && code <= 0xbf) score -= 3;
      else if (code >= 0xc0 && code <= 0xff) score -= 1;
    }
    return score;
  }

  function decodeLegacyJapanese(bytes) {
    const sample = legacySample(bytes);
    const shiftJisSample = new TextDecoder('shift_jis').decode(sample);
    let eucSample = null;
    try {
      eucSample = new TextDecoder('euc-jp').decode(sample);
    } catch (_) {
      eucSample = null;
    }
    const shiftJisScore = scoreDecoded(shiftJisSample);
    // Windows-1252 punctuation read as Shift_JIS becomes clean kanji, so
    // compare it as a candidate instead of warning after the fact.
    try {
      const cpSample = new TextDecoder('windows-1252').decode(sample);
      if (scoreWindows1252(cpSample) > Math.max(shiftJisScore, 0) &&
          scoreWindows1252(cpSample) >= 6) {
        return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'Windows-1252' };
      }
    } catch (_) { /* keep Japanese candidates */ }
    if (eucSample !== null) {
      const halfwidth = [...shiftJisSample].filter((ch) => {
        const code = ch.codePointAt(0);
        return code >= 0xff61 && code <= 0xff9f;
      }).length;
      const eucHasKana = /[\u3040-\u30ff]/.test(eucSample);
      // Even-length Shift_JIS halfwidth kana decodes as clean EUC-JP
      // kanji. A coherent halfwidth run with no kana on the EUC side
      // is more likely to really be Shift_JIS.
      const eucCommon = [...eucSample].filter((ch) => COMMON_KANJI.has(ch)).length;
      if (halfwidth >= 6 && !eucHasKana && eucCommon < 3 && ![...sample].some((b) => b >= 0xe0)) {
        return { text: new TextDecoder('shift_jis').decode(bytes), encoding: 'Shift_JIS / CP932' };
      }
      const replacements = eucSample.split('\uFFFD').length - 1;
      // A clean EUC-JP decode wins. A few replacement chars are allowed
      // only with a large score margin, so Shift_JIS halfwidth kana
      // read as EUC-JP still loses.
      if (scoreDecoded(eucSample) > shiftJisScore + replacements * 30) {
        return { text: new TextDecoder('euc-jp').decode(bytes), encoding: 'EUC-JP' };
      }
    }
    return { text: new TextDecoder('shift_jis').decode(bytes), encoding: 'Shift_JIS / CP932' };
  }

  function withReplacementFlag(result) {
    result.hasReplacement = result.text.includes('\uFFFD');
    return result;
  }

  function decode(buffer, choice) {
    const bytes = new Uint8Array(buffer);
    const encoding = choice === 'auto'
      ? detect(bytes)
      : choice === 'utf-8-bom'
        ? 'utf-8'
        : choice;

    if (choice === 'auto' && encoding === 'utf-8') {
      try {
        return withReplacementFlag({
          text: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
          encoding: 'UTF-8'
        });
      } catch (_) {
        return withReplacementFlag(decodeLegacyJapanese(bytes));
      }
    }

    try {
      return withReplacementFlag({
        text: new TextDecoder(encoding).decode(bytes),
        encoding: label(choice === 'utf-8-bom' ? choice : encoding)
      });
    } catch (_) {
      const ja = typeof document !== 'undefined' && document.documentElement.lang === 'ja';
      throw new Error(ja
        ? `この環境では文字コード ${encoding} を読み込めません。文字コードを変更してください`
        : `Encoding ${encoding} is not available in this environment. Choose another encoding`);
    }
  }

  window.EncodingUtil = { decode };
})();
