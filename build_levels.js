/* build_levels.js — deterministic generator for DEAD END.
   Produces levels.js: window.LEVELS = [...] with maze rows + troll features.
   Run: node build_levels.js   (regenerates identical output from fixed seed) */
'use strict';
const fs = require('fs');

// ---- seeded RNG (mulberry32) ----
function rng(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// troll poster lines (original copy)
const SIGNS = [
  'NOTHING TO SEE HERE', 'DEAD END :)', 'TOLD YOU', 'WRONG WAY GENIUS',
  'GO BACK', 'NICE TRY', 'ALMOST! (NO)', 'EXIT IS NOT HERE',
  'DID YOU REALLY THINK?', 'SKILL ISSUE', 'KEEP WALKING CLOWN', 'HA. HA. HA.',
  '404 EXIT NOT FOUND', 'THIS WAY -> (JK)', 'RAGE +1', 'SO CLOSE. NOPE.',
  'L + LOST', 'NOT TODAY', 'TURN AROUND', 'BOZO DETECTED',
];
const DOOR_SIGNS = ['LOCKED. TOLD YOU.', 'NOT THIS DOOR', 'FAKE EXIT', 'NICE TRY :)'];

// 10 themed levels: [name, cells(odd grid=2c+1), fog, signFrac, trapFrac, teleporters, fakeDoors]
const THEMES = [
  ['First Steps',    5, 11, 0.5, 0.0, 0, 0],
  ['The Forking Path', 6, 10, 0.8, 0.0, 0, 1],
  ['Pitfall',        7,  9, 0.6, 0.5, 0, 1],
  ['Hall of Lies',   7, 10, 1.0, 0.2, 0, 2],
  ['Teleparty',      8,  9, 0.6, 0.1, 3, 1],
  ['Mind the Gap',   8,  8, 0.7, 0.5, 0, 2],
  ['Blackout',       8,  3.4, 0.5, 0.3, 0, 1],
  ['The Spiral',     9,  9, 0.7, 0.3, 2, 2],
  ['Backstabber',   10,  7, 0.6, 0.4, 3, 2],
  ['Dead End',      11,  6.5, 0.9, 0.5, 3, 3],
];

function genMaze(cells, rand) {
  const W = cells * 2 + 1, H = cells * 2 + 1;
  const g = Array.from({ length: H }, () => Array(W).fill('#'));
  const visited = Array.from({ length: cells }, () => Array(cells).fill(false));
  const stack = [[0, 0]];
  visited[0][0] = true;
  g[1][1] = '.';
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]].filter(([dx, dy]) => {
      const nx = cx + dx, ny = cy + dy;
      return nx >= 0 && ny >= 0 && nx < cells && ny < cells && !visited[ny][nx];
    });
    if (!dirs.length) { stack.pop(); continue; }
    const [dx, dy] = dirs[(rand() * dirs.length) | 0];
    const nx = cx + dx, ny = cy + dy;
    visited[ny][nx] = true;
    // carve cell + wall between
    g[ny * 2 + 1][nx * 2 + 1] = '.';
    g[cy * 2 + 1 + dy][cx * 2 + 1 + dx] = '.';
    stack.push([nx, ny]);
  }
  return g;
}

// BFS distances over floor cells from a start
function bfs(g, sx, sy) {
  const H = g.length, W = g[0].length;
  const dist = Array.from({ length: H }, () => Array(W).fill(-1));
  dist[sy][sx] = 0;
  const q = [[sx, sy]];
  let head = 0, far = [sx, sy];
  while (head < q.length) {
    const [x, y] = q[head++];
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (g[ny][nx] !== '.' || dist[ny][nx] !== -1) continue;
      dist[ny][nx] = dist[y][x] + 1;
      if (dist[ny][nx] > dist[far[1]][far[0]]) far = [nx, ny];
      q.push([nx, ny]);
    }
  }
  return { dist, far };
}

// cells on the shortest start->exit path (to keep traps/teleporters OFF it)
function pathCells(g, sx, sy, ex, ey) {
  const { dist } = bfs(g, sx, sy);
  const set = new Set();
  let x = ex, y = ey;
  set.add(x + ',' + y);
  while (!(x === sx && y === sy)) {
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      const nx = x + dx, ny = y + dy;
      if (g[ny] && g[ny][nx] === '.' && dist[ny][nx] === dist[y][x] - 1) {
        x = nx; y = ny; set.add(x + ',' + y); break;
      }
    }
  }
  return set;
}

