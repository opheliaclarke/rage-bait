/* engine.js — DEAD END raycaster. Vanilla JS, no libs.
   First-person wooden-maze troll walker. window.GAME drives it. */
'use strict';
(function () {

// ---------- internal render buffer ----------
const RW = 320, RH = 200;          // internal resolution (scaled up to canvas)
const HALF = RH / 2;
let display, dctx, buf, bctx, img, pix, zbuf;

// ---------- color helpers (ABGR little-endian for ImageData) ----------
function rgb(r, g, b) { return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0; }
function shade(c, s) { // multiply rgb by s (0..1)
  const r = (c & 255) * s | 0, g = (c >> 8 & 255) * s | 0, b = (c >> 16 & 255) * s | 0;
  return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
}

// ---------- texture factory ----------
function makeTex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d'); draw(x, size, c);
  const d = x.getImageData(0, 0, size, size).data;
  return { size, mask: size - 1, data: new Uint32Array(d.buffer.slice(0)) };
}
function plankGrain(ctx, x0, y0, w, h, base, dark) {
  // subtle horizontal grain + edge shading inside a plank rect
  for (let i = 0; i < h; i += 2) {
    const t = (Math.sin(i * 0.7 + x0) * 0.5 + 0.5) * 0.12;
    ctx.fillStyle = `rgba(0,0,0,${t})`;
    ctx.fillRect(x0, y0 + i, w, 1);
  }
  ctx.strokeStyle = dark; ctx.lineWidth = 1;
  ctx.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);
}

let TEX = {};
function buildTextures() {
  // wood WALL — vertical planks, warm brown
  TEX.wall = makeTex(64, (c, s) => {
    c.fillStyle = '#6b4a2b'; c.fillRect(0, 0, s, s);
    const pw = 16;
    for (let px = 0; px < s; px += pw) {
      const tone = 92 + (Math.sin(px) * 16 | 0);
      c.fillStyle = `rgb(${tone + 18},${tone - 18},${tone - 50})`;
      c.fillRect(px, 0, pw, s);
      plankGrain(c, px, 0, pw, s, null, 'rgba(40,24,10,0.7)');
    }
  });
  // FLOOR — lighter parquet, horizontal boards
  TEX.floor = makeTex(64, (c, s) => {
    c.fillStyle = '#b98a52'; c.fillRect(0, 0, s, s);
    const ph = 16;
    for (let py = 0; py < s; py += ph) {
      const off = (py / ph % 2) * 8;
      for (let bx = -off; bx < s; bx += 32) {
        const tone = 150 + (Math.sin(bx + py) * 18 | 0);
        c.fillStyle = `rgb(${tone + 14},${tone - 14},${tone - 48})`;
        c.fillRect(bx, py, 32, ph);
        plankGrain(c, bx, py, 32, ph, null, 'rgba(70,44,18,0.6)');
      }
    }
  });
  // CEILING — dark beams
  TEX.ceil = makeTex(64, (c, s) => {
    c.fillStyle = '#241a12'; c.fillRect(0, 0, s, s);
    c.fillStyle = '#3a2a1a';
    for (let py = 0; py < s; py += 21) c.fillRect(0, py, s, 14);
    c.strokeStyle = 'rgba(0,0,0,0.6)';
    for (let py = 0; py < s; py += 21) { c.beginPath(); c.moveTo(0, py + 17); c.lineTo(s, py + 17); c.stroke(); }
  });
  // FAKE DOOR — paneled wooden door
  TEX.door = makeTex(128, (c, s) => {
    c.fillStyle = '#3c2614'; c.fillRect(0, 0, s, s);
    const g = c.createLinearGradient(0, 0, s, 0);
    g.addColorStop(0, '#7a4f28'); g.addColorStop(.5, '#915f30'); g.addColorStop(1, '#6b4422');
    c.fillStyle = g; c.fillRect(8, 4, s - 16, s - 4);
    c.strokeStyle = '#2a1a0c'; c.lineWidth = 3;
    [[18, 14, s - 36, s / 2 - 26], [18, s / 2 + 8, s - 36, s / 2 - 24]].forEach(p => {
      c.fillStyle = '#7a5230'; c.fillRect(p[0], p[1], p[2], p[3]);
      c.strokeRect(p[0], p[1], p[2], p[3]);
    });
    c.fillStyle = '#d9b441'; c.beginPath(); c.arc(s - 24, s / 2, 6, 0, 7); c.fill(); // handle
  });
  // EXIT portal sprite (transparent bg) — green glowing doorway with EXIT
  TEX.exit = makeTex(128, (c, s) => {
    c.clearRect(0, 0, s, s);
    const g = c.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(120,255,170,0.95)');
    g.addColorStop(.5, 'rgba(40,210,110,0.85)');
    g.addColorStop(1, 'rgba(0,90,40,0)');
    c.fillStyle = g; c.fillRect(0, 0, s, s);
    c.fillStyle = 'rgba(8,40,20,0.9)'; c.fillRect(s * .28, s * .14, s * .44, s * .74);
    c.strokeStyle = '#9dffc4'; c.lineWidth = 4; c.strokeRect(s * .28, s * .14, s * .44, s * .74);
    c.fillStyle = '#eafff0'; c.font = `bold ${s * .15}px Arial`; c.textAlign = 'center';
    c.fillText('EXIT', s / 2, s * .56);
  });
  TEX.exitTile = rgb(40, 200, 110);
}

