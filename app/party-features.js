// Guest identity, party readiness, and party-only chat UI.
let partyChatUnsub = null;
let partyChatOpen = true;
let partyEndedGame = null;

function guestProfile(uid) {
  return Object.assign(newUser("Guest"), {
    guest: true,
    uid,
    av: { type: "none", v: null },
    avColor: COL[0],
    pc: { color: COL[0], type: "none", v: null },
  });
}

playAsGuest = async function () {
  guestSession = true;
  try {
    const auth = Backend.on ? await Backend.ensureGuestAuth() : null;
    me = guestProfile(auth?.user?.uid || "guest-local");
    done();
  } catch (e) {
    guestSession = false;
    toast(Backend.authError ? Backend.authError(e) : e.message);
  }
};

party = function () {
  if (!me) return show("auth");
  if (!Backend.on) return toast("Party mode needs Firebase configured");
  $("#mbox").className = "card narrow";
  $("#mbox").innerHTML =
    '<h2>Party mode</h2><p style="color:var(--mut)">Create a room or join with a party code.</p><button onclick="mkParty()">Create party</button><input id="pc" maxlength="5" placeholder="Party code" style="text-transform:uppercase"><div class="party-entry-actions"><button class="g" onclick="joinParty()">Join</button><button class="g" onclick="closeM()">Close</button></div>';
  $("#modal").classList.add("on");
};

function stopPartyChat() {
  if (partyChatUnsub) partyChatUnsub();
  partyChatUnsub = null;
  const dock = document.querySelector("#party-chat-dock");
  if (dock) dock.remove();
}

function ensurePartyChat() {
  if (document.querySelector("#party-chat-dock")) return;
  const dock = document.createElement("aside");
  dock.id = "party-chat-dock";
  dock.className = "party-chat-dock";
  dock.setAttribute("aria-label", "Party chat");
  dock.innerHTML = `
    <header class="party-chat-head">
      <div><span class="party-chat-live"></span><strong>Party chat</strong><small id="party-chat-caption">Only players in this party</small></div>
      <button class="g party-chat-collapse" type="button" aria-label="Collapse chat" onclick="togglePartyChat()">−</button>
    </header>
    <div class="party-chat-content">
      <div class="party-chat-messages" id="party-chat-messages" aria-live="polite"></div>
      <form class="party-chat-form" onsubmit="sendPartyChat(event)">
        <label class="sr-only" for="party-chat-input">Message</label>
        <input id="party-chat-input" maxlength="300" autocomplete="off" placeholder="Write a message…">
        <button type="submit" aria-label="Send message">Send</button>
      </form>
    </div>`;
  document.body.append(dock);
  if (!partyChatOpen) dock.classList.add("is-collapsed");
}

function togglePartyChat() {
  partyChatOpen = !partyChatOpen;
  const dock = document.querySelector("#party-chat-dock");
  if (!dock) return;
  dock.classList.toggle("is-collapsed", !partyChatOpen);
  dock.querySelector(".party-chat-collapse").textContent = partyChatOpen ? "−" : "+";
}

function renderPartyMessages(messages) {
  const list = document.querySelector("#party-chat-messages");
  if (!list) return;
  list.innerHTML = messages.map((m) => {
    const time = m.createdAt?.toDate ? m.createdAt.toDate().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
    return `<article class="party-chat-message"><div><strong>${esc(m.name || "Player")}</strong><time>${esc(time)}</time></div><p>${esc(m.text || "")}</p></article>`;
  }).join("") || '<p class="party-chat-empty">Say hello to your party.</p>';
  list.scrollTop = list.scrollHeight;
}

function watchPartyChat(code) {
  stopPartyChat();
  ensurePartyChat();
  partyChatUnsub = Backend.watchPartyMessages(code, renderPartyMessages, (e) => toast("Chat unavailable: " + e.message));
}

async function sendPartyChat(event) {
  event.preventDefault();
  const input = $("#party-chat-input");
  const text = input.value.trim();
  if (!text || !activePartyCode || !me) return;
  input.value = "";
  try {
    await Backend.sendPartyMessage(activePartyCode, me, text);
  } catch (e) {
    toast("Couldn't send message: " + e.message);
  }
}

