const $ = (s) => document.querySelector(s),
  sleep = (t) => new Promise((r) => setTimeout(r, t));
const AV = {
    horse: "images/horse.png",
    sheep: "images/sheep.png",
    cow: "images/cow.png",
    dog: "images/labrador-retriever.png",
    pig: "images/pig.png",
  },
  COL = ["#e8a46a", "#6ab0e8", "#7bd389", "#d98bd9", "#e86a6a", "#f2d45c"];
const esc = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
let DB = { users: {}, cur: null },
  me = null,
  G = null,
  guestSession = false;
try {
  const d = JSON.parse(localStorage.getItem("yut"));
  if (d && d.users) DB = d;
} catch (e) {}
function save() {
  try {
    localStorage.setItem("yut", JSON.stringify(DB));
  } catch (e) {}
  if (Backend.on && me && me.uid && !me.guest) Backend.saveProfile(me.uid, me);
}
function toast(t) {
  const e = $("#toast");
  e.textContent = t;
  e.style.display = "block";
  setTimeout(() => (e.style.display = "none"), 2800);
}
me = (DB.cur && DB.users[DB.cur]) || null;
function show(v) {
  document
    .querySelectorAll(".v")
    .forEach((e) => e.classList.toggle("on", e.id == v));
  if (v == "profile") {
    if (!me) return show("auth");
    if (me.guest) return show("auth");
    renderProfile();
  }
  $("#navp").textContent = me?.guest ? "Guest" : me?.name || "Sign in";
  scrollTo(0, 0);
}
function face(f, color, big) {
  const inner =
    f && f.type == "img"
      ? `<img src="${f.v}" alt="">`
      : f && f.type == "char"
        ? `<img class="animal-icon" src="${AV[f.v]}" alt="${f.v}">`
        : "";
  return `<span class="tok ${big ? "l" : ""}" style="background:${color || "#444"}">${inner}</span>`;
}
function avatarColor(user) {
  return user.avColor || user.pc?.color || "#555";
}
async function google() {
  guestSession = false;
  if (!Backend.on)
    return toast("Add your Firebase config in js/firebase-config.js");
  try {
    await Backend.google();
  } catch (e) {
    toast(e.message);
  }
}
function newUser(n) {
  return {
    name: n,
    avColor: COL[0],
    av: { type: "char", v: "horse" },
    pc: { color: COL[0], type: "char", v: "horse" },
    stats: { played: 0, wins: 0 },
  };
}
function ensureStats() {
  if (!me.stats) me.stats = me.rec || { played: 0, wins: 0 };
  if (!me.stats.played) me.stats.played = 0;
  if (!me.stats.wins) me.stats.wins = 0;
}
async function login() {
  const n = $("#nick").value.trim();
  if (!/^[\w\-가-힣]{2,16}$/.test(n))
    return toast("Use 2–16 letters, numbers, - or _");
  if (Backend.on) {
    if (!Backend.user) return toast("Continue with Google first");
    try {
      me = await Backend.claim(Backend.user.uid, n, newUser(n));
    } catch (e) {
      return toast(e.message);
    }
    return done();
  }
  const k = n.toLowerCase();
  if (!DB.users[k]) DB.users[k] = newUser(n);
  DB.cur = k;
  me = DB.users[k];
  save();
  done();
}
function done() {
  const w = want;
  want = null;
  show("home");
  toast(
    me.guest
      ? "Playing as guest. Results won't be saved to stats."
      : "Welcome, " + me.name + "!",
  );
  if (w) start(w);
}
async function playAsGuest() {
  guestSession = true;
  if (Backend.on) {
    try {
      const credential = await Backend.ensureGuestAuth();
      me = Object.assign(newUser("Guest"), {
        guest: true,
        uid: credential.user.uid,
      });
    } catch (e) {
      guestSession = false;
      return toast(e.message);
    }
  } else {
    me = Object.assign(newUser("Guest"), { guest: true, uid: "guest-local" });
  }
  done();
}
async function logout() {
  guestSession = false;
  if (Backend.on) await Backend.auth.signOut().catch(() => {});
  DB.cur = null;
  me = null;
  try {
    localStorage.removeItem("yut");
  } catch (e) {}
  show("home");
}
let want = null;
function play(n) {
  if (!me) {
    want = n;
    return show("auth");
  }
  start(n);
}
let PARTY = null,
  unsub = null,
  activePartyCode = null;
