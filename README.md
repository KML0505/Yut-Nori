<<<<<<< HEAD
# Yut-Nori
Traditional Korean Board Game
=======
# Yut Nori
Run: `npm start` (or any static server), open http://localhost:3000.
## Firebase setup
1. Create a Firebase project, add a Web app, paste its config into `app/firebase-config.js`.
2. Authentication > Sign-in method > enable Google. Add your domain (and localhost) to Authorized domains.
3. Create a Firestore database and publish `firestore.rules`.
Without a config the app runs in local-only mode (nickname login in localStorage).
## Notes
- Records live on the user doc and are written by the client; use a Cloud Function for tamper-proof leaderboards.
- Party lobbies and game state sync live through Firestore. Each signed-in player can roll and move only on their own turn.
- Publish the included Firestore rules when deploying. Game actions are client-written, so this is suitable for casual play, not cheat-proof competitive play.
>>>>>>> d37cd31 (submit)