function neighborsFloor(g, x, y) {
  let n = [];
  for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
    if (g[y + dy] && g[y + dy][x + dx] === '.') n.push([dx, dy]);
  }
  return n;
}

const levels = [];
THEMES.forEach((theme, li) => {
  const [name, cells, fog, signFrac, trapFrac, nTele, nDoors] = theme;
  const rand = rng(1000 + li * 7919);
  const g = genMaze(cells, rand);
  const sx = 1, sy = 1;
  const { far } = bfs(g, sx, sy);
  const [ex, ey] = far;
  const onPath = pathCells(g, sx, sy, ex, ey); // compute while exit is still '.'
  g[ey][ex] = 'E';

  // dead ends = floor cells (deg 1), excluding start & exit & path
  const deadEnds = [];
  for (let y = 0; y < g.length; y++)
    for (let x = 0; x < g[0].length; x++) {
      if (g[y][x] !== '.') continue;
      if ((x === sx && y === sy) || onPath.has(x + ',' + y)) continue;
      if (neighborsFloor(g, x, y).length === 1) deadEnds.push([x, y]);
    }
  // shuffle deterministically
  for (let i = deadEnds.length - 1; i > 0; i--) {
    const j = (rand() * (i + 1)) | 0;[deadEnds[i], deadEnds[j]] = [deadEnds[j], deadEnds[i]];
  }

  const signs = {};
  let nextSign = 0; // index into a..z
  const letter = () => String.fromCharCode(97 + (nextSign++));

  // place a sign on the back wall of a dead end
  function placeSign(x, y, text) {
    const open = neighborsFloor(g, x, y)[0]; // direction toward corridor
    const bx = x - open[0], by = y - open[1]; // wall behind
    if (g[by] && g[by][bx] === '#') {
      const ch = letter(); g[by][bx] = ch; signs[ch] = text;
      return true;
    }
    return false;
  }

  let di = 0;
  const doors = {};
  const teleporters = {};
  let signCount = 0;

  // 1) teleporters first — pair up dead-end floors (off path), face a sign behind each
  const teleCells = [];
  for (let k = 0; k < nTele * 2 && di < deadEnds.length; di++, k++) {
    teleCells.push(deadEnds[di]);
  }
  for (let p = 0; p + 1 < teleCells.length; p += 2) {
    const a = teleCells[p], b = teleCells[p + 1];
    const dch = String((p / 2 | 0) + 1);
    g[a[1]][a[0]] = dch; g[b[1]][b[0]] = dch;
    teleporters[dch] = [[a[0], a[1]], [b[0], b[1]]];
  }

  // 2) fake doors on some dead-end back walls (still '#')
  for (let k = 0; k < nDoors && di < deadEnds.length; di++) {
    const [x, y] = deadEnds[di];
    const open = neighborsFloor(g, x, y)[0];
    const bx = x - open[0], by = y - open[1];
    if (g[by] && g[by][bx] === '#') {
      const ch = letter(); g[by][bx] = ch; signs[ch] = DOOR_SIGNS[k % DOOR_SIGNS.length];
      doors[ch] = true; k++;
    }
  }

  // 3) traps on a fraction of remaining dead ends, with a mocking sign behind
  const remaining = deadEnds.length - di;
  const nTrap = Math.round(remaining * trapFrac);
  for (let k = 0; k < nTrap && di < deadEnds.length; k++, di++) {
    const [x, y] = deadEnds[di];
    if (placeSign(x, y, SIGNS[(li * 5 + k) % SIGNS.length])) signCount++;
    g[y][x] = 'T';
  }

  // 4) sign EVERY remaining dead end — no bare hallways (this is the whole joke)
  for (; di < deadEnds.length; di++) {
    const [x, y] = deadEnds[di];
    if (placeSign(x, y, SIGNS[(li * 3 + di) % SIGNS.length])) signCount++;
  }

  g[sy][sx] = 'S';
  levels.push({
    name, fog, theme: name,
    start: [sx, sy], exit: [ex, ey],
    rows: g.map(r => r.join('')),
    signs, doors, teleporters,
  });
});

const out = '/* AUTO-GENERATED by build_levels.js — do not edit by hand */\n' +
  'window.LEVELS = ' + JSON.stringify(levels, null, 1) + ';\n';
fs.writeFileSync(__dirname + '/levels.js', out);
console.log('wrote levels.js —', levels.length, 'levels');
levels.forEach((l, i) => console.log(` ${i + 1}. ${l.name}  ${l.rows[0].length}x${l.rows.length}  signs:${Object.keys(l.signs).length} tele:${Object.keys(l.teleporters).length}`));