function party() {
  if (!me) return show("auth");
  if (!Backend.on) return toast("Party mode needs Firebase configured");
  $("#mbox").className = "card narrow";
  $("#mbox").innerHTML =
    `<h2>Party mode</h2><button onclick="mkParty()">Create party</button><input id="pc" maxlength="5" placeholder="Party code" style="text-transform:uppercase"><div class="party-entry-actions"><button class="g" onclick="joinParty()">Join</button><button class="g" onclick="closeM()">Close</button></div>`;
  $("#modal").classList.add("on");
}
async function mkParty() {
  const c = Math.random().toString(36).slice(2, 7).toUpperCase();
  try {
    await Backend.createParty(c, me);
    watchParty(c);
  } catch (e) {
    toast(e.message);
  }
}
async function joinParty() {
  const c = $("#pc").value.trim().toUpperCase();
  try {
    await Backend.joinParty(c, me);
  } catch (e) {
    return toast(e.message);
  }
  watchParty(c);
}
function watchParty(c) {
  if (unsub) unsub();
  activePartyCode = c;
  unsub = Backend.watch(c, (d) => {
    PARTY = d;
    if (d.status === "playing" && d.game) {
      G = hydrateGame(d.game);
      closeM();
      show("game");
      render();
      if (G.over) end(G.pl.find((p) => p.pcs.every((q) => q.done)));
      return;
    }
    const host = d.host == me.uid;
    $("#mbox").className = "card party-lobby";
    $("#mbox").innerHTML =
      `<div class="party-lobby-head"><div><p class="eyebrow">Party room</p><h2>Waiting room</h2></div><button class="g" onclick="closeM()">Close</button></div><div class="party-share"><div><small>Share this code to invite players</small><strong class="party-code">${esc(c)}</strong></div><button class="g" onclick="copyPartyCode()">Copy code</button></div><div class="party-roster-title"><h3>Players</h3><span>${d.players.length} / 4</span></div><div class="party-roster">${d.players
        .map(
          (p) =>
            `<div class="party-player">${face(p.av, p.avColor || p.pc.color, 1)}<div class="party-player-info"><strong>${esc(p.name)}</strong><small>${p.uid === d.host ? "Host" : "Player"}</small></div></div>`,
        )
        .join("")}</div><div class="party-footer">${host ? `<button ${d.players.length < 2 ? "disabled" : ""} onclick="startOnline()">Start game</button>` : '<p>Waiting for the host to start…</p>'}</div>`;
    $("#modal").classList.add("on");
  }, (e) => toast("Party sync failed: " + e.message));
}
async function copyPartyCode() {
  if (!activePartyCode) return;
  try {
    if (!navigator.clipboard?.writeText)
      throw new Error("Clipboard access is unavailable");
    await navigator.clipboard.writeText(activePartyCode);
    toast("Party code copied");
  } catch (e) {
    try {
      const input = document.createElement("textarea");
      input.value = activePartyCode;
      input.setAttribute("readonly", "");
      input.style.position = "fixed";
      input.style.opacity = "0";
      document.body.append(input);
      let copied;
      try {
        input.select();
        copied = document.execCommand("copy");
      } finally {
        input.remove();
      }
      if (!copied) throw e;
      toast("Party code copied");
    } catch {
      toast("Couldn't copy the code. Please copy it manually.");
    }
  }
}
async function startOnline() {
  if (!PARTY || !activePartyCode || PARTY.host !== me.uid) return;
  const game = makeGame(PARTY.players.length, PARTY.players);
  game.online = true;
  game.gameId = activePartyCode + "-" + Date.now().toString(36);
  try {
    await Backend.startPartyGame(activePartyCode, game);
    closeM();
  } catch (e) {
    toast(e.message);
  }
}
function leaveParty() {
  if (unsub) unsub();
  unsub = null;
  activePartyCode = null;
  PARTY = null;
  G = null;
  closeM();
  show("home");
}
function leaveCurrentGame() {
  if (G?.online) leaveParty();
  else show("home");
}
function closeM() {
  $("#modal").classList.remove("on");
}
// profile
function renderProfile() {
  ensureStats();
  $("#pname").textContent = me.name;
  const ch = (cur, fn, none, noneColor) =>
    Object.keys(AV)
      .map(
        (k) =>
          `<div class="pick ${cur.type == "char" && cur.v == k ? "s" : ""}" onclick="${fn}({type:'char',v:'${k}'})">${face({ type: "char", v: k }, "#555")}</div>`,
      )
      .join("") +
    (none
      ? `<div class="pick ${cur.type == "none" ? "s" : ""}" onclick="${fn}({type:'none'})">${face(null, noneColor || me.pc.color)}</div>`
      : "") +
    `<label class="pick" style="cursor:pointer">Upload<input type="file" accept="image/*" hidden onchange="up(this,'${fn}')"></label>`;
  const avColor = avatarColor(me);
  $("#avopts").innerHTML = ch(me.av, "setAv", true, avColor);
  $("#avcol").value = avColor;
  $("#avprev").innerHTML = face(me.av, avColor, 1);
  $("#pcopts").innerHTML = ch(me.pc, "setPcF", 1);
  $("#pcol").value = me.pc.color;
  $("#pprev").innerHTML = face(me.pc, me.pc.color, 1);
  const r = me.stats;
  $("#stats").innerHTML =
    `<td>${r.played}</td><td>${r.wins}</td><td>${r.played - r.wins}</td>`;
}
function setAv(a) {
  me.av = a;
  save();
  renderProfile();
}
function setAvColor(color) {
  me.avColor = color;
  save();
  $("#avprev").innerHTML = face(me.av, color, 1);
}
function setPcF(a) {
  me.pc = Object.assign(me.pc, a);
  if (a.type == "none") me.pc.v = null;
  save();
  renderProfile();
}
function setPc(o) {
  Object.assign(me.pc, o);
  save();
  $("#pprev").innerHTML = face(me.pc, me.pc.color, 1);
}
function up(el, fn) {
  const f = el.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement("canvas");
      c.width = c.height = 96;
      const x = c.getContext("2d"),
        s = Math.min(im.width, im.height);
      x.drawImage(
        im,
        (im.width - s) / 2,
        (im.height - s) / 2,
        s,
        s,
        0,
        0,
        96,
        96,
      );
      window[fn]({ type: "img", v: c.toDataURL("image/jpeg", 0.8) });
    };
    im.src = r.result;
  };
  r.readAsDataURL(f);
}
// board
const M = [...Array(19)].map((_, i) => i + 1).concat("F"),
  A = [20, 21, 22, 23, 24, 15, 16, 17, 18, 19, "F"],
  B = [25, 26, 22, 27, 28, "F"],
  BIG_NODES = [0, 5, 10, 15, 22];