// sign textures cached by text
const signCache = {};
function signTex(text) {
  if (signCache[text]) return signCache[text];
  const t = makeTex(128, (c, s) => {
    // wood backing
    c.fillStyle = '#5e4127'; c.fillRect(0, 0, s, s);
    for (let px = 0; px < s; px += 16) { c.fillStyle = px % 32 ? '#5a3e25' : '#674729'; c.fillRect(px, 0, 16, s); }
    // poster
    const px = 14, py = 22, pw = s - 28, ph = s - 50;
    c.fillStyle = '#f3ecd8'; c.fillRect(px, py, pw, ph);
    c.strokeStyle = '#c0392b'; c.lineWidth = 4; c.strokeRect(px + 4, py + 4, pw - 8, ph - 8);
    c.fillStyle = '#1c1c1c'; c.textAlign = 'center'; c.textBaseline = 'middle';
    const words = text.split(' '); const lines = []; let line = '';
    c.font = 'bold 17px Arial';
    words.forEach(w => {
      if (c.measureText((line + ' ' + w).trim()).width > pw - 20) { lines.push(line); line = w; }
      else line = (line + ' ' + w).trim();
    });
    if (line) lines.push(line);
    const lh = 19, y0 = py + ph / 2 - (lines.length - 1) * lh / 2;
    lines.forEach((l, i) => c.fillText(l, s / 2, y0 + i * lh));
  });
  signCache[text] = t; return t;
}

// ---------- map / level state ----------
const G = {
  state: 'menu', level: 0, L: null, map: null, W: 0, H: 0,
  posX: 1.5, posY: 1.5, dirX: 1, dirY: 0, planeX: 0, planeY: 0.66,
  fog: 9, signs: {}, doors: {}, teleporters: {}, exit: [0, 0], start: [0, 0],
  rage: 0, teleCd: 0, flash: 0, flashCol: '#c0392b', won: false,
  keys: {}, lastT: 0, running: false, bob: 0,
};

function isWall(ch) { return ch === '#' || (ch >= 'a' && ch <= 'z'); }
function cellAt(x, y) {
  if (x < 0 || y < 0 || x >= G.W || y >= G.H) return '#';
  return G.map[y][x];
}

function setDir(angle) {
  G.dirX = Math.cos(angle); G.dirY = Math.sin(angle);
  G.planeX = -Math.sin(angle) * 0.66; G.planeY = Math.cos(angle) * 0.66;
}

function loadLevel(i) {
  const L = window.LEVELS[i];
  G.level = i; G.L = L;
  G.map = L.rows.map(r => r.split(''));
  G.W = G.map[0].length; G.H = G.map.length;
  G.fog = L.fog; G.signs = L.signs || {}; G.doors = L.doors || {};
  G.teleporters = L.teleporters || {}; G.exit = L.exit; G.start = L.start;
  G.posX = L.start[0] + 0.5; G.posY = L.start[1] + 0.5;
  setDir(0); G.teleCd = 0; G.flash = 0; G.won = false; G.bob = 0;
  // face toward an open neighbor so you don't stare at a wall
  for (const [a, dx, dy] of [[0, 1, 0], [Math.PI / 2, 0, 1], [Math.PI, -1, 0], [-Math.PI / 2, 0, -1]])
    if (!isWall(cellAt(G.start[0] + dx, G.start[1] + dy))) { setDir(a); break; }
}