function renderPartyLobby(code, data) {
  const isLeader = data.host === me.uid;
  const allReady = data.players.length >= 2 && data.players.every((p) => p.ready === true);
  const current = data.players.find((p) => p.uid === me.uid);
  const color = current?.avColor || current?.pc?.color || COL[0];
  $("#mbox").className = "card party-lobby";
  $("#mbox").innerHTML = `
    <div class="party-lobby-head"><div><p class="eyebrow">Party room</p><h2>Waiting room</h2></div><button class="g" onclick="closeM()">Close</button></div>
    <div class="party-share"><div><small>Share this code to invite players</small><strong class="party-code">${esc(code)}</strong></div><button class="g" onclick="copyPartyCode()">Copy code</button></div>
    <div class="party-roster-title"><h3>Players</h3><span>${data.players.length} / 4</span></div>
    <div class="party-roster">${data.players.map((p) => {
      const ready = p.ready === true;
      const role = p.uid === data.host ? "Leader" : "Player";
      return `<div class="party-player"><span class="party-player-color" style="--player-color:${esc(p.avColor || p.pc?.color || color)}"></span><div class="party-player-info"><strong>${esc(p.name || "Guest")}</strong><small>${role} · ${ready ? "Ready" : "Not ready"}</small></div><span class="party-ready-badge ${ready ? "is-ready" : ""}">${ready ? "Ready" : "Waiting"}</span></div>`;
    }).join("")}</div>
    <div class="party-lobby-actions"><button class="g" onclick="togglePartyReady()">${current?.ready ? "I'm not ready" : "I'm ready"}</button>${isLeader ? `<button onclick="startOnline()" ${allReady ? "" : "disabled"}>Start game</button>` : ""}</div>
    <p class="party-ready-note">${allReady ? "Everyone is ready. The leader can start the game." : "All players must mark themselves ready before the leader can start."}</p>`;
  $("#modal").classList.add("on");
}

watchParty = function (code) {
  if (unsub) unsub();
  activePartyCode = code;
  partyEndedGame = null;
  watchPartyChat(code);
  unsub = Backend.watch(code, (data) => {
    PARTY = data;
    if (data.status === "playing" && data.game) {
      G = hydrateGame(data.game);
      closeM();
      show("game");
      render();
      ensurePartyChat();
      if (G.over && partyEndedGame !== G.gameId) {
        partyEndedGame = G.gameId;
        end(G.pl.find((p) => p.pcs.every((q) => q.done)));
      }
      return;
    }
    renderPartyLobby(code, data);
  }, (e) => toast("Party sync failed: " + e.message));
};

async function togglePartyReady() {
  if (!PARTY || !me || !activePartyCode) return;
  const player = PARTY.players.find((p) => p.uid === me.uid);
  if (!player) return toast("You are not in this party.");
  try {
    await Backend.setPartyReady(activePartyCode, me.uid, player.ready !== true);
  } catch (e) {
    toast(e.message);
  }
}

startOnline = async function () {
  if (!PARTY || !activePartyCode || PARTY.host !== me.uid) return;
  if (PARTY.players.length < 2 || !PARTY.players.every((p) => p.ready === true))
    return toast("Everyone must be ready before the leader can start.");
  const game = makeGame(PARTY.players.length, PARTY.players);
  game.online = true;
  game.gameId = activePartyCode + "-" + Date.now().toString(36);
  try {
    await Backend.startPartyGame(activePartyCode, game);
    closeM();
  } catch (e) {
    toast(e.message);
  }
};

const originalLeaveParty = leaveParty;
leaveParty = function () {
  stopPartyChat();
  partyEndedGame = null;
  originalLeaveParty();
};

const originalLeaveCurrentGame = leaveCurrentGame;
leaveCurrentGame = function () {
  if (G?.online) return leaveParty();
  originalLeaveCurrentGame();
};

const originalRender = render;
render = function () {
  originalRender();
  const dock = document.querySelector("#party-chat-dock");
  if (dock) dock.hidden = !G?.online || !activePartyCode;
};