function xy(n) {
  if (n < 20) {
    const s = n >> 2 >= 5 ? 0 : Math.floor(n / 5),
      t = n % 5,
      d = 88;
    return [
      [480, 480 - d * t],
      [480 - d * t, 40],
      [40, 40 + d * t],
      [40 + d * t, 480],
    ][s];
  }
  const l = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f],
    C = [260, 260];
  if (n == 22) return C;
  if (n <= 24)
    return n < 22
      ? l([480, 40], C, (n - 19) / 3)
      : l(C, [40, 480], (n - 22) / 3);
  return n <= 26
    ? l([40, 40], C, (n - 24) / 3)
    : l(C, [480, 480], (n - 26) / 3);
}
function nodeList() {
  return [...Array(29).keys()];
}
function makeGame(n, roster) {
  const mc = me.pc.color,
    oc = COL.filter((c) => c != mc),
    ch = ["cow", "dog", "pig", "sheep"];
  const mk = (name, ai, color, f, a, uid, avColor) => ({
    name,
    ai,
    color,
    avColor: avColor || color,
    f,
    av: a,
    uid: uid || null,
    pcs: [0, 1, 2, 3].map(() => ({
      node: null,
      route: M,
      idx: -1,
      done: false,
    })),
  });
  const pl = [
    mk(me.name, false, mc, me.pc, me.av, me.uid, avatarColor(me)),
  ];
  for (let i = 1; i < (n == 1 ? 2 : n); i++) {
    const c = n == 1 ? "sheep" : ch[i - 1],
      r = roster && roster[i],
      f = r ? r.pc : { type: "char", v: c };
    pl.push(
      mk(
        r ? r.name : n == 1 ? "AI" : "Guest " + (i + 1),
        n == 1,
        r ? r.pc.color : oc[i - 1],
        f,
        r ? r.av : f,
        r && r.uid,
        r && (r.avColor || r.pc.color),
      ),
    );
  }
  return {
    n,
    pl,
    turn: 0,
    roll: null,
    lastRoll: null,
    lastThrow: [1, 1, 1, 1],
    busy: false,
    over: false,
    moveMode: false,
    again: false,
    online: false,
    version: 0,
  };
}
function start(n, roster) {
  G = makeGame(n, roster);
  show("game");
  $("#res").textContent = "";
  $("#hint").textContent = "";
  sticks([1, 1, 1, 1]);
  render();
}
function cloneGame(game) {
  return hydrateGame(game);
}
function routeMatches(route, expected) {
  return (
    Array.isArray(route) &&
    route.length === expected.length &&
    route.every((node, i) => node === expected[i])
  );
}
function hydrateGame(game) {
  const copy = JSON.parse(JSON.stringify(game));
  copy.busy = false;
  copy.pl.forEach((p) =>
    p.pcs.forEach((q) => {
      if (routeMatches(q.route, A)) q.route = A;
      else if (routeMatches(q.route, B)) q.route = B;
      else q.route = M;
    }),
  );
  return copy;
}
const cur = () => G.pl[G.turn],
  NAMES = { 1: "Do", 2: "Ge", 3: "Geol", 4: "Yut", 5: "Mo" };
