// node tests/run_tests.mjs — masks the corpus with nanashi (roster-based) and with a roster-free baseline,
// counts leaks and broken ordinary words, checks restore round-trips, and checks index.html stays offline.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const corpus = JSON.parse(fs.readFileSync(path.join(here, 'corpus.json'), 'utf8'));
let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('  ok   ' + name); }
  else { failed++; console.log('  FAIL ' + name + (detail ? '\n       ' + detail : '')); }
}

// index.html に埋め込まれた core を取り出して動かす（ブラウザ版と同じコード）
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const m = html.match(/<script id="core">([\s\S]*?)<\/script>/);
const coreSrc = fs.readFileSync(path.join(root, 'src', 'core.js'), 'utf8');
check('index.html の core が src/core.js と同じ', m && m[1].trim() === coreSrc.trim());
const ctx = {}; vm.createContext(ctx); vm.runInContext(m ? m[1] : coreSrc, ctx);
const N = ctx.Nanashi;

// 名簿を使わない一律マスク（比較用）：敬称つきの名前らしい語と番号類だけを消す
function baseline(text) {
  return text
    .replace(/[一-鿿぀-ヿー]{1,4}(?=(さん|くん|君|ちゃん|様))/g, '〔名前〕')
    .replace(/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g, '〔メール〕')
    .replace(/0\d{1,4}-\d{1,4}-\d{3,4}/g, '〔電話〕');
}

function score(maskFn) {
  let leaks = [], broken = [];
  for (const t of corpus.texts) {
    const out = maskFn(t.text);
    for (const s of t.mustNotRemain) if (out.includes(s)) leaks.push(`「${s}」← ${t.text}\n         → ${out}`);
    for (const s of t.mustRemain) if (!out.includes(s)) broken.push(`「${s}」が消えた ← ${t.text}\n         → ${out}`);
  }
  return { leaks, broken };
}

console.log(`1. 名簿を使った仮名化（${corpus.texts.length} 文）`);
const nan = score(text => N.mask(text, corpus.roster, { labelWord: corpus.labelWord }).text);
const base = score(baseline);
const total = corpus.texts.reduce((a, t) => a + t.mustNotRemain.length, 0);
const totalKeep = corpus.texts.reduce((a, t) => a + t.mustRemain.length, 0);
console.log(`     nanashi       漏れ ${nan.leaks.length}/${total}  壊した普通の語 ${nan.broken.length}/${totalKeep}`);
console.log(`     名簿なし(比較) 漏れ ${base.leaks.length}/${total}  壊した普通の語 ${base.broken.length}/${totalKeep}`);
check('名前・番号の漏れが 0', nan.leaks.length === 0, nan.leaks.join('\n       '));
check('普通の語（健康・まことに・林間学校・清水寺など）を壊さない', nan.broken.length === 0, nan.broken.join('\n       '));
check('名簿なしの一律マスクより漏れが少ない', nan.leaks.length < base.leaks.length);

console.log('2. 元に戻す');
{
  const src = '山田太郎さんは、運動会でリーダーとして学級をまとめました。鈴木美咲さんの保護者の電話番号は090-1234-5678です。';
  const r = N.mask(src, corpus.roster, { labelWord: '児童' });
  const answer = r.text.replace('学級をまとめました', '学級をまとめ、周りから頼りにされています');
  const back = N.restore(answer, r);
  check('仮名を元の氏名・番号に戻す', back.text === src.replace('学級をまとめました', '学級をまとめ、周りから頼りにされています'), back.text);
  const ai = r.text.replace(/児童A/g, '児童Ａ');
  check('AI が全角の「児童Ａ」と書いても戻す', N.restore(ai, r).text.includes('山田太郎'));
  const r2 = N.mask('佐藤さんが来ました。', corpus.roster, {});
  check('同じ姓が二人いるときは、どちらとも決めずに〔姓が同じ人が複数〕にして警告する', r2.text.includes('〔姓が同じ人が複数〕') && r2.warnings.length === 1, r2.text);
  check('残った仮名は「戻せなかった」と知らせる', N.restore('〔電話9〕に連絡', r).unresolved.length === 1);
}

console.log('3. 送る前の最終確認');
{
  check('名簿の名前が残っていたら見つける', N.leftovers('山田くんと話した', corpus.roster).some(x => x.startsWith('山田')));
  check('仮名にした文には残っていない', N.leftovers(N.mask(corpus.texts[0].text, corpus.roster).text, corpus.roster).length === 0);
  check('マイナンバーのチェックデジットを検証する', N.myNumberValid('123456789018') && !N.myNumberValid('123456789012'));
}

console.log('4. 通信しないことを確かめる');
{
  check('index.html に通信を禁じる CSP（connect-src 等を none）がある', /http-equiv="Content-Security-Policy"[^>]*default-src 'none'/.test(html));
  check('外部のスクリプト・画像・フォントを読み込まない', !/<script[^>]+src=|<link[^>]+href="http|<img[^>]+src="http|@import|url\(http/i.test(html));
  check('fetch・XMLHttpRequest・WebSocket・sendBeacon を使わない', !/fetch\(|XMLHttpRequest|WebSocket|sendBeacon|navigator\.sendBeacon/.test(html));
  check('localStorage などに名簿や対応表を保存しない', !/localStorage|sessionStorage|indexedDB|document\.cookie/.test(html));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
