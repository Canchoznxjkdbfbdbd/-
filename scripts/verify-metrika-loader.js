#!/usr/bin/env node
/**
 * Smoke: Yandex Metrika loader keeps counter id, official ym stub + init queue,
 * async tag.js inject, no hard abort that removes the script, webvisor off.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const indexHtml = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const scriptJs = fs.readFileSync(path.join(root, 'public/script.js'), 'utf8');

/** @type {[string, RegExp, string][]} */
const checks = [
  ['index counter id', /mc\.yandex\.ru\/watch\/114157729/, indexHtml],
  ['index cache bust metrika-stub', /script\.js\?v=20261129-metrika-stub/, indexHtml],
  ['index no sync tag.js in head', /^(?![\s\S]*mc\.yandex\.ru\/metrika\/tag\.js)[\s\S]*$/, indexHtml],
  ['script fallback id', /__nkMetrikaId[\s\S]*114157729/, scriptJs],
  ['script schedule fn', /function scheduleYandexMetrika/, scriptJs],
  ['script ym stub queue', /window\.ym\.a\s*=\s*window\.ym\.a\s*\|\|\s*\[\]/, scriptJs],
  ['script ym init call', /window\.ym\(Number\(id\),\s*'init'/, scriptJs],
  ['script webvisor off', /webvisor:\s*false/, scriptJs],
  ['script tag.js url', /mc\.yandex\.ru\/metrika\/tag\.js/, scriptJs],
  ['script no removeChild abort', /^(?![\s\S]*removeChild\(scriptEl\))[\s\S]*$/, scriptJs],
  ['script no 4s hard abort', /^(?![\s\S]*},\s*4000\))[\s\S]*$/, scriptJs],
];

let failed = 0;
for (const [name, re, src] of checks) {
  const ok = re.test(src);
  console.log(ok ? 'OK  ' : 'FAIL', name);
  if (!ok) failed += 1;
}

if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log(`\nAll ${checks.length} Metrika loader checks passed`);
