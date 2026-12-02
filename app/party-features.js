// Guest defaults and party waiting-lounge presentation.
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

function safeColor(value) {
  return /^#[\da-f]{6}$/i.test(value || "") ? value : COL[0];
}

function renderPartyLobby(code, data) {
  const isLeader = data.host === me.uid;
  const guests = data.players.filter((p) => p.uid !== data.host);
  const allGuestsReady = guests.length > 0 && guests.every((p) => p.ready === true);
  const current = data.players.find((p) => p.uid === me.uid);
  const mbox = $("#mbox");
  mbox.className = "card party-lobby";
  mbox.innerHTML = `
    <div class="party-lobby-head">
      <div><p class="eyebrow">Party room</p><h2>Waiting lounge</h2></div>
      <button class="g" onclick="closeM()">Close</button>
    </div>
    <div class="party-share">
      <div><small>Share this code to invite players</small><strong class="party-code">${esc(code)}</strong></div>
      <button class="g" onclick="copyPartyCode()">Copy code</button>
    </div>
    <div class="party-roster-title"><h3>Party players</h3><span>${data.players.length} / 4</span></div>
    <div class="party-roster">${data.players.map((p) => {
      const leader = p.uid === data.host;
      const ready = p.ready === true;
      const color = safeColor(p.avColor || p.pc?.color);
      const avatar = p.av?.type ? p.av : { type: "none", v: null };
      return `<article class="party-profile-card">
        <div class="party-profile-top">
          ${face(avatar, color, 1)}
          <div class="party-profile-name">
            <strong>${esc(p.name || (p.guest ? "Guest" : "Player"))}</strong>
            <small>${leader ? "Party leader" : "Party guest"}</small>
          </div>
          <span class="party-ready-badge ${leader || ready ? "is-ready" : ""}">${leader ? "Leader" : ready ? "Ready" : "Not ready"}</span>
        </div>
      </article>`;
    }).join("")}</div>
    <div class="party-lobby-actions">
      ${!isLeader ? `<button class="g" onclick="togglePartyReady()">${current?.ready ? "I'm not ready" : "I'm ready"}</button>` : ""}
      ${isLeader ? `<button onclick="startOnline()" ${allGuestsReady ? "" : "disabled"}>Start game</button>` : ""}
    </div>
    <p class="party-ready-note">${isLeader ? (allGuestsReady ? "All guests are ready. You can start the game." : "Waiting for every guest to ready up. The leader does not need to ready up.") : "Mark yourself ready when you are ready to play."}</p>`;
  $("#modal").classList.add("on");
}

watchParty = function (code) {
  if (unsub) unsub();
  activePartyCode = code;
  partyEndedGame = null;
  unsub = Backend.watch(code, (data) => {
    PARTY = data;
    if (data.status === "playing" && data.game) {
      G = hydrateGame(data.game);
      closeM();
      show("game");
      render();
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
  if (PARTY.host === me.uid) return toast("The party leader does not need to ready up.");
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
  const guests = PARTY.players.filter((p) => p.uid !== PARTY.host);
  if (!guests.length || !guests.every((p) => p.ready === true))
    return toast("All guests must be ready before the leader can start.");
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
  partyEndedGame = null;
  originalLeaveParty();
};

const originalLeaveCurrentGame = leaveCurrentGame;
leaveCurrentGame = function () {
  if (G?.online) return leaveParty();
  originalLeaveCurrentGame();
};
