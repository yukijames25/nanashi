// node tests/score_trial.mjs <dir> [roster.txt] [answer_key.json]
// Scores nanashi on a stand-in's own roster (roster.txt), texts (textNN.txt) and answer key (answer_key.json):
//   mustHide that remain  → leaks (split into names on the roster vs. people not on the roster)
//   mustKeep that vanish → broken ordinary words
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const N = require('../src/core.js');

const dir = process.argv[2];
const rosterFile = process.argv[3] || 'roster.txt';
const keyFile = process.argv[4] || 'answer_key.json';
const roster = fs.readFileSync(path.join(dir, rosterFile), 'utf8');
const key = JSON.parse(fs.readFileSync(path.join(dir, keyFile), 'utf8'));
const people = N.parseRoster(roster);
const rosterParts = new Set();
for (const p of people) {
  const [f, ...g] = p.name.split(' ');
  [p.name.replace(/ /g, ''), f, g.join('')].forEach(x => x && rosterParts.add(x));
  if (p.kana) { const [kf, ...kg] = p.kana.split(' '); [p.kana.replace(/ /g, ''), p.kana, kf, kg.join('')].forEach(x => x && rosterParts.add(N.toHira(x))); }
  (p.nicknames || []).forEach(x => rosterParts.add(x));
}
const onRoster = s => rosterParts.has(s) || rosterParts.has(N.toHira(s)) || [...rosterParts].some(r => r.length >= 2 && s.includes(r));

let leaksRoster = [], leaksOther = [], broken = [], texts = 0, textsWithRosterLeak = 0;
for (const [file, k] of Object.entries(key)) {
  const p = path.join(dir, file);
  if (!fs.existsSync(p)) continue;
  texts++;
  const src = fs.readFileSync(p, 'utf8');
  const out = N.mask(src, roster, {}).text;
  let scrub = out;
  for (const w of k.mustKeep) scrub = scrub.split(w).join('□'.repeat(w.length));
  let rosterLeakHere = false;
  for (const h of k.mustHide) {
    if (!scrub.includes(h)) continue;
    if (onRoster(h)) { leaksRoster.push(`${file}: ${h}`); rosterLeakHere = true; } else leaksOther.push(`${file}: ${h}`);
  }
  if (rosterLeakHere) textsWithRosterLeak++;
  for (const w of k.mustKeep) if (!out.includes(w)) broken.push(`${file}: ${w}`);
}
const total = Object.values(key).reduce((a, k) => a + k.mustHide.length, 0);
console.log(`文章 ${texts} 個 / 伏せるべき文字列 ${total}`);
console.log(`名簿の人の名前・番号が残った: ${leaksRoster.length}（${textsWithRosterLeak} 文章）  ${leaksRoster.join(' / ')}`);
console.log(`名簿にない人の名前が残った: ${leaksOther.length}  ${leaksOther.join(' / ')}`);
console.log(`壊れた普通の言葉: ${broken.length}  ${broken.join(' / ')}`);
console.log(JSON.stringify({ texts, total, leaksRoster: leaksRoster.length, textsWithRosterLeak, leaksOther: leaksOther.length, broken: broken.length }));
