// The TV page is opened straight on smart TVs, whose browsers are old versions of Chrome
// (a 2018 TV has Chrome 56, a 2020 one has Chrome 69). One newer bit of JavaScript stops
// the whole page, and newer CSS is silently ignored. This lists the ones easy to slip in.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const read = (f) => fs.readFileSync(path.join(__dirname, '../public', f), 'utf8');

const NEW_JS = {
  '??': /(?<!\?)\?\?(?!\?)/,
  '?.': /\?\.[a-zA-Z_[(]/,
  'object spread': /[{,]\s*\.\.\.[^}\]()]*\}/,
  'catch without (e)': /catch\s*\{/,
  'newer built-ins': /\.(flatMap|flat|padStart|padEnd|replaceAll|matchAll|at|finally|fromEntries|allSettled)\(/,
};
const NEW_CSS = {
  inset: /[\s;{]inset:/,
  'place-items': /place-(items|content|self):/,
  'gap (use margins)': /[\s;{-]gap:/,
  'display: grid': /display:\s*(inline-)?grid/,
  ':has() / :is() / :where()': /:(has|is|where)\(/,
  '#rrggbbaa colours': /#([0-9a-f]{8}|[0-9a-f]{4})\b/i,
  'two positions on one gradient colour': /(\)|#[0-9a-f]{3,6}|\b(?!at\b)[a-z]+)\s+[\d.]+(px|%|deg)?\s+[\d.]+(px|%|deg)\s*[,)]/i,
  'min() / max() / clamp()': /[\s(:](min|max|clamp)\(/,
  'aspect-ratio': /aspect-ratio:/,
};

for (const f of ['js/game.js', 'js/sound.js', 'js/net.js', 'js/tv.js']) {
  test(`${f} runs in smart TV browsers`, () => {
    for (const [name, re] of Object.entries(NEW_JS)) assert.doesNotMatch(read(f), re, name);
  });
}
const SHEETS = ['css/tv.css', 'css/tv-spotlight.css'];
test('the TV stylesheets work in smart TV browsers', () => {
  for (const f of SHEETS) for (const [name, re] of Object.entries(NEW_CSS)) assert.doesNotMatch(read(f), re, `${f}: ${name}`);
});


test('everything heavy is kept to high performance mode', () => {
  const css = SHEETS.map(read).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/animation|transition|shadow|gradient|filter|opacity/.test(body) && !/^\s*(\d+%|from|to)/.test(selector)) assert.match(selector, /^\s*(@media[^{]*)?html\.high/, selector.trim());
  }
});
