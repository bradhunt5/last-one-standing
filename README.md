# Last Elf Standing 🎄

A Christmas elimination quiz for big groups (built for about 100 players). Everyone answers
A, B, C or D on their phone. Right answers go through, wrong answers (or no answer) are out.
The last one standing wins.

- **host.html** goes on the big screen. You load the questions, open a room, and run the game.
- **index.html** is what players open on their phones (by scanning the QR code on the big screen).

The site is plain HTML and JavaScript, so it hosts free on **GitHub Pages**. GitHub Pages can't
pass messages between 100 phones on its own, so the game uses **Firebase** (Google's free tier)
for the live part. Setup takes about 10 minutes, no card needed.

## Game rules

- Players join in the lobby. Once the game starts, nobody new can join.
- Each question has a countdown (10 to 60 seconds, you choose). Players get one tap, no changing their mind.
- The host presses **Reveal**: the right answer lights up, with how many people picked each option.
- Everyone still in who got it wrong or didn't answer is out. Players who are out can still watch along on their phone.
- If two or more are still in and *none* of them get a question right, they all survive that round.
- When only one player is left, they're the winner, but they keep playing to see how far they can go.
  Their run ends at their first wrong answer or after the last question. Either way they're the winner,
  and the final screen shows how far they got ("Made it to question 8 of 11", or a perfect run).
- If you run out of questions with several still in, they share the win.
  You can also press **End game** at any point (everyone still in shares the win).

Host keyboard shortcut: **Space** (or Enter / →) presses the big button, so you can run it with a presentation clicker.

## Your questions

One question per row, in this order (see `questions.csv`):

```
question,A,B,C,D,answer,label
Which of these is the odd one out?,Square,Triangle,Circle,Pentagon,C,90%
```

- `answer` is the letter of the correct option.
- `label` is optional. It shows as a badge above the question, e.g. `90%` … `1%` if you want to order
  your questions from easiest to hardest.
- Put quotes round anything containing a comma.
- Easiest is to keep them in Excel or Google Sheets and either copy and paste the cells into the host
  screen, or save as **CSV UTF-8** and use *Load CSV file*.

The correct answers stay in the host's browser and are only sent out at the moment you press Reveal,
so nobody can find them by poking at the page.

## Rehearse (demo mode)

Add `?demo` to the host address (for example `.../host.html?demo`) to rehearse without using Firebase.
Demo mode works between tabs of one browser on one computer, and the join link it shows keeps
`&demo` on the end. (It is also what you get if `config.js` has no Firebase settings.)

1. Open `host.html?demo`, click **Use sample questions**, then **Create game room**.
2. Click **+ 25 test reindeer** a few times to get to 100 players (they answer by themselves, right about 80% of the time).
3. Optionally open the join link in another tab to play along as a person.
4. Press **Start game** and step through it.

## Set up Firebase (needed for phones)

1. Go to <https://console.firebase.google.com>, **Create a project** (any name; you can turn Google Analytics off).
2. **Build → Firestore Database → Create database.** Choose *production mode* and a location
   (`europe-west2` is London).
3. In Firestore, open the **Rules** tab, replace everything with the contents of `firestore.rules`, and press **Publish**.
4. **Build → Authentication → Get started → Sign-in method → Anonymous → Enable → Save.**
   (Players don't log in; this just gives each phone an anonymous ID so people can only answer for themselves.)
5. **Project settings** (cog icon) → **Your apps** → the web icon `</>` → register an app (no hosting needed).
   Copy the `firebaseConfig` values into `config.js`:

   ```js
   window.FIREBASE_CONFIG = {
     apiKey: "AIza...",
     authDomain: "your-project.firebaseapp.com",
     projectId: "your-project",
     appId: "1:1234567890:web:abc123"
   };
   ```

   These values are fine to publish. Firebase web keys are public by design; `firestore.rules` is what protects the game.

## Put it on GitHub Pages

1. Create a new repository on GitHub (public, unless your plan supports Pages on private repos).
2. Upload all the files in this folder, keeping the `assets` folder.
3. In the repo: **Settings → Pages → Build and deployment → Deploy from a branch**, pick `main` and `/ (root)`, Save.
4. After a minute your game is at `https://<your-username>.github.io/<repo-name>/`.
   - Host: `https://<your-username>.github.io/<repo-name>/host.html`
   - Players scan the QR code on the host screen (it points at `index.html?room=CODE`).
5. In Firebase, **Authentication → Settings → Authorized domains → Add domain**: `<your-username>.github.io`.

## Before the real thing

- Run a full rehearsal on the live site with a few real phones plus bots.
- Keep the host tab open and the laptop awake for the whole game. If the host page is refreshed,
  it offers to resume the game where it left off.
- Players who refresh or lock their phone are put straight back in.
- Venue Wi-Fi: 100 phones on one access point can struggle. Suggest people use mobile data if it's slow.

### Free tier limits

Firebase's free plan allows 50,000 reads and 20,000 writes a day (reset at midnight US Pacific time).
A full 100-player game of about 15 questions uses roughly 14,000 reads and 2,000 writes, so you can
run about three full-size games a day, counting rehearsals. If you need more, upgrading to the
pay-as-you-go plan costs pennies per game.

## Files

| File | What it is |
| --- | --- |
| `index.html` | Player page (phones) |
| `host.html` | Host page (big screen) |
| `config.js` | Your Firebase settings |
| `questions.csv` | Question template with 11 Christmas sample questions |
| `firestore.rules` | Security rules to paste into Firebase |
| `assets/` | Styles and code |