// ---------- rendering ----------
function fogShade(dist) {
  let s = 1 - dist / G.fog;
  if (s < 0.06) s = 0.06; if (s > 1) s = 1;
  return s;
}

function renderFloorCeil() {
  const rdx0 = G.dirX - G.planeX, rdy0 = G.dirY - G.planeY;
  const rdx1 = G.dirX + G.planeX, rdy1 = G.dirY + G.planeY;
  const ftex = TEX.floor, ctex = TEX.ceil, FS = ftex.size, FM = ftex.mask;
  const fd = ftex.data, cd = ctex.data;
  for (let y = HALF + 1; y < RH; y++) {
    const p = y - HALF;
    const rowDist = HALF / p;
    const sh = fogShade(rowDist);
    const stepX = rowDist * (rdx1 - rdx0) / RW;
    const stepY = rowDist * (rdy1 - rdy0) / RW;
    let fx = G.posX + rowDist * rdx0, fy = G.posY + rowDist * rdy0;
    const rowF = y * RW, rowC = (RH - y - 1) * RW;
    const csh = sh * 0.75;
    for (let x = 0; x < RW; x++) {
      const cx = fx | 0, cy = fy | 0;
      const tx = (fx - cx) * FS & FM, ty = (fy - cy) * FS & FM;
      const ti = (ty * FS + tx);
      // floor
      let fc = fd[ti], cell = cellAt(cx, cy);
      if (cell === 'E') fc = TEX.exitTile;
      else if (cell === 'T') fc = (fc & 0xff000000) | 0x002030c0; // reddish
      else if (cell >= '1' && cell <= '9') fc = (fc & 0xff000000) | 0x00b03090; // purple
      pix[rowF + x] = shade(fc, sh);
      // ceiling (mirror)
      pix[rowC + x] = shade(cd[ti], csh);
      fx += stepX; fy += stepY;
    }
  }
}

function renderWalls() {
  for (let x = 0; x < RW; x++) {
    const camX = 2 * x / RW - 1;
    const rdx = G.dirX + G.planeX * camX, rdy = G.dirY + G.planeY * camX;
    let mx = G.posX | 0, my = G.posY | 0;
    const ddx = Math.abs(1 / rdx), ddy = Math.abs(1 / rdy);
    let stepX, stepY, sdx, sdy;
    if (rdx < 0) { stepX = -1; sdx = (G.posX - mx) * ddx; } else { stepX = 1; sdx = (mx + 1 - G.posX) * ddx; }
    if (rdy < 0) { stepY = -1; sdy = (G.posY - my) * ddy; } else { stepY = 1; sdy = (my + 1 - G.posY) * ddy; }
    let side = 0, hit = '#', guard = 0;
    while (guard++ < 256) {
      if (sdx < sdy) { sdx += ddx; mx += stepX; side = 0; } else { sdy += ddy; my += stepY; side = 1; }
      const ch = cellAt(mx, my);
      if (isWall(ch)) { hit = ch; break; }
    }
    const perp = side === 0 ? sdx - ddx : sdy - ddy;
    zbuf[x] = perp;
    const lineH = (RH / perp) | 0;
    let d0 = -lineH / 2 + HALF, d1 = lineH / 2 + HALF;
    const ds = d0 < 0 ? 0 : d0 | 0, de = d1 > RH ? RH : d1 | 0;
    // pick texture
    let tex = TEX.wall;
    if (hit >= 'a' && hit <= 'z') tex = G.doors[hit] ? TEX.door : signTex(G.signs[hit] || '?');
    const TS = tex.size, TM = tex.mask, td = tex.data;
    let wallX = side === 0 ? G.posY + perp * rdy : G.posX + perp * rdx;
    wallX -= wallX | 0;
    let texX = (wallX * TS) | 0;
    let flip = (side === 0 && rdx > 0) || (side === 1 && rdy < 0);
    if (hit >= 'a' && hit <= 'z') flip = !flip; // posters/doors: keep text reading forward
    if (flip) texX = TS - texX - 1;
    const step = TS / lineH;
    let texPos = (d0 < 0 ? -d0 : 0) * step;
    let sh = fogShade(perp); if (side === 1) sh *= 0.72;
    const col = x;
    for (let y = ds; y < de; y++) {
      const ty = (texPos | 0) & TM; texPos += step;
      pix[y * RW + col] = shade(td[ty * TS + texX], sh);
    }
  }
}

