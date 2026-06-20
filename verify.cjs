#!/usr/bin/env node
/* verify.cjs — proves DEAD END is beatable + actually rage-baity, and JS parses.
   Run: node verify.cjs   (exit 0 = all good) */
'use strict';
const fs = require('fs'), cp = require('child_process'), path = require('path');
const dir = __dirname;
let fail = 0;
const ok = m => console.log('  ✅ ' + m);
const bad = m => { console.log('  ❌ ' + m); fail++; };

// ---- 1. JS parses ----
for (const f of ['engine.js', 'levels.js', 'build_levels.js', 'leaderboard.js']) {
  try { cp.execSync(`node --check "${path.join(dir, f)}"`); ok(`${f} parses`); }
  catch (e) { bad(`${f} SYNTAX ERROR: ${e.message.split('\n')[0]}`); }
}

// ---- load levels ----
const src = fs.readFileSync(path.join(dir, 'levels.js'), 'utf8');
const LEVELS = (new Function('window', src + ';return window.LEVELS;'))({});
if (!Array.isArray(LEVELS) || LEVELS.length !== 10) bad(`expected 10 levels, got ${LEVELS && LEVELS.length}`);
else ok(`10 levels loaded`);

const isWall = ch => ch === '#' || (ch >= 'a' && ch <= 'z');
const isFloor = ch => !isWall(ch); // '.','S','E','T','1'-'9',' '

// BFS from S to E walking ONLY clean floor ('.', 'S', 'E') — must NOT need traps/teleporters
function beatable(map) {
  let sx, sy, ex, ey;
  for (let y = 0; y < map.length; y++) for (let x = 0; x < map[y].length; x++) {
    if (map[y][x] === 'S') { sx = x; sy = y; } if (map[y][x] === 'E') { ex = x; ey = y; }
  }
  if (sx === undefined || ex === undefined) return { ok: false, why: 'missing S or E' };
  const safe = (x, y) => { const c = map[y] && map[y][x]; return c === '.' || c === 'S' || c === 'E'; };
  const seen = new Set([sx + ',' + sy]), q = [[sx, sy]];
  let h = 0;
  while (h < q.length) {
    const [x, y] = q[h++];
    if (x === ex && y === ey) return { ok: true, sx, sy, ex, ey };
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
      if (!seen.has(k) && safe(nx, ny)) { seen.add(k); q.push([nx, ny]); }
    }
  }
  return { ok: false, why: 'no trap-free path S->E', sx, sy, ex, ey };
}

console.log('\nLevel checks:');
LEVELS.forEach((L, i) => {
  const tag = `L${i + 1} "${L.name}"`;
  const map = L.rows;
  // rectangular + bordered
  const w = map[0].length;
  if (!map.every(r => r.length === w)) bad(`${tag}: rows not equal length`);
  // beatable
  const b = beatable(map);
  if (!b.ok) bad(`${tag}: NOT BEATABLE (${b.why})`);
  // exit/start coords match metadata
  if (L.start[0] !== b.sx || L.start[1] !== b.sy) bad(`${tag}: start meta != map S`);
  if (L.exit[0] !== b.ex || L.exit[1] !== b.ey) bad(`${tag}: exit meta != map E`);
  // every sign-letter wall has text; every signs key appears on map
  const onMap = new Set();
  map.forEach(r => [...r].forEach(c => { if (c >= 'a' && c <= 'z') onMap.add(c); }));
  for (const c of onMap) if (!(L.signs && L.signs[c])) bad(`${tag}: wall '${c}' has no sign text`);
  for (const c of Object.keys(L.signs || {})) if (!onMap.has(c)) bad(`${tag}: sign '${c}' not placed on map`);
  // teleporter pairs valid (each digit appears exactly twice)
  for (const d of Object.keys(L.teleporters || {})) {
    let n = 0; map.forEach(r => [...r].forEach(c => { if (c === d) n++; }));
    if (n !== 2) bad(`${tag}: teleporter '${d}' appears ${n}x (need 2)`);
  }
  // rage check: must have at least one troll element
  const signs = onMap.size, traps = map.join('').split('T').length - 1, tele = Object.keys(L.teleporters || {}).length;
  if (signs + traps + tele === 0) bad(`${tag}: NO RAGE ELEMENTS (no signs/traps/teleporters)`);
  if (!fail) ok(`${tag}: beatable · ${signs} signs · ${traps} traps · ${tele} teleporters`);
});

console.log('\n' + (fail ? `❌ ${fail} problem(s)` : '✅ ALL CHECKS PASSED — beatable + rage-baity + parses'));
process.exit(fail ? 1 : 0);
