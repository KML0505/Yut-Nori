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
      "permission-denied": "Firestore denied the profile request. Check that Firestore is enabled and its rules allow this signed-in user to read their profile.",
    };
    return messages[e?.code] || e?.message || "Firebase sign-in failed.";
  },
  async google() {
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });

    // If Chrome blocks the popup (or popups are unsupported), use Firebase's full-page redirect flow.
    try {
      await this.auth.signInWithPopup(provider);
    } catch (e) {
      if (
        [
          "auth/popup-blocked",
          "auth/operation-not-supported-in-this-environment",
        ].includes(e?.code)
      ) {
        await this.auth.signInWithRedirect(provider);
        return;
      }
      throw e;
    }
  },
  async ensureGuestAuth() {
    if (!this.on) throw new Error("Firebase is not configured.");
    const current = this.auth.currentUser;
    if (current?.isAnonymous) return current;
    if (current) await this.auth.signOut();
    const credential = await this.auth.signInAnonymously();
    return credential.user;
  },
  async getProfile(uid) {
    const s = await this.db.doc("users/" + uid).get();
    return s.exists ? s.data() : null;
  },
  saveProfile(uid, p) {
    return this.db
      .doc("users/" + uid)
      .set(p, { merge: true })
      .catch((e) => console.error("Profile save failed:", e));
  },
  // Unique nickname: one Google account = one profile, and nicknames/{lowercase} can only be claimed once.
  claim(uid, name, p) {
    const nk = this.db.doc("nicknames/" + name.toLowerCase()),
      uk = this.db.doc("users/" + uid);
    return this.db.runTransaction(async (t) => {
      if ((await t.get(nk)).exists) throw new Error("Nickname is taken");
      if ((await t.get(uk)).exists)
        throw new Error("This account already has a nickname");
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
      .set({
        host: u.uid,
        players: [this.pub(u)],
        playerIds: [u.uid],
        status: "lobby",
      });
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
      t.update(r, {
        players: [...d.players, this.pub(u)],
        playerIds: [...d.playerIds, u.uid],
      });
    });
  },
  startPartyGame(code, game) {
    const r = this.db.doc("parties/" + code);
    return this.db.runTransaction(async (t) => {
      const s = await t.get(r);
      if (!s.exists) throw new Error("Party not found");
      const d = s.data();
      if (d.host !== this.auth.currentUser.uid)
        throw new Error("Only the host can start the game");
      if (d.status !== "lobby") throw new Error("This game has already started");
      t.update(r, { status: "playing", game });
    });
  },
  savePartyGame(code, expectedVersion, game) {
    const r = this.db.doc("parties/" + code);
    return this.db.runTransaction(async (t) => {
      const s = await t.get(r);
      if (!s.exists) throw new Error("Party not found");
      const d = s.data(),
        current = d.game,
        uid = this.auth.currentUser.uid;
      if (
        d.status !== "playing" ||
        !current ||
        current.version !== expectedVersion
      )
        throw new Error("The game changed. Please try again.");
      if (current.pl[current.turn]?.uid !== uid)
        throw new Error("It is not your turn");
      t.update(r, { game: { ...game, version: expectedVersion + 1 } });
    });
  },
  watch(code, cb, onError) {
    return this.db
      .doc("parties/" + code)
      .onSnapshot(
        (s) => s.exists && cb(s.data()),
        (e) => {
          console.error("Party sync failed:", e);
          if (onError) onError(e);
        },
      );
  },
};