const myTurn = () => !G.online || cur().uid === me?.uid;
function sticks(f) {
  $("#sticks").innerHTML = f
    .map((x) => `<div class="stick ${x ? "f" : "r"}"></div>`)
    .join("");
}
async function doRoll() {
  if (G.busy || G.roll != null || G.over || !myTurn()) return;
  const baseline = G.online ? cloneGame(G) : null;
  G.busy = true;
  G.again = false;
  $("#hint").textContent = "";
  render();
  const f = [0, 1, 2, 3].map(() => (Math.random() < 0.6 ? 1 : 0));
  $("#res").textContent = "";
  document.querySelectorAll(".stick").forEach((e, i) => {
    e.style.animationDelay = i * 60 + "ms";
    e.classList.add("toss");
  });
  await sleep(1000);
  sticks(f);
  const c = f.reduce((a, b) => a + b, 0),
    v = c == 0 ? 5 : c;
  if (baseline) {
    baseline.roll = v;
    baseline.lastRoll = v;
    baseline.lastThrow = f;
    baseline.busy = false;
    baseline.again = false;
    $("#res").textContent =
      NAMES[v] + " · " + v + (v >= 4 ? " · again" : "");
    await commitOnlineGame(baseline, baseline.version);
    return;
  }
  G.roll = v;
  G.lastRoll = v;
  G.lastThrow = f;
  G.busy = false;
  $("#res").textContent =
    NAMES[v] + " · " + v + (v >= 4 ? " · again" : "");
  render();
  if (cur().ai) {
    await sleep(800);
    move(aiPick());
  }
}
async function commitOnlineGame(game, expectedVersion) {
  const code = activePartyCode;
  if (!code) return;
  try {
    await Backend.savePartyGame(code, expectedVersion, game);
    if (activePartyCode !== code) return;
    game.version = expectedVersion + 1;
    if (!G || G.version <= expectedVersion) G = hydrateGame(game);
    render();
    if (G.over) end(G.pl.find((p) => p.pcs.every((q) => q.done)));
  } catch (e) {
    if (activePartyCode !== code) return;
    if (G && G.version === expectedVersion) G.busy = false;
    render();
    toast(e.message);
  }
}
function sim(q, s) {
  const c = Object.assign({}, q);
  adv(c, s);
  return c;
}
function adv(q, s) {
  if (q.node === 5 && routeMatches(q.route, M)) {
    q.route = A;
    q.idx = -1;
  } else if (q.node === 10 && routeMatches(q.route, M)) {
    q.route = B;
    q.idx = -1;
  }
  q.idx += s;
  if (q.idx >= q.route.length - 1) {
    q.done = true;
    q.node = null;
  } else q.node = q.route[q.idx];
}
function aiPick() {
  let best = -1,
    bs = -1e9;
  cur().pcs.forEach((q, i) => {
    if (q.done) return;
    const d = sim(q, G.roll);
    let s = Math.random() * 3 + (d.done ? 60 : d.idx);
    if (
      d.node !== null &&
      G.pl.some((p, pi) => pi != G.turn && p.pcs.some((o) => o.node === d.node))
    )
      s += 100;
    if (q.node !== null) s += 2;
    if (s > bs) {
      bs = s;
      best = i;
    }
  });
  return best;
}
function pick(i) {
  if (G.roll == null || G.busy || cur().ai || G.over || !myTurn()) return;
  if (cur().pcs[i]?.node !== null && !G.moveMode) return;
  move(i);
}
function chooseMove() {
  if (G.roll == null || G.busy || cur().ai || G.over || !myTurn()) return;
  G.moveMode = true;
  $("#hint").textContent = "Choose a piece.";
  render();
}
function applyMove(game, i) {
  const p = game.pl[game.turn],
    pc = p.pcs[i];
  if (!pc || pc.done || game.roll == null) return null;
  const grp =
    pc.node === null
      ? [pc]
      : p.pcs.filter((q) => !q.done && q.node === pc.node);
  grp.forEach((q) => adv(q, game.roll));
  let cap = false;
  const d = pc.node;
  if (d !== null)
    game.pl.forEach((o, k) => {
      if (k != game.turn)
        o.pcs.forEach((q) => {
          if (q.node === d) {
            q.node = null;
            q.route = M;
            q.idx = -1;
            cap = true;
          }
        });
    });
  const extra = game.roll >= 4 || cap;
  game.roll = null;
  game.moveMode = false;
  game.again = extra;
  if (p.pcs.every((q) => q.done)) {
    game.over = true;
    return { winner: p, cap };
  }
  if (!extra) game.turn = (game.turn + 1) % game.pl.length;
  return { winner: null, cap };
}
function move(i) {
  if (G.online) {
    if (!myTurn()) return;
    const version = G.version,
      next = cloneGame(G),
      result = applyMove(next, i);
    if (!result) return;
    if (result.cap) $("#hint").textContent = "Captured! Throw again.";
    commitOnlineGame(next, version);
    return;
  }
  const result = applyMove(G, i);
  if (!result) return;
  if (result.winner) {
    render();
    return end(result.winner);
  }
  if (result.cap) $("#hint").textContent = "Captured! Throw again.";
  render();
  if (cur().ai) setTimeout(doRoll, 900);
}
function end(w) {
  let t = "";
  $("#mbox").className = "card narrow";
  if (me?.guest) {
    t = "Guest results aren't saved to stats.";
  } else if (G.online) {
    const marker = "yut-result-" + G.gameId + "-" + me.uid;
    let recorded = false;
    try {
      recorded = localStorage.getItem(marker) === "1";
    } catch (e) {}
    if (!recorded && G.pl.some((p) => p.uid === me.uid)) {
      ensureStats();
      me.stats.played++;
      if (w.uid === me.uid) me.stats.wins++;
      save();
      try {
        localStorage.setItem(marker, "1");
      } catch (e) {}
    }
    t = "Result saved to your stats.";
  } else if (G.n >= 2) {
    ensureStats();
    me.stats.played++;
    if (w === G.pl[0]) me.stats.wins++;
    save();
    t = "Result saved to your stats.";
  } else {
    t = "Practice game: not counted.";
  }
  $("#mbox").innerHTML = G.online
    ? `<h2>${esc(w.name)} wins!</h2><p style="color:var(--mut)">${t}</p><button class="g" onclick="leaveParty()">Leave game</button>`
    : `<h2>${esc(w.name)} wins!</h2><p style="color:var(--mut)">${t}</p><div class="row"><button onclick="closeM();start(${G.n})">Play again</button><button class="g" onclick="closeM();show('home')">Home</button></div>`;
  $("#modal").classList.add("on");
}
function render() {
  const c = cur(),
    can = G.roll != null && !c.ai && !G.over && myTurn();
  if (G.lastThrow) sticks(G.lastThrow);
  $("#res").textContent = G.lastRoll
    ? NAMES[G.lastRoll] + " · " + G.lastRoll + (G.lastRoll >= 4 ? " · again" : "")
    : "";
  $("#rollb").disabled = G.busy || G.roll != null || c.ai || G.over || !myTurn();
  $("#rollb").textContent = G.again ? "Throw again" : "Throw sticks";
  if (can && !G.moveMode) $("#hint").textContent = "";
  else if (G.online && !G.over && !myTurn())
    $("#hint").textContent = "Waiting for " + c.name + " to take their turn.";
  const homePieces = [];
  let boardPieces = false;
  c.pcs.forEach((q, i) => {
    if (q.done) return;
    if (q.node === null) homePieces.push(i);
    else boardPieces = true;
  });
  $("#move-options").innerHTML = can
    ? [
        homePieces.length
          ? `<button class="move-home" onclick="pick(${homePieces[0]})">Place a piece</button>`
          : "",
        boardPieces
          ? `<button class="g" onclick="chooseMove()">${G.moveMode ? "Choose a piece" : "Move a piece"}</button>`
          : "",
      ].join("")
    : "";
  $("#side").innerHTML = G.pl
    .map(
      (p, k) =>
        `<div class="pl ${k == G.turn ? "t" : ""}">${face(p.av, p.avColor, 1)}<div><b>${esc(p.name)}</b>${p.ai ? " (AI)" : ""}<small>${p.pcs.filter((q) => q.done).length}/4 home</small><div class="tray">${p.pcs.map((q) => (q.node === null && !q.done ? `<span>${face(p.f, p.color)}</span>` : "")).join("")}</div></div></div>`,
    )
    .join("");
  let s =
    '<defs><clipPath id="cp" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5"/></clipPath></defs>';
  s +=
    '<g stroke="#795b39" stroke-width="4" fill="none"><rect x="40" y="40" width="440" height="440" rx="4"/><path d="M480 40L40 480M40 40L480 480"/></g>';
  nodeList().forEach((n) => {
    const [x, y] = xy(n),
      big = BIG_NODES.includes(n);
    s += `<circle cx="${x}" cy="${y}" r="${big ? 23 : 14}" fill="${big ? "#d2ae72" : "#f1e4c8"}" stroke="#795b39" stroke-width="3"/>`;
    if (big)
      s += `<circle cx="${x}" cy="${y}" r="16" fill="none" stroke="#9b7447" stroke-width="1.5"/>`;
  });
  const [sx, sy] = xy(0);
  s += `<text x="${sx}" y="${sy + 5}" text-anchor="middle" font-size="11" font-weight="700" fill="#49351f">S</text>`;
  const at = {};
  G.pl.forEach((p, k) =>
    p.pcs.forEach((q, i) => {
      if (q.node === null) return;
      const o = (at[q.node] = (at[q.node] || 0) + 1 - 1),
        m = at[q.node];
      at[q.node] = m + 1;
      const [x, y] = xy(q.node),
        sel = can && G.moveMode && k == G.turn,
        centered = m === 0 && BIG_NODES.includes(q.node),
        dx = centered ? 0 : m * 7 - 4,
        dy = centered ? 0 : -m * 7;
      const inner =
        p.f.type == "img"
          ? `<image href="${p.f.v}" x="${x + dx - 14}" y="${y + dy - 14}" width="28" height="28" clip-path="url(#cp)"/>`
          : p.f.type == "char"
            ? `<image href="${AV[p.f.v]}" x="${x + dx - 12}" y="${y + dy - 12}" width="24" height="24"/>`
            : "";
      s += `<g class="pc ${sel ? "sel" : ""}" style="--float-delay:${(k * 0.12 + i * 0.09).toFixed(2)}s" ${sel ? `onclick="pick(${i})"` : ""}><circle cx="${x + dx}" cy="${y + dy}" r="18" fill="${p.color}" stroke="#fff" stroke-width="2.5"/>${inner}${sel ? `<circle class="ring" cx="${x + dx}" cy="${y + dy}" r="22" fill="none" stroke="#28645b" stroke-width="3"/>` : ""}</g>`;
    }),
  );
  $("#board").innerHTML = s;
}
addEventListener("keydown", (e) => {
  if (e.key == " " && $("#game").classList.contains("on")) {
    e.preventDefault();
    doRoll();
  }
});
Backend.onUser = async (u) => {
  Backend.user = u;
  if (!u) return;
  if (guestSession) return;
  if (u.isAnonymous) {
    me = Object.assign(newUser("Guest"), { guest: true, uid: u.uid });
    show("home");
    return;
  }
  const p = await Backend.getProfile(u.uid);
  if (guestSession) return;
  if (p) {
    me = p;
    done();
  } else {
    show("auth");
    toast("Choose a unique nickname");
  }
};
Backend.init();
show("home");