function renderSprite() {
  // single billboard: the EXIT portal
  const sx = G.exit[0] + 0.5 - G.posX, sy = G.exit[1] + 0.5 - G.posY;
  const inv = 1 / (G.planeX * G.dirY - G.dirX * G.planeY);
  const tX = inv * (G.dirY * sx - G.dirX * sy);
  const tY = inv * (-G.planeY * sx + G.planeX * sy);
  if (tY <= 0.05) return;
  const screenX = ((RW / 2) * (1 + tX / tY)) | 0;
  const size = Math.abs((RH / tY)) | 0;
  const ds = -size / 2 + HALF, de = size / 2 + HALF;
  const y0 = ds < 0 ? 0 : ds | 0, y1 = de > RH ? RH : de | 0;
  const x0 = (-size / 2 + screenX), x1 = (size / 2 + screenX);
  const sxs = x0 < 0 ? 0 : x0 | 0, sxe = x1 > RW ? RW : x1 | 0;
  const tex = TEX.exit, TS = tex.size, td = tex.data;
  const sh = Math.min(1, 1.1 - tY / (G.fog + 4));
  for (let x = sxs; x < sxe; x++) {
    if (tY >= zbuf[x]) continue;
    const texX = (((x - x0) * TS / size) | 0);
    if (texX < 0 || texX >= TS) continue;
    for (let y = y0; y < y1; y++) {
      const texY = (((y - ds) * TS / size) | 0);
      const c = td[texY * TS + texX];
      if ((c >>> 24) < 40) continue; // transparent
      pix[y * RW + x] = sh < 1 ? shade(c, Math.max(0.3, sh)) : c;
    }
  }
}

function render() {
  renderFloorCeil();
  renderWalls();
  renderSprite();
  img.data.set(new Uint8ClampedArray(pix.buffer));
  bctx.putImageData(img, 0, 0);
  // scale buffer to display (crisp, no smoothing)
  dctx.imageSmoothingEnabled = false;
  dctx.drawImage(buf, 0, 0, display.width, display.height);
  drawOverlayFX();
}

function drawOverlayFX() {
  if (G.flash > 0) {
    dctx.fillStyle = G.flashCol;
    dctx.globalAlpha = Math.min(0.6, G.flash);
    dctx.fillRect(0, 0, display.width, display.height);
    dctx.globalAlpha = 1;
  }
  // vignette
  const g = dctx.createRadialGradient(display.width / 2, display.height / 2, display.height * 0.3,
    display.width / 2, display.height / 2, display.height * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.55)');
  dctx.fillStyle = g; dctx.fillRect(0, 0, display.width, display.height);
}

// ---------- movement / logic ----------
function tryMove(nx, ny) {
  const r = 0.22; // axis-separated collision with body radius
  if (!isWall(cellAt((nx + (nx > G.posX ? r : -r)) | 0, G.posY | 0))) G.posX = nx;
  if (!isWall(cellAt(G.posX | 0, (ny + (ny > G.posY ? r : -r)) | 0))) G.posY = ny;
}

function onTile() {
  const cx = G.posX | 0, cy = G.posY | 0, ch = G.map[cy][cx];
  if (ch === 'E' && !G.won) { winLevel(); return; }
  if (G.teleCd > 0) return;
  if (ch === 'T') {
    G.rage++; flash('#c0392b', 0.6); updateRage();
    G.posX = G.start[0] + 0.5; G.posY = G.start[1] + 0.5; G.teleCd = 0.4;
    toast('TRAPPED. Back to start. 😈');
  } else if (ch >= '1' && ch <= '9') {
    const pair = G.teleporters[ch];
    if (pair) {
      const here = (pair[0][0] === cx && pair[0][1] === cy) ? pair[1] : pair[0];
      G.posX = here[0] + 0.5; G.posY = here[1] + 0.5; G.teleCd = 0.5;
      G.rage++; flash('#8e44ad', 0.5); updateRage(); toast('TELEPORTED! lol');
    }
  }
}

function flash(col, amt) { G.flashCol = col; G.flash = amt; }

