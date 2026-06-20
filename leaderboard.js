/* =====================================================================
   DEAD END — global leaderboard + geo
   Backend: Firebase Realtime Database (test-mode, public read/write — it
   sends CORS headers so writes work straight from the browser). Scores
   live at /deadend_scores.json. localStorage mirror so the board ALWAYS
   shows something even if the network/service is down.

   EVERY player who enters a name goes on the board — not just finishers,
   not just people who clear a level. The row is created the instant a
   name is captured, so even "played 0 levels" still counts.

   Each browser keeps a stable id, so a player keeps updating their OWN
   row instead of spawning duplicates.

   Points = levels cleared * 120  +  finish bonus 600  +  speed bonus
            -  deaths * 8   (never below 0)
   Deaths  = every time the maze trolled you back / teleported you.
   ===================================================================== */
window.LB = (function () {
  "use strict";
  const URL = "https://devils-lie-default-rtdb.firebaseio.com/deadend_scores.json";
  const REMOTE_ON = true;
  const TOTAL_LEVELS = 10;
  const LS_SCORES = "deadend.local.scores";
  const LS_GEO = "deadend.geo";
  const LS_NAME = "deadend.name";
  const LS_ID = "deadend.id";

  function lget(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }
  function lset(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  const getName = () => { try { return localStorage.getItem(LS_NAME) || ""; } catch (e) { return ""; } };
  const setName = (n) => { try { localStorage.setItem(LS_NAME, n); } catch (e) {} };
  function myId() {
    let id = null; try { id = localStorage.getItem(LS_ID); } catch (e) {}
    if (!id) {
      const seed = (getName() + navigator.userAgent + (lget("deadend.seq", 0)));
      id = "d" + Math.abs(seed.split("").reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7)).toString(36);
      try { localStorage.setItem(LS_ID, id); } catch (e) {}
    }
    return id;
  }

  function flag(cc) {
    if (!cc || cc.length !== 2) return "🏴‍☠️";
    try { return String.fromCodePoint(...[...cc.toUpperCase()].map(c => 127397 + c.charCodeAt(0))); }
    catch (e) { return "🏴‍☠️"; }
  }

  async function geo() {
    const cached = lget(LS_GEO, null);
    if (cached && cached.cc) return cached;
    try {
      // api.country.is — CORS-enabled, no key. Returns the country code from the caller IP.
      const r = await fetch("https://api.country.is/", { cache: "no-store" });
      const j = await r.json();
      const cc = (j.country || "").toUpperCase();
      let country = cc;
      try { country = new Intl.DisplayNames(["en"], { type: "region" }).of(cc) || cc; } catch (e) {}
      const g = { country, cc };
      if (cc) lset(LS_GEO, g);
      return g;
    } catch (e) { return { country: "", cc: "" }; }
  }

  // ---- points: only ever goes UP for playing more. Deaths are a separate
  //      badge-of-shame stat (and a tiebreaker), never a points penalty. ----
  function points(e) {
    if (!e) return 0;
    const cleared = e.finished ? TOTAL_LEVELS : Math.max(0, (e.cleared | 0));
    let p = cleared * 100 + (e.finished ? 500 : 0);
    if (e.finished && e.time > 0) p += Math.max(0, 300 - Math.floor(e.time)); // speed bonus
    return p;
  }

  // rank: most points first, then finishers, then fewest deaths, then earliest
  function sortScores(arr) {
    return arr.slice().sort((a, b) =>
      (points(b) - points(a)) ||
      ((b.finished ? 1 : 0) - (a.finished ? 1 : 0)) ||
      ((a.deaths | 0) - (b.deaths | 0)) ||
      ((a.ts || 0) - (b.ts || 0)));
  }
  // one row per player id (latest write wins)
  function dedupe(arr) {
    const byId = new Map();
    for (const e of arr) {
      if (!e || typeof e !== "object" || !e.name) continue;
      const key = e.id || (e.name + "|" + e.ts);
      const prev = byId.get(key);
      if (!prev || (e.ts || 0) >= (prev.ts || 0)) byId.set(key, e);
    }
    return [...byId.values()];
  }

  async function fetchRemote() {
    if (!REMOTE_ON) return null;
    try {
      const r = await fetch(URL, { cache: "no-store" });
      if (!r.ok) throw new Error("bad status");
      const j = await r.json();
      return Array.isArray(j) ? j : (j && Array.isArray(j.scores) ? j.scores : []);
    } catch (e) { return null; }
  }
  async function fetchScores() {
    const remote = await fetchRemote();
    const local = lget(LS_SCORES, []);
    const merged = dedupe((remote || []).concat(local));
    return sortScores(merged).map(e => ({ ...e, points: points(e) }));
  }

  // ---- the current player's run ----
  let me = null, tStart = 0, flushTimer = null, lastFlush = 0;
  function saveLocal() {
    if (!me) return;
    const local = dedupe(lget(LS_SCORES, []).concat([me]));
    lset(LS_SCORES, sortScores(local).slice(0, 300));
  }
  async function flush() {
    if (!me) return false;
    lastFlush = Date.now();
    saveLocal();
    if (!REMOTE_ON) return false;
    try {
      const remote = await fetchRemote();
      if (remote === null) return false;            // offline — local mirror already saved
      const merged = dedupe(remote.concat([me]));
      const top = sortScores(merged).slice(0, 300);
      // text/plain → CORS-"simple", no preflight; Firebase stores the array directly.
      const r = await fetch(URL, { method: "PUT", headers: { "Content-Type": "text/plain;charset=UTF-8" }, body: JSON.stringify(top) });
      return r.ok;
    } catch (e) { return false; }
  }
  function scheduleFlush(immediate) {
    saveLocal();
    if (immediate) { if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; } return flush(); }
    if (flushTimer) return;
    const wait = Math.max(0, 4000 - (Date.now() - lastFlush)); // throttle network writes
    flushTimer = setTimeout(() => { flushTimer = null; flush(); }, wait);
  }

  function startRun(info) {
    const name = (info.name || "ANON").slice(0, 16);
    setName(name);
    if (me && me.id === myId()) {            // already live this session — just refresh identity
      me.name = name; me.cc = info.cc || me.cc; me.country = info.country || me.country; me.ts = Date.now();
    } else {
      // resume the player's existing row (don't wipe their score to 0 on a revisit)
      const prior = lget(LS_SCORES, []).find(e => e && e.id === myId());
      tStart = Date.now();
      me = prior
        ? { ...prior, name, cc: info.cc || prior.cc || "", country: info.country || prior.country || "", ts: Date.now() }
        : { id: myId(), name, cc: info.cc || "", country: info.country || "",
            finished: false, level: 1, cleared: 0, deaths: 0, time: 0, ts: Date.now() };
    }
    scheduleFlush(true);                     // appear on / refresh the board immediately
  }
  // called every time the player is trolled or clears a level
  function progress(p) {
    if (!me) return;
    if (p.level != null) me.level = Math.max(me.level | 0, p.level | 0);
    if (p.cleared != null) me.cleared = Math.max(me.cleared | 0, p.cleared | 0);
    if (p.deaths != null) me.deaths = p.deaths | 0;
    me.ts = Date.now();
    scheduleFlush(false);
  }
  function finish(info) {
    if (!me) startRun({ name: getName() });
    me.finished = true;
    me.cleared = TOTAL_LEVELS;
    me.level = TOTAL_LEVELS;
    if (info && info.deaths != null) me.deaths = info.deaths | 0;
    me.time = tStart ? (Date.now() - tStart) / 1000 : 0;
    me.ts = Date.now();
    return scheduleFlush(true);
  }
  const current = () => (me ? { ...me, points: points(me) } : null);

  return { geo, flag, points, fetchScores, sortScores, getName, setName, startRun, progress, finish, current, TOTAL_LEVELS };
})();
