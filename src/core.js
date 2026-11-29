// nanashi core — 名簿を使って、文章の中の名前と番号を仮名に置き換え、AI の回答を元に戻す。
// ブラウザ（index.html に埋め込み）と Node（テスト）の両方で動く。通信はしない。
(function (root) {
  'use strict';

  // 名前の後ろに付く敬称（「先生」は付けない：同僚の先生を児童と取り違えないため）
  var HONORIFICS = ['さん', 'くん', '君', 'ちゃん', '様', 'さま', '氏'];
  var KANJI = /[㐀-鿿豈-﫿々]/;
  var HIRA = /[ぁ-ゖ]/;
  var KATA = /[ァ-ヺー]/;
  // 名前の後ろに来てよい文字：助詞・句読点・括弧・空白・記号・行末
  var AFTER_NAME = /^($|[はがをにのとへもやでかね、。，．,.!！?？\s　「」『』（）()・…:：;；\/]|から|まで|より)/;
  // 1文字の名前・ひらがなの名前の後ろに来てよい文字（「の」「か」「で」は普通の言葉に多いので入れない）
  var AFTER_SHORT = /^($|[はがをにともや、。，．,.!！?？\s　「」（）()・:：]|から|まで)/;
  // 1文字の名前・ひらがなの名前の前に来てよい文字：行頭・記号・空白（ひらがな・漢字の続きは不可）
  var BEFORE_SHORT = /^($|[、。，．,.!！?？\s　「」『』（）()・:：;；\/\-－ー—…])$/;
  var LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  var LABEL_WORDS = ['電話', 'メール', '番地', '建物', '郵便番号', '個人番号', '口座', '日付', '家族', '姓が同じ人が複数'];

  function toHira(s) { return String(s).replace(/[ァ-ヶ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); }); }
  function toKata(s) { return String(s).replace(/[ぁ-ゖ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0x60); }); }
  function nfkcDigits(s) {
    return String(s).replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/[－ー―‐−–]/g, '-');
  }
  function labelFor(i, word) {
    var l = '', n = i;
    do { l = LETTERS[n % 26] + l; n = Math.floor(n / 26) - 1; } while (n >= 0);
    return word + l;
  }
  function hasKanji(s) { return KANJI.test(s); }

  /** 名簿を読む。1行1人。「氏名,ふりがな,呼び名,呼び名…」（タブ区切りも可）。見出し行は飛ばす。 */
  function parseRoster(text) {
    var people = [];
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var cols = line.split(/\t|,|，/).map(function (c) { return c.trim(); }).filter(function (c) { return c !== ''; });
      if (!cols.length) return;
      if (/^(氏名|名前|なまえ|児童名|生徒名|利用者名|name)$/i.test(cols[0])) return;
      var name = cols[0].replace(/　/g, ' ').replace(/\s+/g, ' ');
      var kana = (cols[1] || '').replace(/　/g, ' ').replace(/\s+/g, ' ');
      people.push({ name: name, kana: kana, nicknames: cols.slice(2) });
    });
    return people;
  }

  function splitName(name) {
    var p = String(name || '').split(' ');
    if (p.length >= 2) return { family: p[0], given: p.slice(1).join('') };
    return { family: '', given: '' };
  }

  /**
   * 名簿から、置き換える表記の一覧を作る。
   *  full     ：フルネーム（漢字・かな、空白あり・なし）。どこにあっても置き換える
   *  family   ：姓だけ          given：名だけ          nickname：呼び名
   */
  function buildVariants(people, opts) {
    opts = opts || {};
    var word = opts.labelWord || '児童';
    var list = [];
    var famCount = {};
    people.forEach(function (p) {
      var n = splitName(p.name), k = splitName(p.kana);
      if (n.family) famCount[n.family] = (famCount[n.family] || 0) + 1;
      if (k.family) famCount['k:' + toHira(k.family)] = (famCount['k:' + toHira(k.family)] || 0) + 1;
    });
    people.forEach(function (p, i) {
      var label = labelFor(i, word);
      p.label = label;
      var n = splitName(p.name);
      function add(text, kind, ambiguous) {
        if (!text) return;
        list.push({ text: text, label: label, kind: kind, ambiguous: !!ambiguous, person: i });
      }
      add(p.name, 'full'); add(p.name.replace(/ /g, ''), 'full'); add(p.name.replace(/ /g, '　'), 'full');
      if (p.kana) {
        [toHira(p.kana), toKata(p.kana)].forEach(function (k) {
          add(k, 'full'); add(k.replace(/ /g, ''), 'full'); add(k.replace(/ /g, '　'), 'full');
        });
        var kk = splitName(p.kana);
        if (kk.family) {
          var ka = famCount['k:' + toHira(kk.family)] > 1;
          [toHira(kk.family), toKata(kk.family)].forEach(function (k) { add(k, 'family', ka); });
          [toHira(kk.given), toKata(kk.given)].forEach(function (k) { add(k, 'given'); });
        }
      }
      if (n.family) {
        add(n.family, 'family', famCount[n.family] > 1);
        add(n.given, 'given');
      }
      (p.nicknames || []).forEach(function (nk) { add(nk, 'nickname'); });
    });
    list.sort(function (a, b) { return b.text.length - a.text.length; });
    return list;
  }

  function startsWithHonorific(rest) {
    for (var h = 0; h < HONORIFICS.length; h++) if (rest.indexOf(HONORIFICS[h]) === 0) return true;
    return false;
  }

  /** 姓だけ・名だけ・呼び名を、その位置で名前として扱ってよいか */
  function weakOk(v, before, rest) {
    if (/^先生/.test(rest)) return false;                      // 「原先生」は同僚
    var kanji = hasKanji(v.text);
    var shortish = v.text.length < 2 || !kanji;                   // 1文字・かなだけ
    var nickWithHon = v.kind === 'nickname' && /(ちゃん|くん|さん|君)$/.test(v.text);
    if (startsWithHonorific(rest) || nickWithHon) {
      // 敬称つき：前が漢字なら別の語の一部かもしれない（「小池田さん」）
      return !(before && KANJI.test(before));
    }
    if (!shortish) {
      // 2文字以上で漢字を含む名前：前が漢字・カタカナでなく、後ろが助詞などなら名前
      if (before && (KANJI.test(before) || KATA.test(before))) return false;
      return AFTER_NAME.test(rest);
    }
    // 1文字の名前、かなだけの名前：行頭や記号の直後で、後ろが助詞・記号のときだけ（「春の遠足」「まことに」を守る）
    // 2文字のかな（はる・けん・きら・ゆい）：行頭・記号の直後で「は・が・を・と・も」と句読点が続くときだけ
    if (!kanji && v.text.length < 3 && v.kind !== 'nickname' && !(BEFORE_SHORT.test(before) && /^[はがをとも、。：（]/.test(rest))) return false;
    var kataOnly = /^[\u30a1-\u30fa\u30fc]+$/.test(v.text);
    if (!BEFORE_SHORT.test(before) && !(kataOnly && HIRA.test(before))) return false;
    if (/^と(し|す|な|い|も)/.test(rest)) return false;                          // 「凛とした」「颯と」などの言い回し
    if (!kanji && /^[にや]/.test(rest)) return false;                             // 「まことに」：かなの名前＋「に」は普通の言葉が多い
    return AFTER_SHORT.test(rest);
  }

  // 「名簿の姓」＋「名簿にない名」＝家族などの名前（加藤真由美、鈴木 浩二）
  var GIVEN_AFTER_FAMILY = /^([ 　]?)([㐀-鿿豈-﫿々]{1,3})/;

  function afterGivenPeek(rest, matched) { return rest.slice(matched.length, matched.length + 2); }

  // 番号類（長い・確かなものから）
  var PATTERNS = [
    { kind: 'メール', re: /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g, word: 'メール' },
    { kind: 'マイナンバー', re: /(?:個人番号|マイナンバー)[^0-9０-９\n]{0,8}([0-9０-９]{4}[\s\-－]?[0-9０-９]{4}[\s\-－]?[0-9０-９]{4})/g, word: '個人番号', group: 1 },
    { kind: 'マイナンバー', re: /(?<![0-9０-９])[0-9０-９]{4}[\s\-－]?[0-9０-９]{4}[\s\-－]?[0-9０-９]{4}(?![0-9０-９])/g, word: '個人番号', check: 'mynumber' },
    { kind: '口座', re: /(?:口座(?:番号)?|普通|当座)[：:\s]*([0-9０-９]{7})(?![0-9０-９])/g, word: '口座', group: 1 },
    { kind: '電話', re: /(?<![0-9０-９])[0０][0-9０-９]{1,4}[\-－ー―‐(（\s]{0,2}[0-9０-９]{1,4}[\-－ー―‐)）\s]{0,2}[0-9０-９]{3,4}(?![0-9０-９])/g, word: '電話', check: 'phone' },
    { kind: '郵便番号', re: /〒?\s?[0-9０-９]{3}[\-－ー][0-9０-９]{4}(?![0-9０-９])/g, word: '郵便番号' },
    { kind: '生年月日', re: /(?:(?:19|20)[0-9]{2}|(?:昭和|平成|令和)(?:元|[0-9０-９]{1,2})|[SHR][0-9]{1,2})[年.\/／][0-9０-９]{1,2}[月.\/／][0-9０-９]{1,2}日?(?:生まれ|生)?/g, word: '日付', check: 'birthContext' },
    { kind: '番地', re: /((?:北海道|東京都|京都府|大阪府|[^\s、。]{2,3}県)?[^\s、。0-9０-９（(]{1,6}?[市区町村郡])([^\s、。]*?[0-9０-９]+(?:[\-－ー丁目番地号の][0-9０-９]*)+)/g, word: '番地', keepGroup: 1 },
    { kind: '建物', re: /[ァ-ヺー]*(?:コーポ|ハイツ|マンション|アパート|レジデンス|メゾン|パレス|ヴィラ|ハイム|コート|ビル|荘)[^\s、。]{0,10}?[0-9０-９]{2,4}(?:号室|号)?/g, word: '建物' }
  ];

  function myNumberValid(d) {
    d = nfkcDigits(d).replace(/\D/g, '');
    if (d.length !== 12) return false;
    var digits = d.split('').map(Number), sum = 0;
    for (var n = 1; n <= 11; n++) sum += digits[11 - n] * (n <= 6 ? n + 1 : n - 5);
    var r = sum % 11;
    return (r <= 1 ? 0 : 11 - r) === digits[11];
  }
  function phoneLike(s) {
    var d = nfkcDigits(s).replace(/\D/g, '');
    return d.length >= 10 && d.length <= 11 && d.charAt(0) === '0';
  }

  /**
   * 文章を仮名にする。opts: { labelWord, keepDates }
   * 返り値: { text, map: [{label, originals, kind}], warnings, people: [{name,label}], family: n }
   */
  function mask(text, rosterText, opts) {
    opts = opts || {};
    var people = parseRoster(rosterText);
    var variants = buildVariants(people, opts);
    var givenSet = {};
    people.forEach(function (p) { var n = splitName(p.name); if (n.given) givenSet[n.given] = true; });
    var src = String(text || '');
    var out = '', map = {}, order = [], warnings = [], counters = {};
    function remember(label, original, kind) {
      if (!map[label]) { map[label] = { label: label, originals: [], kind: kind }; order.push(label); }
      if (map[label].originals.indexOf(original) < 0) map[label].originals.push(original);
    }
    function newLabel(word) { counters[word] = (counters[word] || 0) + 1; return '〔' + word + counters[word] + '〕'; }
    var familyLabels = {};

    var i = 0;
    while (i < src.length) {
      var before = i > 0 ? src.charAt(i - 1) : '';
      var hit = null;
      for (var v = 0; v < variants.length; v++) {
        var vt = variants[v];
        if (src.substr(i, vt.text.length) !== vt.text) continue;
        var rest = src.slice(i + vt.text.length);
        // 1文字の姓（林・森・原）は「林間学校」「森川」などと区別できないので、家族の名前の検出には使わない
        if (vt.kind === 'family' && hasKanji(vt.text) && vt.text.length >= 2 && !(before && KANJI.test(before))) {
          // 姓のすぐ後ろに、名簿にない名が続く → 家族などの名前としてまとめて伏せる
          var g = rest.match(GIVEN_AFTER_FAMILY);
          if (g) {
            var gname = g[2].replace(/[様君氏殿]+$/, '');   // 「鈴木 健一様」の「様」は名前に含めない
            if (!gname) { g = null; }
          }
          if (g) {
            if (g[2] !== gname) g = [g[1] + gname, g[1], gname];
            var spaced = g[1] !== '';
            var afterGiven = rest.slice(g[0].length);
            var title = /^(先生|先輩|後輩|校長|教頭|主任|顧問|部長|課長|係長|委員|会長|副会|担任|副担|医師|看護|薬剤|技師|主治|家|宅|様|氏|君|選手|監督|コーチ|病院|医院|商店|会社|事務|所長|園長|施設)/.test(gname + afterGivenPeek(rest, g[0]));
            var looksName = !title && (gname.length >= 2 || spaced) && !givenSet[gname] &&
              (AFTER_NAME.test(afterGiven) || startsWithHonorific(afterGiven) || /^[（(]/.test(afterGiven));
            if (looksName && !/^先生/.test(afterGiven)) {
              var whole = vt.text + g[0];
              var fl = familyLabels[whole] || (familyLabels[whole] = newLabel('家族'));
              hit = { label: fl, text: whole, kindName: '家族などの名前（名簿にない）' };
              break;
            }
          }
        }
        if (vt.kind !== 'full' && !weakOk(vt, before, rest)) continue;
        if (vt.kind === 'full' && before && KANJI.test(before) && !/^(さん|くん|ちゃん|君|様)/.test(rest) && !AFTER_NAME.test(rest)) continue;
        if (vt.ambiguous) {
          hit = { label: '〔姓が同じ人が複数〕', text: vt.text, kindName: '名前（あいまい）' };
          if (warnings.indexOf('ambig:' + vt.text) < 0) warnings.push('ambig:' + vt.text);
        } else {
          hit = { label: vt.label, text: vt.text, kindName: '名前', variantKind: vt.kind };
        }
        break;
      }
      if (hit) {
        out += hit.label;
        remember(hit.label, hit.text, hit.kindName);
        if (hit.variantKind) map[hit.label].kinds = (map[hit.label].kinds || []).concat([hit.variantKind]);
        i += hit.text.length;
      } else { out += src.charAt(i); i++; }
    }

    PATTERNS.forEach(function (p) {
      if (p.kind === '生年月日' && opts.keepDates) return;
      out = out.replace(p.re, function (m) {
        var args = arguments, offset = args[args.length - 2], whole = args[args.length - 1];
        if (p.check === 'mynumber' && !myNumberValid(m)) return m;
        if (p.check === 'phone' && !phoneLike(m)) return m;
        if (p.check === 'birthContext') {
          var ctx = whole.slice(Math.max(0, offset - 8), offset) + m;
          if (!/生|誕生|生年月日|年齢/.test(ctx) && !/生まれ|生$/.test(m)) return m;
        }
        var label = newLabel(p.word);
        if (p.keepGroup) { var keep = args[p.keepGroup]; remember(label, m.slice(keep.length), p.kind); return keep + label; }
        if (p.group) { var gg = args[p.group]; remember(label, gg, p.kind); return m.replace(gg, label); }
        remember(label, m, p.kind);
        return label;
      });
    });
    return {
      text: out,
      map: order.map(function (k) { return map[k]; }),
      warnings: warnings,
      people: people.map(function (p) { return { name: p.name, label: p.label }; }),
      family: Object.keys(familyLabels).length
    };
  }

  // AI が括弧を変えて書いても見つける：〔電話1〕【電話1】[電話1]［電話1］(電話1)（電話1）〈電話1〉
  function bracketVariants(label) {
    var inner = label.replace(/^〔|〕$/g, '');
    var pairs = [['〔', '〕'], ['【', '】'], ['[', ']'], ['［', '］'], ['(', ')'], ['（', '）'], ['〈', '〉'], ['《', '》']];
    return pairs.map(function (p) { return p[0] + inner + p[1]; });
  }
  function toFullWidthAlpha(s) { return s.replace(/[A-Z]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0xFEE0); }); }

  /** 名前の仮名を戻すときの表記：フルネームを見たらフルネーム、そうでなければ文中で使われた名前 */
  function restoreNameFor(m, r) {
    var p = (r.people || []).filter(function (x) { return x.label === m.label; })[0];
    var kinds = m.kinds || [];
    if (p && kinds.indexOf('full') >= 0) return p.name.replace(/ /g, '');
    var given = m.originals.filter(function (o) { return p && splitName(p.name).given === o; })[0];
    if (given) return given;
    return m.originals[0];
  }

  /** AI の回答の中の仮名を、元の表記に戻す */
  function restore(answer, maskResult) {
    var s = String(answer || '');
    var list = (maskResult.map || []).filter(function (m) { return m.kind !== '名前（あいまい）'; })
      .slice().sort(function (a, b) { return b.label.length - a.label.length; });
    list.forEach(function (m) {
      var original = m.kind === '名前' ? restoreNameFor(m, maskResult) : m.originals[0];
      var forms = m.label.charAt(0) === '〔' ? bracketVariants(m.label) : [m.label, toFullWidthAlpha(m.label)];
      forms.forEach(function (f) { s = s.split(f).join(original); });
    });
    var re = new RegExp('[〔【\\[［(（〈《](?:' + LABEL_WORDS.join('|') + ')[0-9]*[〕】\\]］)）〉》]', 'g');
    var left = s.match(re) || [];
    var leftNames = s.match(/児童[A-Z]+|生徒[A-Z]+|利用者[A-Z]+|患者[A-Z]+|お客様[A-Z]+|職員[A-Z]+/g) || [];
    return { text: s, unresolved: left.concat(leftNames) };
  }

  /**
   * 送る前の確認：名簿の名前らしいものが残っていないか。
   * 普通の言葉かもしれないものも含めて「かもしれない」として返す（安心させすぎないため）。
   */
  function leftovers(maskedText, rosterText) {
    var people = parseRoster(rosterText);
    var found = [];
    people.forEach(function (p) {
      var n = splitName(p.name), k = splitName(p.kana);
      var cands = [p.name.replace(/ /g, ''), n.family, n.given, k.family && toHira(k.family), k.given && toHira(k.given),
        k.family && toKata(k.family), k.given && toKata(k.given)].concat(p.nicknames || []).filter(Boolean);
      cands.forEach(function (c) {
        var idx = -1;
        while ((idx = maskedText.indexOf(c, idx + 1)) >= 0) {
          var before = idx > 0 ? maskedText.charAt(idx - 1) : '';
          var rest = maskedText.slice(idx + c.length);
          if (/^先生/.test(rest)) continue;
          if (before && /[0-9０-９]/.test(before)) continue;                 // 10月から
          if (before && !hasKanji(c) && HIRA.test(before) && HIRA.test(c.charAt(0))) continue;   // つもり
          if (before && (KANJI.test(before) || (KATA.test(before) && KATA.test(c.charAt(0))))) continue;
          if (/^と(し|す|な|い|も)/.test(rest)) continue;                  // 凛とした
          if (c.length < 2 && /^[0-9０-９]/.test(rest)) continue;           // 月1回
          // 伏せていない形（「光の席」「翼から」）も含め、名前の後ろに来やすい形なら知らせる
          var nameLike = startsWithHonorific(rest) || AFTER_SHORT.test(rest) || /^の/.test(rest);
          if (!nameLike) continue;
          if (hasKanji(c) && c.length >= 2 && !AFTER_NAME.test(rest) && !startsWithHonorific(rest)) continue;
          var ctx = maskedText.slice(Math.max(0, idx - 4), idx + c.length + 4).replace(/\s+/g, ' ');
          var item = c + '（…' + ctx + '…）';
          if (found.indexOf(item) < 0) found.push(item);
        }
      });
    });
    return found;
  }

  var api = { parseRoster: parseRoster, buildVariants: buildVariants, mask: mask, restore: restore, leftovers: leftovers,
    myNumberValid: myNumberValid, toHira: toHira, toKata: toKata };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Nanashi = api;
})(this);