function update(dt) {
  const turn = 2.4 * dt, move = 2.6 * dt;
  let ang = Math.atan2(G.dirY, G.dirX);
  if (G.keys['ArrowLeft'] || G.keys['a'] || G.keys['A']) ang -= turn;
  if (G.keys['ArrowRight'] || G.keys['d'] || G.keys['D']) ang += turn;
  setDir(ang);
  let mvx = 0, mvy = 0, moving = false;
  if (G.keys['ArrowUp'] || G.keys['w'] || G.keys['W']) { mvx += G.dirX; mvy += G.dirY; moving = true; }
  if (G.keys['ArrowDown'] || G.keys['s'] || G.keys['S']) { mvx -= G.dirX; mvy -= G.dirY; moving = true; }
  if (G.keys['q'] || G.keys['Q']) { mvx += G.dirY; mvy -= G.dirX; moving = true; }
  if (G.keys['e'] || G.keys['E']) { mvx -= G.dirY; mvy += G.dirX; moving = true; }
  if (moving) {
    const len = Math.hypot(mvx, mvy) || 1;
    tryMove(G.posX + mvx / len * move, G.posY + mvy / len * move);
    G.bob += dt * 8;
  }
  if (G.teleCd > 0) G.teleCd -= dt;
  if (G.flash > 0) G.flash -= dt * 1.2;
  onTile();
}

function frame(t) {
  if (!G.running) return;
  const dt = Math.min(0.05, (t - G.lastT) / 1000 || 0); G.lastT = t;
  if (G.state === 'playing') update(dt);
  render();
  requestAnimationFrame(frame);
}

// ---------- win flow ----------
const WIN_LINES = [
  'Huh. You actually made it. Annoying.',
  'Fine. You win this one. Don\'t get used to it.',
  'Ok that was luck. Next one is worse.',
  'The exit was real?! Ugh.',
  'Congrats, you found the ONE door that wasn\'t a lie.',
  'I let you win. Obviously.',
  'Even a clock is right twice a day.',
  'You escaped the spiral. The dev is seething.',
  'Backstabbed me back. Respect. Barely.',
  'YOU BEAT DEAD END. There is no trick left. ...or is there?',
];

function winLevel() {
  G.won = true; G.state = 'won'; flash('#2ecc71', 0.5);
  const unlocked = Math.max(progress(), G.level + 2);
  localStorage.setItem('de_unlocked', Math.min(unlocked, window.LEVELS.length));
  const cleared = G.level + 1;                       // levels beaten so far (1-based)
  if (window.LB) {
    if (cleared >= window.LEVELS.length) window.LB.finish({ deaths: G.rage });
    else window.LB.progress({ cleared: cleared, level: cleared + 1, deaths: G.rage });
  }
  window.UI.showWin(G.level, WIN_LINES[G.level] || 'You win.');
}

function progress() { return +(localStorage.getItem('de_unlocked') || 1); }
function updateRage() {
  localStorage.setItem('de_rage', G.rage);
  window.UI.setRage(G.rage);
  if (window.LB) window.LB.progress({ deaths: G.rage }); // rage events == deaths on the board
}
function toast(msg) { window.UI.toast(msg); }

// ---------- public API ----------
window.GAME = {
  init(canvas) {
    display = canvas; dctx = display.getContext('2d');
    buf = document.createElement('canvas'); buf.width = RW; buf.height = RH;
    bctx = buf.getContext('2d');
    img = bctx.createImageData(RW, RH);
    pix = new Uint32Array(RW * RH); zbuf = new Float32Array(RW);
    buildTextures();
    G.rage = +(localStorage.getItem('de_rage') || 0);
    addEventListener('keydown', e => {
      G.keys[e.key] = true;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) e.preventDefault();
    });
    addEventListener('keyup', e => { G.keys[e.key] = false; });
    if (!G.running) { G.running = true; requestAnimationFrame(frame); }
  },
  start(i) {
    loadLevel(i); G.state = 'playing'; window.UI.setRage(G.rage); window.UI.hud(G.L.name, i + 1);
    if (window.LB) window.LB.progress({ level: i + 1, deaths: G.rage }); // mark furthest level reached
  },
  resume() { G.state = 'playing'; },
  toMenu() { G.state = 'menu'; },
  press(k, down) { G.keys[k] = down; },     // touch buttons
  progress, levelCount: () => window.LEVELS.length,
  rage: () => G.rage,
  deaths: () => G.rage,
  resetProgress() { localStorage.removeItem('de_unlocked'); localStorage.removeItem('de_rage'); G.rage = 0; },
  // debug hooks (used by playtest; harmless in production)
  _tp(x, y, a) { G.posX = x; G.posY = y; setDir(a); },
  _map() { return { map: G.map.map(r => r.join('')), exit: G.exit }; },
};
})();
