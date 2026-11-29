// Command-line twin of index.html (same core). For tests and stand-in trials.
//   node tools/cli.mjs mask <roster.txt> <text.txt> [state.json] [labelWord]   → prints the masked text, map, leftovers; saves state
//   node tools/cli.mjs restore <state.json> <answer.txt>                        → prints the restored answer
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const N = require('../src/core.js');
const [cmd, a, b, c, d] = process.argv.slice(2);
if (cmd === 'mask') {
  const roster = fs.readFileSync(a, 'utf8');
  const text = fs.readFileSync(b, 'utf8');
  const r = N.mask(text, roster, { labelWord: d || '児童' });
  if (c) fs.writeFileSync(c, JSON.stringify(r, null, 2));
  console.log('--- 伏せた文章（AI に貼る）---\n' + r.text);
  console.log('--- 置き換えた表 ---');
  r.map.forEach(m => console.log(`${m.label} ← ${m.originals.join('、')}（${m.kind}）`));
  const left = N.leftovers(r.text, roster);
  console.log('--- 確認 ---\n' + (left.length ? '名簿の名前らしい文字が残っています：' + left.join('、') : '名簿の名前は残っていません。'));
  if (r.warnings.length) console.log('同じ姓の人が複数いるため、姓だけの呼び方は〔姓が同じ人が複数〕にしました。');
} else if (cmd === 'restore') {
  const r = JSON.parse(fs.readFileSync(a, 'utf8'));
  const out = N.restore(fs.readFileSync(b, 'utf8'), r);
  console.log(out.text);
  if (out.unresolved.length) console.log('--- 戻せなかった印 --- ' + out.unresolved.join('、'));
} else {
  console.log('usage: mask <roster> <text> [state] [labelWord] | restore <state> <answer>');
}
