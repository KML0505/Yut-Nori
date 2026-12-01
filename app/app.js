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
  String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
let DB = { users: {}, cur: null },
  me = null,
  G = null,
  guestSession = false;
try {
  const d = JSON.parse(localStorage.getItem("yut"));
  if (d && d.users) DB = d;
} catch (e) {}
function save() {
  try { localStorage.setItem("yut", JSON.stringify(DB)); } catch (e) {}
  if (Backend.on && me && me.uid) Backend.saveProfile(me.uid, me);
}
function toast(t) {
  const e = $("#toast");
  if (!e) return;
  e.textContent = t;
  e.style.display = "block";
  setTimeout(() => (e.style.display = "none"), 2800);
}
me = (DB.cur && DB.users[DB.cur]) || null;
function show(v) {
  document.querySelectorAll(".v").forEach((e) => e.classList.toggle("on", e.id == v));
  if (v == "profile") {
    if (!me || me.guest) return show("auth");
    renderProfile();
  }
  $("#navp").textContent = me && !me.guest ? me.name : "Sign in";
  scrollTo(0, 0);
}
function face(f, color, big) {
  const inner = f && f.type == "img" ? `<img src="${f.v}" alt="">` : f && f.type == "char" ? `<img class="animal-icon" src="${AV[f.v]}" alt="${f.v}">` : "";
  return `<span class="tok ${big ? "l" : ""}" style="background:${color || "#444"}">${inner}</span>`;
}
function avatarColor(user) { return user.avColor || user.pc?.color || "#555"; }
async function google() {
  guestSession = false;
  if (!Backend.on) return toast("Firebase is not configured or unavailable.");
  try {
    await Backend.google();
  } catch (e) {
    toast(Backend.authError ? Backend.authError(e) : e.message);
  }
}
function newUser(n) {
  return { name: n, avColor: COL[0], av: { type: "char", v: "horse" }, pc: { color: COL[0], type: "char", v: "horse" }, stats: { played: 0, wins: 0 } };
}
function ensureStats() {
  if (!me.stats) me.stats = me.rec || { played: 0, wins: 0 };
  if (!me.stats.played) me.stats.played = 0;
  if (!me.stats.wins) me.stats.wins = 0;
}
async function login() {
  const n = $("#nick").value.trim();
  if (!/^[\w\-가-힣]{2,16}$/.test(n)) return toast("Use 2–16 letters, numbers, - or _");
  if (Backend.on) {
    if (!Backend.user) return toast("Continue with Google first");
    try {
      me = await Backend.claim(Backend.user.uid, n, newUser(n));
    } catch (e) {
      return toast(Backend.authError ? Backend.authError(e) : e.message);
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
  toast(me.guest ? "Playing as guest. Results won't be saved to stats." : "Welcome, " + me.name + "!");
  if (w) start(w);
}
async function playAsGuest() {
  guestSession = true;
  if (Backend.on && (Backend.user || Backend.auth?.currentUser)) {
    try { await Backend.auth.signOut(); } catch (e) {
      guestSession = false;
      return toast(e.message);
    }
  }
  me = Object.assign(newUser("Guest"), { guest: true });
  done();
}
async function logout() {
  guestSession = false;
  if (Backend.on) {
    try { await Backend.auth.signOut(); } catch (e) { toast(Backend.authError(e)); }
  }
  DB.cur = null;
  me = null;
  try { localStorage.setItem("yut", JSON.stringify(DB)); } catch (e) {}
  show("home");
}
let want = null;
function play(n) {
  if (!me) { want = n; return show("auth"); }
  start(n);
}
let PARTY = null, unsub = null, activePartyCode = null;
function party() {
  if (me && me.guest) return toast("Sign in to play Party Mode");
  if (!me) return show("auth");
  if (!Backend.on) return toast("Party mode needs Firebase configured");
  $("#mbox").className = "card narrow";
  $("#mbox").innerHTML = `<h2>Party mode</h2><button onclick="mkParty()">Create party</button><input id="pc" maxlength="5" placeholder="Party code" style="text-transform:uppercase"><div class="party-entry-actions"><button class="g" onclick="joinParty()">Join</button><button class="g" onclick="closeM()">Close</button></div>`;
  $("#modal").classList.add("on");
}
async function mkParty() { const c = Math.random().toString(36).slice(2, 7).toUpperCase(); try { await Backend.createParty(c, me); watchParty(c); } catch (e) { toast(Backend.authError(e)); } }
async function joinParty() { const c = $("#pc").value.trim().toUpperCase(); try { await Backend.joinParty(c, me); } catch (e) { return toast(Backend.authError(e)); } watchParty(c); }
function watchParty(c) {
  if (unsub) unsub();
  activePartyCode = c;
  unsub = Backend.watch(c, (d) => {
    PARTY = d;
    if (d.status === "playing" && d.game) {
      G = hydrateGame(d.game); closeM(); show("game"); render();
      if (G.over) end(G.pl.find((p) => p.pcs.every((q) => q.done)));
      return;
    }
    const host = d.host == me.uid;
    $("#mbox").className = "card party-lobby";
    $("#mbox").innerHTML = `<div class="party-lobby-head"><div><p class="eyebrow">Party room</p><h2>Waiting room</h2></div><button class="g" onclick="closeM()">Close</button></div><div class="party-share"><div><small>Share this code to invite players</small><strong class="party-code">${esc(c)}</strong></div><button class="g" onclick="copyPartyCode()">Copy code</button></div><div class="party-roster-title"><h3>Players</h3><span>${d.players.length} / 4</span></div><div class="party-roster">${d.players.map((p) => `<div class="party-player">${face(p.av, p.avColor || p.pc.color, 1)}<div class="party-player-info"><strong>${esc(p.name)}</strong><small>${p.uid === d.host ? "Host" : "Player"}</small></div></div>`).join("")}</div><div class="party-footer">${host ? `<button ${d.players.length < 2 ? "disabled" : ""} onclick="startOnline()">Start game</button>` : '<p>Waiting for the host to start…</p>'}</div>`;
    $("#modal").classList.add("on");
  }, (e) => toast("Party sync failed: " + e.message));
}
async function copyPartyCode() {
  if (!activePartyCode) return;
  try { await navigator.clipboard.writeText(activePartyCode); toast("Party code copied"); }
  catch (e) { toast("Couldn't copy the code. Please copy it manually."); }
}
async function startOnline() {
  if (!PARTY || !activePartyCode || PARTY.host !== me.uid) return;
  const game = makeGame(PARTY.players.length, PARTY.players);
  game.online = true; game.gameId = activePartyCode + "-" + Date.now().toString(36);
  try { await Backend.startPartyGame(activePartyCode, game); closeM(); } catch (e) { toast(Backend.authError(e)); }
}
function leaveParty() { if (unsub) unsub(); unsub = null; activePartyCode = null; PARTY = null; G = null; closeM(); show("home"); }
function leaveCurrentGame() { if (G?.online) leaveParty(); else show("home"); }
function closeM() { $("#modal").classList.remove("on"); }
function renderProfile() { ensureStats(); $("#pname").textContent = me.name; }
function setAv(a) { me.av = a; save(); }
function setAvColor(color) { me.avColor = color; save(); }
function setPcF(a) { me.pc = Object.assign(me.pc, a); if (a.type == "none") me.pc.v = null; save(); }
function setPc(o) { Object.assign(me.pc, o); save(); }
const M = [...Array(19)].map((_, i) => i + 1).concat("F"), A = [20,21,22,23,24,15,16,17,18,19,"F"], B = [25,26,22,27,28,"F"], BIG_NODES = [0,5,10,15,22];
function xy(n) {
  if (n < 20) { const s = n >> 2 >= 5 ? 0 : Math.floor(n / 5), t = n % 5, d = 88; return [[480,480-d*t],[480-d*t,40],[40,40+d*t],[40+d*t,480]][s]; }
  const l = (a,b,f) => [a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f], C=[260,260];
  if (n == 22) return C;
  if (n <= 24) return n < 22 ? l([480,40],C,(n-19)/3) : l(C,[40,480],(n-22)/3);
  return n <= 26 ? l([40,40],C,(n-24)/3) : l(C,[480,480],(n-26)/3);
}
function nodeList() { return [...Array(29).keys()]; }
function makeGame(n, roster) {
  const mc=me.pc.color, oc=COL.filter(c=>c!=mc), ch=["cow","dog","pig","sheep"];
  const mk=(name,ai,color,f,a,uid,avColor)=>({name,ai,color,avColor:avColor||color,f,av:a,uid:uid||null,pcs:[0,1,2,3].map(()=>({node:null,route:M,idx:-1,done:false}))});
  const pl=[mk(me.name,false,mc,me.pc,me.av,me.uid,avatarColor(me))];
  for(let i=1;i<(n==1?2:n);i++){const c=n==1?"sheep":ch[i-1],r=roster&&roster[i],f=r?r.pc:{type:"char",v:c};pl.push(mk(r?r.name:n==1?"AI":"Guest "+(i+1),n==1,r?r.pc.color:oc[i-1],f,r?r.av:f,r&&r.uid,r&&(r.avColor||r.pc.color)));}
  return {n,pl,turn:0,roll:null,lastRoll:null,lastThrow:[1,1,1,1],busy:false,over:false,moveMode:false,again:false,online:false,version:0};
}
function start(n, roster) { G=makeGame(n,roster); show("game"); $("#res").textContent=""; $("#hint").textContent=""; sticks([1,1,1,1]); render(); }
function cloneGame(game) { return hydrateGame(game); }
function routeMatches(route,expected) { return Array.isArray(route)&&route.length===expected.length&&route.every((node,i)=>node===expected[i]); }
function hydrateGame(game) { const copy=JSON.parse(JSON.stringify(game));copy.busy=false;copy.pl.forEach(p=>p.pcs.forEach(q=>{if(routeMatches(q.route,A))q.route=A;else if(routeMatches(q.route,B))q.route=B;else q.route=M;}));return copy; }
const cur=()=>G.pl[G.turn], NAMES={1:"Do",2:"Ge",3:"Geol",4:"Yut",5:"Mo"};
const myTurn=()=>!G.online||cur().uid===me?.uid;
function sticks(f) { $("#sticks").innerHTML=f.map(x=>`<div class="stick ${x?"f":"r"}"></div>`).join(""); }
async function doRoll() { if(G.busy||G.roll!=null||G.over||!myTurn())return;const baseline=G.online?cloneGame(G):null;G.busy=true;G.again=false;$("#hint").textContent="";render();const f=[0,1,2,3].map(()=>Math.random()<0.6?1:0);$("#res").textContent="";document.querySelectorAll(".stick").forEach((e,i)=>{e.style.animationDelay=i*60+"ms";e.classList.add("toss")});await sleep(1000);sticks(f);const c=f.reduce((a,b)=>a+b,0),v=c==0?5:c;if(baseline){baseline.roll=v;baseline.lastRoll=v;baseline.lastThrow=f;baseline.busy=false;baseline.again=false;$("#res").textContent=NAMES[v]+" · "+v+(v>=4?" · again":"");await commitOnlineGame(baseline,baseline.version);return;}G.roll=v;G.lastRoll=v;G.lastThrow=f;G.busy=false;$("#res").textContent=NAMES[v]+" · "+v+(v>=4?" · again":"");render();if(cur().ai){await sleep(800);move(aiPick());}}
async function commitOnlineGame(game,expectedVersion) { const code=activePartyCode;if(!code)return;try{await Backend.savePartyGame(code,expectedVersion,game);if(activePartyCode!==code)return;game.version=expectedVersion+1;if(!G||G.version<=expectedVersion)G=hydrateGame(game);render();if(G.over)end(G.pl.find(p=>p.pcs.every(q=>q.done)));}catch(e){if(activePartyCode!==code)return;if(G&&G.version===expectedVersion)G.busy=false;render();toast(Backend.authError(e));}}
function sim(q,s){const c=Object.assign({},q);adv(c,s);return c;} 
function adv(q,s){if(q.node===5&&routeMatches(q.route,M)){q.route=A;q.idx=-1;}else if(q.node===10&&routeMatches(q.route,M)){q.route=B;q.idx=-1;}q.idx+=s;if(q.idx>=q.route.length-1){q.done=true;q.node=null;}else q.node=q.route[q.idx];}
function aiPick(){let best=-1,bs=-1e9;cur().pcs.forEach((q,i)=>{if(q.done)return;const d=sim(q,G.roll);let s=Math.random()*3+(d.done?60:d.idx);if(d.node!==null&&G.pl.some((p,pi)=>pi!=G.turn&&p.pcs.some(o=>o.node===d.node)))s+=100;if(q.node!==null)s+=2;if(s>bs){bs=s;best=i;}});return best;}
function pick(i){if(G.roll==null||G.busy||cur().ai||G.over||!myTurn())return;if(cur().pcs[i]?.node!==null&&!G.moveMode)return;move(i);}
function chooseMove(){if(G.roll==null||G.busy||cur().ai||G.over||!myTurn())return;G.moveMode=true;$("#hint").textContent="Choose a piece.";render();}
function applyMove(game,i){const p=game.pl[game.turn],pc=p.pcs[i];if(!pc||pc.done||game.roll==null)return null;const grp=pc.node===null?[pc]:p.pcs.filter(q=>!q.done&&q.node===pc.node);grp.forEach(q=>adv(q,game.roll));let cap=false;const d=pc.node;if(d!==null)game.pl.forEach((o,k)=>{if(k!=game.turn)o.pcs.forEach(q=>{if(q.node===d){q.node=null;q.route=M;q.idx=-1;cap=true;}})});const extra=game.roll>=4||cap;game.roll=null;game.moveMode=false;game.again=extra;if(p.pcs.every(q=>q.done)){game.over=true;return{winner:p,cap};}if(!extra)game.turn=(game.turn+1)%game.pl.length;return{winner:null,cap};}
function move(i){if(G.online){if(!myTurn())return;const version=G.version,next=cloneGame(G),result=applyMove(next,i);if(!result)return;if(result.cap)$("#hint").textContent="Captured! Throw again.";commitOnlineGame(next,version);return;}const result=applyMove(G,i);if(!result)return;if(result.winner){render();return end(result.winner);}if(result.cap)$("#hint").textContent="Captured! Throw again.";render();if(cur().ai)setTimeout(doRoll,900);}
function end(w){let t="";$("#mbox").className="card narrow";if(G.online){const marker="yut-result-"+G.gameId+"-"+me.uid;let recorded=false;try{recorded=localStorage.getItem(marker)==="1";}catch(e){}if(!recorded&&G.pl.some(p=>p.uid===me.uid)){ensureStats();me.stats.played++;if(w.uid===me.uid)me.stats.wins++;save();try{localStorage.setItem(marker,"1");}catch(e){}}t="Result saved to your stats.";}else if(G.n>=2&&!me.guest){ensureStats();me.stats.played++;if(w===G.pl[0])me.stats.wins++;save();t="Result saved to your stats.";}else if(me.guest)t="Guest results aren't saved to stats.";else t="Practice game: not counted.";$("#mbox").innerHTML=G.online?`<h2>${esc(w.name)} wins!</h2><p style="color:var(--mut)">${t}</p><button class="g" onclick="leaveParty()">Leave game</button>`:`<h2>${esc(w.name)} wins!</h2><p style="color:var(--mut)">${t}</p><div class="row"><button onclick="closeM();start(${G.n})">Play again</button><button class="g" onclick="closeM();show('home')">Home</button></div>`;$("#modal").classList.add("on");}
function render(){const c=cur(),can=G.roll!=null&&!c.ai&&!G.over&&myTurn();if(G.lastThrow)sticks(G.lastThrow);$("#res").textContent=G.lastRoll?NAMES[G.lastRoll]+" · "+G.lastRoll+(G.lastRoll>=4?" · again":""):"";$("#rollb").disabled=G.busy||G.roll!=null||c.ai||G.over||!myTurn();$("#rollb").textContent=G.again?"Throw again":"Throw sticks";if(can&&!G.moveMode)$("#hint").textContent="";else if(G.online&&!G.over&&!myTurn())$("#hint").textContent="Waiting for "+c.name+" to take their turn.";const homePieces=[];let boardPieces=false;c.pcs.forEach((q,i)=>{if(q.done)return;if(q.node===null)homePieces.push(i);else boardPieces=true;});$("#move-options").innerHTML=can?[homePieces.length?`<button class="move-home" onclick="pick(${homePieces[0]})">Place a piece</button>`:"",boardPieces?`<button class="g" onclick="chooseMove()">${G.moveMode?"Choose a piece":"Move a piece"}</button>`:""].join(""):"";$("#side").innerHTML=G.pl.map((p,k)=>`<div class="pl ${k==G.turn?"t":""}">${face(p.av,p.avColor,1)}<div><b>${esc(p.name)}</b>${p.ai?" (AI)":""}<small>${p.pcs.filter(q=>q.done).length}/4 home</small></div></div>`).join("");}
addEventListener("keydown",(e)=>{if(e.key==" "&&$("#game").classList.contains("on")){e.preventDefault();doRoll();}});
Backend.onUser = async (u) => {
  Backend.user = u;
  if (!u) {
    if (!guestSession) { me = null; $("#navp").textContent = "Sign in"; }
    return;
  }
  if (guestSession) { try { await Backend.auth.signOut(); } catch (e) { toast(Backend.authError(e)); } return; }
  try {
    const p = await Backend.getProfile(u.uid);
    if (guestSession) return;
    if (p) { me = p; if (!me.uid) me.uid = u.uid; done(); }
    else { show("auth"); toast("Choose a unique nickname"); }
  } catch (e) {
    console.error("Profile lookup failed:", e);
    show("auth");
    toast(Backend.authError(e));
  }
};
Backend.init();
show("home");
