// node tools/build.mjs — embeds src/core.js into src/index.template.html and writes index.html (one offline file).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tpl = fs.readFileSync(path.join(root, 'src', 'index.template.html'), 'utf8');
const core = fs.readFileSync(path.join(root, 'src', 'core.js'), 'utf8');
fs.writeFileSync(path.join(root, 'index.html'), tpl.replace('/*CORE*/', () => core.trim()));
console.log('wrote index.html');
