// Firebase layer. If the config is not filled in, Backend.on stays false and the app falls back to local storage.
const Backend = {
  on: false,
  user: null,
  onUser: null,
  init() {
    if (
      !window.firebase ||
      typeof FIREBASE_CONFIG === "undefined" ||
      !FIREBASE_CONFIG.apiKey ||
      FIREBASE_CONFIG.apiKey.startsWith("YOUR")
    ) return;

    try {
      if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
      this.auth = firebase.auth();
      this.db = firebase.firestore();
      this.on = true;
      this.auth.onAuthStateChanged((user) => {
        this.user = user;
        if (this.onUser) {
          Promise.resolve(this.onUser(user)).catch((e) => {
            console.error("Firebase auth state handling failed:", e);
            if (typeof toast === "function") toast(this.authError(e));
          });
        }
      });
      this.auth.getRedirectResult().catch((e) => {
        console.error("Google sign-in redirect failed:", e);
        if (typeof toast === "function") toast(this.authError(e));
      });
    } catch (e) {
      console.error("Firebase initialization failed:", e);
      if (typeof toast === "function") toast(this.authError(e));
    }
  },
  authError(e) {
    const messages = {
      "auth/unauthorized-domain": "This site domain is not authorized in Firebase Authentication. Add your Vercel domain under Firebase Authentication settings.",
      "auth/popup-blocked": "The sign-in popup was blocked. Trying the full-page Google sign-in instead.",
      "auth/popup-closed-by-user": "Google sign-in was cancelled before it finished.",
      "auth/operation-not-supported-in-this-environment": "This browser cannot open the Google sign-in popup. Trying redirect sign-in instead.",
      "auth/network-request-failed": "A network error interrupted sign-in. Check your connection and try again.",
      "auth/operation-not-allowed": "Enable Anonymous sign-in in Firebase Authentication to play as a guest online.",
      "permission-denied": "Firestore denied the request. Check that Firestore is enabled and its rules allow this action.",
    };
    return messages[e?.code] || e?.message || "Firebase sign-in failed.";
  },
  async google() {
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    try {
      await this.auth.signInWithPopup(provider);
    } catch (e) {
      if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment"].includes(e?.code)) {
        await this.auth.signInWithRedirect(provider);
        return;
      }
      throw e;
    }
  },
  async ensureGuestAuth() {
    if (!this.on) throw new Error("Firebase is not configured.");
    const current = this.auth.currentUser;
    if (current?.isAnonymous) return { user: current };
    if (current) await this.auth.signOut();
    return this.auth.signInAnonymously();
  },
  async getProfile(uid) {
    const s = await this.db.doc("users/" + uid).get();
    return s.exists ? s.data() : null;
  },
  saveProfile(uid, p) {
    return this.db.doc("users/" + uid).set(p, { merge: true })
      .catch((e) => console.error("Profile save failed:", e));
  },
  claim(uid, name, p) {
    const nk = this.db.doc("nicknames/" + name.toLowerCase()),
      uk = this.db.doc("users/" + uid);
    return this.db.runTransaction(async (t) => {
      if ((await t.get(nk)).exists) throw new Error("Nickname is taken");
      if ((await t.get(uk)).exists) throw new Error("This account already has a nickname");
      p.uid = uid;
      t.set(nk, { uid });
      t.set(uk, p);
      return p;
    });
  },
  pub(u) {
    return {
      uid: u.uid,
      name: u.guest ? "Guest" : u.name,
      guest: Boolean(u.guest),
      av: u.av,
      avColor: u.avColor || u.pc?.color || "#e8a46a",
      pc: u.pc,
      ready: false,
    };
  },
  createParty(code, u) {
    return this.db.doc("parties/" + code).set({
      host: u.uid,
      players: [this.pub(u)],
      playerIds: [u.uid],
      status: "lobby",
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    });
  },
  joinParty(code, u) {
    const r = this.db.doc("parties/" + code);
    return this.db.runTransaction(async (t) => {
      const s = await t.get(r);
      if (!s.exists) throw new Error("Party not found");
      const d = s.data();
      if (d.players.some((p) => p.uid === u.uid)) return;
      if (d.status !== "lobby") throw new Error("This game has already started");
      if (d.players.length >= 4) throw new Error("Party is full");
      t.update(r, { players: [...d.players, this.pub(u)], playerIds: [...d.playerIds, u.uid] });
    });
  },
  setPartyReady(code, uid, ready) {
    const r = this.db.doc("parties/" + code);
    return this.db.runTransaction(async (t) => {
      const s = await t.get(r);
      if (!s.exists) throw new Error("Party not found");
      const d = s.data();
      if (d.status !== "lobby") throw new Error("This party has already started");
      if (d.host === uid) throw new Error("The party leader does not need to ready up");
      if (!d.playerIds.includes(uid)) throw new Error("You are not in this party");
      const players = d.players.map((p) => p.uid === uid ? { ...p, ready: Boolean(ready) } : p);
      t.update(r, { players });
    });
  },
  sendPartyMessage(code, u, text) {
    const message = String(text).trim().slice(0, 300);
    if (!message) return Promise.resolve();
    return this.db.collection(`parties/${code}/messages`).add({
      uid: u.uid,
      name: u.guest ? "Guest" : u.name,
      text: message,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    });
  },
  watchPartyMessages(code, cb, onError) {
    return this.db.collection(`parties/${code}/messages`)
      .orderBy("createdAt", "asc").limitToLast(50)
      .onSnapshot((snapshot) => cb(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))), onError);
  },
  startPartyGame(code, game) {
    const r = this.db.doc("parties/" + code);
    return this.db.runTransaction(async (t) => {
      const s = await t.get(r);
      if (!s.exists) throw new Error("Party not found");
      const d = s.data();
      if (d.host !== this.auth.currentUser?.uid) throw new Error("Only the party leader can start the game");
      if (d.status !== "lobby") throw new Error("This game has already started");
      if (d.players.length < 2) throw new Error("At least two players are needed to start");
      if (!d.players.filter((p) => p.uid !== d.host).every((p) => p.ready === true))
        throw new Error("All guests must be ready before the leader can start");
      t.update(r, { status: "playing", game });
    });
  },
  savePartyGame(code, expectedVersion, game) {
    const r = this.db.doc("parties/" + code);
    return this.db.runTransaction(async (t) => {
      const s = await t.get(r);
      if (!s.exists) throw new Error("Party not found");
      const d = s.data(), current = d.game, uid = this.auth.currentUser?.uid;
      if (d.status !== "playing" || !current || current.version !== expectedVersion)
        throw new Error("The game changed. Please try again.");
      if (current.pl[current.turn]?.uid !== uid) throw new Error("It is not your turn");
      t.update(r, { game: { ...game, version: expectedVersion + 1 } });
    });
  },
  watch(code, cb, onError) {
    return this.db.doc("parties/" + code).onSnapshot(
      (s) => s.exists && cb(s.data()),
      (e) => { console.error("Party sync failed:", e); if (onError) onError(e); },
    );
  },
};
