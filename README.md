# Pokémon Quiz 🎮

A "Who's That Pokémon?" quiz. Guess Pokémon #1-251 from their silhouettes, alone or with friends.

**Play now: https://tochman.github.io/pokemon_quiz/**

## How to play

### Alone
1. Open the [game](https://tochman.github.io/pokemon_quiz/) and choose **SOLO**.
2. Choose typed answers or multiple choice, a generation and the number of questions.
3. Press **START QUIZ!**

You get 3 points for answering from the silhouette, or 1 point after revealing the image.

### With friends, on phones
1. One person chooses **WITH FRIENDS**, then **CREATE ROOM**.
2. The others scan the QR code, or choose **JOIN ROOM** and enter the five-character code.
3. The host chooses the settings and presses **START GAME!**

### Party mode, on a TV or projector
1. On the big screen, open the [game](https://tochman.github.io/pokemon_quiz/) and choose **PARTY MODE**. To go there
   directly, use https://tochman.github.io/pokemon_quiz/#/board
2. Choose the settings and press **CREATE ROOM**.
3. Everyone scans the QR code with their phone. Up to 20 people can play.
4. Press **START GAME!** on the big screen. Players answer on their phones.

### Multiplayer points

| | First correct | Later correct |
|---|---|---|
| From the silhouette (first 5 seconds) | 5 | 3 |
| After the image is revealed | 3 | 1 |

Each player has one answer per question. A question ends when everyone has answered, 3 seconds after the first
correct answer, or after 30 seconds. You can join during a game, and the game goes on if the host leaves.

## Run your own copy

You need [Node.js](https://nodejs.org) 22.12 or later, a [Supabase](https://supabase.com) project and the
[Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started).

### 1. Install
```bash
git clone https://github.com/tochman/pokemon_quiz.git
cd pokemon_quiz
npm install
cp .env.example .env.local
```
Fill in `.env.local` with the project URL, publishable key and secret key, found under **Settings → API Keys** in
Supabase. Git ignores this file. The publishable key may be public. The secret key gives full access to the
project: only the import script uses it, and it must never get a `VITE_` prefix.

### 2. Set up Supabase
1. In the SQL editor, run the files in `supabase/migrations/` one at a time, in name order.
2. Under **Authentication**, turn on anonymous sign-ins. Also raise their hourly limit (30 per network by default)
   if many people will play on the same Wi-Fi.
3. Deploy the game server:
   ```bash
   supabase login
   supabase functions deploy quiz-game --use-api --project-ref <your-project-ref>
   ```

If the project also holds other apps, do not run `supabase config push` or `supabase db reset` against it.

### 3. Import the Pokémon
```bash
npm run import-pokemon
```
This reads names and images from [pokemondb.net](https://pokemondb.net/pokedex/all). Running it again imports only
what is missing. Add `-- --force` to redo everything.

### 4. Start
```bash
npm run dev
```
Open http://localhost:5173, or http://localhost:5173/#/board for party mode. To try multiplayer on one computer, use
a private window for the second player.

### 5. Publish on GitHub Pages
1. In the repository, choose **Settings → Pages → Source: GitHub Actions**.
2. Under **Settings → Secrets and variables → Actions**, add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_PUBLISHABLE_KEY`. Do not add the secret key.
3. If you renamed the repository, change `VITE_BASE` in `.github/workflows/deploy.yml` to match.

Each push to `master` runs the tests and publishes the site. The Edge Function is deployed separately, as in step 2.

## Development

```bash
npm test        # game rules, access rules and screens; needs no Supabase project
npm run build
```

Built with React, Vite, Tailwind CSS, Framer Motion and Supabase. See [ARCHITECTURE.md](ARCHITECTURE.md) for how it
works.

## License

The code is available under the [MIT License](LICENSE).

The license does not cover Pokémon names, images or sounds, which belong to their owners. This is an unofficial fan
project, not affiliated with or endorsed by Nintendo, Game Freak, Creatures or The Pokémon Company.
