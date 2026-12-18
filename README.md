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
- Each question appears first so you can read it out; players can see it but can't answer yet.
  When you're ready, press **Start the clock** (or Space) and the countdown begins.
- Each question has a countdown (10 to 60 seconds, you choose, or set per question). Players can change their answer as often as they like until the clock runs out; their last answer counts.
- The host presses **Reveal**: the right answer lights up, with how many people picked each option.
- Everyone still in who got it wrong or didn't answer is out, and goes on **Santa's Naughty List** for that round. Everyone still in is on **Santa's Nice List**.
- Players who are out become **Ghosts of Christmas Past**: they keep answering, and right answers still earn points, but they can't get back in. Their score is the points from while they were in plus their ghost points. (This needs the latest `firestore.rules` published.)
- **Speed points:** a right answer earns 500 to 1000 points, more the faster it was locked in. Times are measured on the host screen, so a phone's clock can't help or hurt.
- **Round awards:** 🎅 Santa's Little Helper (fastest right answer; ⭐ Christmas Star if only one person got it), 💚 The Grinch (fastest wrong answer), 🛍️ Last-Minute Shopper (right, with the least time left), 🔄 Indecisive Elf (changed their answer the most, at least twice) and 😴 Asleep by the Fire (didn't answer). More awards at the end: Top Scorer, Grinch of the Year, Most Indecisive, Slow and Steady and First Snowflake to Melt.
- **Prizes:** when the game ends, the big screen shows three prizes face down and the host reveals them one at a time: 🧝 Elf of the Year (most Santa's Little Helper awards; a tie, or nobody winning it twice, goes to the fastest winning answer), 👻 Ghost of the Game (top of the Ghosts of Christmas Past) and 👑 Last Elf Standing (joint winners are split on points). Nobody wins two prizes: Last Elf Standing is decided first, then Ghost of the Game, then Elf of the Year, which goes to the fastest right answer of the rest if every Santa's Little Helper already has a prize. The next press shows the full results, with award stats. The presenter view shows all three winners in advance.
- **Your game:** each phone ends with the player's own stats: finishing place, the question they went out on, points (and ghost points), right answers, fastest and average answer time, answer changes and the awards they won.
- Wrong (or no answer) means out, even if that is everyone left. If nobody still in gets a question right, they all go out and the game ends with no winner.
- When only one player is left, they're the winner, but they keep playing to see how far they can go.
  Their run ends at their first wrong answer or after the last question. Either way they're the winner,
  and the final screen shows how far they got ("Made it to question 8 of 11", or a perfect run).
- If you run out of questions with several still in, they share the win.
  You can also press **End game** at any point (everyone still in shares the win).

Host keyboard shortcut: **Space** (or Enter / →) presses the big button, so you can run it with a presentation clicker.

## Your questions

One question per row, in this order (see `questions.csv`):

```
question,A,B,C,D,answer,label,seconds,image
Which of these is the odd one out?,Square,Triangle,Circle,Pentagon,C,90%,,
Which snowman is different from the others?,Snowman A,Snowman B,Snowman C,Snowman D,D,80%,30,images/snowmen.png
```

- `answer` is the letter of the correct option.
- `label` is optional. It shows as a badge above the question, e.g. `90%` … `1%` if you want to order
  your questions from easiest to hardest.
- `seconds` is optional: the countdown for that question (5 to 300). Leave it blank to use the time you pick on the setup screen.
- `image` is optional: a picture shown with the question on the big screen and on phones. Put the picture in the
  `images` folder of this repo and write its path, e.g. `images/snowmen.png`.
- Put quotes round anything containing a comma. A question can run over several lines (inside the quotes),
  and the line breaks are kept on screen.

**Keep your real question file off GitHub.** This repo is public, so anything in it can be read by players.
Keep the CSV on your own computer and load it with *Load CSV file* on the night. (A `private/` folder is ignored by git
if you want to keep it alongside the code.) Pictures do have to be in the repo, so give them names that don't give the answer away.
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
