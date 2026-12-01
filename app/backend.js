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
    )
      return;

    try {
      if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
      this.auth = firebase.auth();
      this.db = firebase.firestore();
      this.on = true;
      this.auth.onAuthStateChanged((u) => {
        if (this.onUser) this.onUser(u);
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
    const code = e?.code || "";
    const messages = {
      "auth/unauthorized-domain": "This Vercel domain is not authorized in Firebase Authentication.",
      "auth/popup-blocked": "The sign-in popup was blocked. Allow popups and try again.",
      "auth/popup-closed-by-user": "Google sign-in was cancelled.",
      "auth/operation-not-supported-in-this-environment": "Google sign-in is not supported in this browser environment.",
      "auth/network-request-failed": "Network error. Check your connection and try again.",
      "permission-denied": "Firebase denied access. Check the Firestore rules.",
    };
    return messages[code] || e?.message || "Firebase sign-in failed.";
  },
  async google() {
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });

    // Popups work reliably on Vercel. Redirect remains as a mobile fallback.
    try {
      const result = await this.auth.signInWithPopup(provider);
      this.user = result.user;
      if (this.onUser) await this.onUser(result.user);
    } catch (e) {
      if (["auth/popup-blocked", "auth/popup-closed-by-user", "auth/operation-not-supported-in-this-environment"].includes(e?.code)) {
        await this.auth.signInWithRedirect(provider);
        return;
      }
      throw e;
    }
  },
  async getProfile(uid) {
    const s = await this.db.doc("users/" + uid).get();
    return s.exists ? s.data() : null;
  },
  saveProfile(uid, p) {
    return this.db
      .doc("users/" + uid)
      .set(p, { merge: true })
      .catch((e) => console.error("Save profile failed:", e));
  },
  // Unique nickname: one Google account = one profile, and nicknames/{lowercase} can only be claimed once.
  claim(uid, name, p) {
    const nk = this.db.doc("nicknames/" + name.toLowerCase()),
      uk = this.db.doc("users/" + uid);
    return this.db.runTransaction(async (t) => {
      const [nickname, user] = await Promise.all([t.get(nk), t.get(uk)]);
      if (nickname.exists) throw new Error("Nickname is taken");
      if (user.exists) throw new Error("This account already has a nickname");
      p.uid = uid;
      t.set(nk, { uid });
      t.set(uk, p);
      return p;
    });
  },
  pub(u) {
    return {
      uid: u.uid,
      name: u.name,
      av: u.av,
      avColor: u.avColor || u.pc.color,
      pc: u.pc,
    };
  },
  createParty(code, u) {
    return this.db
      .doc("parties/" + code)
      .set({ host: u.uid, players: [this.pub(u)], playerIds: [u.uid], status: "lobby" });
  },
  joinParty(code, u) {
    const r = this.db.doc("parties/" + code);
    return this.db.runTransaction(async (t) => {
      const s = await t.get(r);
      if (!s.exists) throw new Error("Party not found");
      const d = s.data();
      if (d.players.some((p) => p.uid == u.uid)) return;
      if (d.status !== "lobby") throw new Error("This game has already started");
      if (d.players.length >= 4) throw new Error("Party is full");
      t.update(r, { players: [...d.players, this.pub(u)], playerIds: [...d.playerIds, u.uid] });
    });
  },
  startPartyGame(code, game) {
    const r = this.db.doc("parties/" + code);
    return this.db.runTransaction(async (t) => {
      const s = await t.get(r);
      if (!s.exists) throw new Error("Party not found");
      const d = s.data();
      if (d.host !== this.auth.currentUser.uid) throw new Error("Only the host can start the game");
      if (d.status !== "lobby") throw new Error("This game has already started");
      t.update(r, { status: "playing", game });
    });
  },
  savePartyGame(code, expectedVersion, game) {
    const r = this.db.doc("parties/" + code);
    return this.db.runTransaction(async (t) => {
      const s = await t.get(r);
      if (!s.exists) throw new Error("Party not found");
      const d = s.data(), current = d.game,
        uid = this.auth.currentUser.uid;
      if (d.status !== "playing" || !current || current.version !== expectedVersion)
        throw new Error("The game changed. Please try again.");
      if (current.pl[current.turn]?.uid !== uid)
        throw new Error("It is not your turn");
      t.update(r, { game: { ...game, version: expectedVersion + 1 } });
    });
  },
  watch(code, cb, onError) {
    return this.db
      .doc("parties/" + code)
      .onSnapshot((s) => s.exists && cb(s.data()), (e) => {
        console.error("Party sync failed:", e);
        if (onError) onError(e);
      });
  },
};
