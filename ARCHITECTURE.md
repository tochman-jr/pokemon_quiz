# Quiz App Architecture — Full Documentation

This document captures every architectural decision, pattern, and implementation detail from the **Who's That Pokémon?** quiz app. Use it as the blueprint for building a new **Music Quiz** (or any other quiz) on the same foundation.

---

## Table of Contents

1. [Tech Stack](#1-tech-stack)
2. [Project Structure](#2-project-structure)
3. [Environment Variables](#3-environment-variables)
4. [Database — Supabase Setup](#4-database--supabase-setup)
5. [Data Layer — Seeding Content](#5-data-layer--seeding-content)
6. [Design System — Tailwind & Fonts](#6-design-system--tailwind--fonts)
7. [App Entry & Routing](#7-app-entry--routing)
8. [Solo Mode — useQuiz Hook](#8-solo-mode--usequiz-hook)
9. [Multiplayer System — useMultiplayer Hook](#9-multiplayer-system--usemultiplayer-hook)
10. [TV / Spectator View (removed)](#10-tv--spectator-view-removed)
11. [Sound Effects Library](#11-sound-effects-library)
12. [Fuzzy Answer Matching](#12-fuzzy-answer-matching)
13. [Scoring System](#13-scoring-system)
14. [Component Catalogue](#14-component-catalogue)
15. [Multiplayer Event Protocol](#15-multiplayer-event-protocol)
16. [Adapting to a Music Quiz (Spotify API)](#16-adapting-to-a-music-quiz-spotify-api)

---

## 1. Tech Stack

| Layer | Library / Service | Version |
|---|---|---|
| UI framework | React | 18 |
| Bundler | Vite | 6 |
| Styling | Tailwind CSS | 3 |
| Animations | Framer Motion | 11 |
| Icons | Lucide React | latest |
| Routing | React Router DOM | 7 |
| Backend / DB | Supabase (PostgreSQL) | 2 |
| Realtime / Multiplayer | Supabase Realtime Channels | — |
| Tests | Vitest | 5 |
| Image processing | Jimp | 0.22 |
| QR code | qrcode.react | 4 |
| Fonts | Google Fonts (Bangers, Nunito) | — |
| Hosting | GitHub Pages | — |

**Key principle:** the entire backend is Supabase. There is no custom server — multiplayer runs in one Supabase Edge Function and Supabase Realtime. The app is fully static (Vite build → GitHub Pages).

---

## 2. Project Structure

```
├── index.html                  # Root HTML, imports fonts, mounts #root
├── vite.config.js              # Vite config (React plugin, VITE_BASE)
├── tailwind.config.js          # Custom colors, fonts, keyframes
├── postcss.config.js           # Autoprefixer
├── package.json                # Scripts: dev / build / test / import-pokemon
├── .env.local                  # Supabase URL and keys (not committed)
│
├── scripts/
│   └── import-pokemon.js       # Fetch list and images → transparent PNG → Storage and DB
│
├── tests/                      # Vitest
│
├── supabase/
│   └── migrations/
│       └── 20261216142208_create_quiz_pokemons.sql
│
└── src/
    ├── main.jsx                # React root, HashRouter
    ├── App.jsx                 # Route split: /board → TvHostView, /* → PlayerApp
    ├── index.css               # Tailwind directives + global reset
    │
    ├── lib/
    │   ├── supabase.js         # Singleton supabase client
    │
    ├── hooks/
    │   ├── useQuiz.js          # All solo-mode state & logic
    │   └── useMultiplayer.js   # Multiplayer client: requests, updates, countdown
    │
    └── components/
        ├── Header.jsx          # Top bar: logo + score chips + streak
        ├── StartScreen.jsx     # Animated solo start screen
        ├── QuizGame.jsx        # Solo game card (image + form)
        ├── PokemonImage.jsx    # Silhouette ↔ revealed image with animations
        ├── AnswerForm.jsx      # Input + GUESS button + skip
        ├── FeedbackMessage.jsx # Animated correct/wrong/skipped banner
        ├── ScoreBoard.jsx      # Points / accuracy / streak chips
        ├── FloatingSilhouettes.jsx  # Animated background decoration
        └── multiplayer/
            ├── MultiplayerHome.jsx    # Create / join room forms
            ├── MultiplayerLobby.jsx   # Room code display + player list + settings
            ├── MultiplayerGame.jsx    # In-game card for players
            ├── MultiplayerResults.jsx # Leaderboard + round history
            └── TvHostView.jsx         # Full-screen TV host interface (route /#/board)
```

---

## 3. Environment Variables

```env
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SECRET_KEY=sb_secret_...
```

The `VITE_` prefix makes Vite expose a value to browser code, so the secret key must not have it.

**`src/lib/supabase.js`** — the only file that reads these:

```js
import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!supabaseUrl || !publishableKey) {
  throw new Error('Missing Supabase environment variables.')
}

export const supabase = createClient(supabaseUrl, publishableKey)
```

Import `supabase` everywhere else — never re-create the client.

---

## 4. Database — Supabase Setup

### `quiz_pokemons` table and `pokemon-images` bucket

The definition is in `supabase/migrations/20261216142208_create_quiz_pokemons.sql`.

- The Supabase project is shared with other games, so quiz tables start with `quiz_`.
- Visitors may only read the table. The import script writes with the secret key.
- The bucket is public and accepts PNG files up to 5 MB. It needs no storage policies: public files are served
  without one, and leaving them out blocks uploads, overwrites and listing.

### For a Music Quiz — equivalent schema

```sql
CREATE TABLE tracks (
  id          BIGSERIAL PRIMARY KEY,
  spotify_id  TEXT UNIQUE NOT NULL,
  title       TEXT NOT NULL,
  artist      TEXT NOT NULL,
  preview_url TEXT NOT NULL,   -- 30-second Spotify preview
  cover_url   TEXT,            -- album art
  year        INT,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE tracks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow public read" ON tracks FOR SELECT USING (true);
```

---

## 5. Data Layer — Seeding Content

`scripts/import-pokemon.js`, run with `npm run import-pokemon`:

1. Loads `.env.local` through Node's `--env-file` option and connects with the secret key.
2. Reads numbers, names and image names from the pokemondb.net list.
3. Uses **Jimp** to flood-fill from the image corners, making the white background transparent.
4. Uploads each PNG under a random name, so the address does not reveal the answer, then saves the row.

Pokémon already in the table are skipped unless `--force` is given.

---

## 6. Design System — Tailwind & Fonts

### Custom colors (`tailwind.config.js`)

```js
colors: {
  poke: {
    blue:       '#3466AF',
    'dark-blue':'#21308E',
    navy:       '#1D2C5E',   // main background
    yellow:     '#FFC805',   // primary accent
    gold:       '#C7A008',   // button shadow
  }
}
```

The entire app uses a **dark navy background** (`bg-poke-navy`) with **yellow accents** for primary actions and **blue tones** for secondary UI.

### Fonts

```html
<!-- index.html -->
<link href="https://fonts.googleapis.com/css2?family=Bangers&family=Nunito:wght@400;600;700;800;900&display=swap" rel="stylesheet" />
```

- **Bangers** (`font-bangers`) — display font for titles, scores, room codes, buttons.
- **Nunito** (`font-nunito`) — body font for labels, hints, player names.

### Custom keyframes

```js
wiggle:   rotate -4deg → 4deg → -4deg (0.4s ease-in-out)
pop-in:   scale 0.5→1.08→1, opacity 0→1 (0.4s ease-out)
```

### Button style conventions

**Primary (yellow):**
```
bg-poke-yellow text-poke-navy font-bangers text-2xl tracking-widest
rounded-2xl shadow-[0_5px_0_#C7A008]
hover:translate-y-[2px] hover:shadow-[0_3px_0_#C7A008] transition-all
```

**Secondary (blue):**
```
bg-poke-blue text-white
shadow-[0_5px_0_rgba(0,0,0,0.3)] hover:translate-y-[2px] transition-all
```

**Card container:**
```
bg-gradient-to-b from-poke-dark-blue to-poke-navy
rounded-3xl shadow-[0_8px_40px_rgba(0,0,0,0.5)] border border-poke-blue/30
```

---

## 7. App Entry & Routing

### `src/main.jsx`
```jsx
import { HashRouter } from 'react-router-dom'
ReactDOM.createRoot(document.getElementById('root')).render(
  <HashRouter><App /></HashRouter>
)
```

### `src/App.jsx`
```jsx
export default function App() {
  return (
    <Routes>
      <Route path="/board" element={<TvHostView />} />  {/* Full-screen TV mode */}
      <Route path="*"      element={<PlayerApp />} />   {/* All other routes */}
    </Routes>
  )
}
```

**`PlayerApp`** manages top-level mode state:
- `null` → mode select screen (SOLO / WITH FRIENDS / PARTY MODE, which opens `/#/board`)
- `'solo'` → renders solo quiz subtree using `useQuiz`
- `'multi'` → renders multiplayer subtree using `useMultiplayer`

Both hooks are instantiated at the top of `PlayerApp` so their state persists while switching views.

### QR code join via URL parameter

When `PlayerApp` mounts, it reads `?join=CODE` from the URL (supporting both `/?join=CODE` and `/#/?join=CODE` for hash-router setups). If found:
1. Sets `joinCode` state to the code (uppercased)
2. Switches to `mode='multi'` automatically
3. Cleans the URL with `window.history.replaceState()`
4. Passes `initialCode={joinCode}` to `<MultiplayerHome>`, which opens the join form with the room code pre-filled — the player just enters their name and taps JOIN

This powers the **QR code flow**: the TV lobby screen displays a QR code encoding `{origin}#/?join={roomCode}`. Players scan → browser opens → auto-navigates to the join form.

### Navigation model

There is **no URL-based navigation** for solo/multiplayer — it is controlled by a single `mode` state variable. Only the TV view (`/board`) has its own route.

---

## 8. Solo Mode — `useQuiz` Hook

**File:** `src/hooks/useQuiz.js`

### State

| State | Type | Description |
|---|---|---|
| `pokemon` | object \| null | Current question `{ id, number, name, image_url }` |
| `queue` | array | Shuffled remaining pokemon |
| `loading` | boolean | DB fetch in progress |
| `error` | string \| null | DB error message |
| `answer` | string | Controlled input value |
| `feedback` | string \| null | `'correct3'` \| `'correct1'` \| `'wrong'` \| `'skipped'` \| `null` |
| `revealed` | boolean | Whether the answer has been revealed |
| `phase` | string | `'silhouette'` \| `'image'` |
| `score` | `{ points, correct, total }` | Running score |
| `streak` | number | Current correct-answer streak |
| `gameStarted` | boolean | Whether the player has pressed START |
| `gameMode` | string | `'open'` \| `'choice'` — answer input mode |
| `options` | string[] | 4 pokemon names for multiple choice (empty in open mode) |
| `bestScore` | `{ points, streak }` | All-time best from localStorage |
| `streakMilestone` | number \| null | Fires at multiples of 5 streak for overlay |
| `roundComplete` | boolean | True after the last question's feedback |

### Key behaviours

**Load & shuffle:**
```js
const { data } = await supabase.from('quiz_pokemons').select('id, number, name, image_url').order('number')
const shuffled = [...data].sort(() => Math.random() - 0.5)
setQueue(shuffled)
setPokemon(shuffled[0])
allPokemonRef.current = data   // kept for generateOptions
```

**Advance to next:**
- Sets next pokemon, resets `answer`, `feedback`, `revealed`, `phase`.
- Preloads next image (`new Image().src = ...`) to avoid flicker.
- After the last question, sets `roundComplete = true`, which shows SoloSummary.

**Score on correct answer:**
- Silhouette phase: +3 pts
- Image phase: +1 pt

**Auto-advance timer:** `FEEDBACK_DURATION = 2000ms` after answer/skip → `nextQuestion()`.

**LocalStorage best score:**
```js
// Key: 'pokequiz-best' → { points: number, streak: number }
// Read on hook init, written whenever a new record is set
const saved = JSON.parse(localStorage.getItem('pokequiz-best') || '{}')
const [bestScore, setBestScore] = useState({ points: saved.points || 0, streak: saved.streak || 0 })
```

**Streak milestones:** Fires `setStreakMilestone(streak)` at every multiple of 5. `App.jsx` renders a full-screen overlay when `streakMilestone !== null`.

**Multiple choice mode:**
```js
function generateOptions(correctPokemon, fullList) {
  const wrong = fullList
    .filter(p => p.id !== correctPokemon.id)
    .sort(() => Math.random() - 0.5)
    .slice(0, 3)
    .map(p => p.name)
  return [correctPokemon.name, ...wrong].sort(() => Math.random() - 0.5)
}
```
Options regenerate automatically via a `useEffect` watching `pokemon`. Changing `gameMode` via `changeGameMode()` also regenerates immediately. Options are local to the player (not broadcast) in solo mode.

**Exported API:**
```js
{
  pokemon, loading, error,
  answer, setAnswer,
  feedback, revealed, phase,
  score, accuracy, streak, gameStarted,
  gameMode,
  setGameMode,   // changeGameMode — updates ref + state, regenerates options
  options,       // [] in open mode, [name, name, name, name] in choice mode
  bestScore,     // { points, streak } from localStorage
  streakMilestone, // number | null — cleared by App.jsx after overlay
  roundComplete, // boolean — cleared by startNewRound()
  allPokemon,    // full unshuffled pool (used by FloatingSilhouettes)
  revealImage,   // silhouette → image
  startGame,     // resets score, sets gameStarted=true
  exitGame,      // sets gameStarted=false (back button)
  startNewRound, // clears roundComplete, continues with same pool
  submitAnswer,  // checks answer, sets feedback, plays sound, advances timer
  skipPokemon,   // marks skipped, plays sound, advances timer
  reloadPokemon, // re-fetches DB (error recovery)
}
```

---

## 9. Multiplayer System — `useMultiplayer` Hook

The server runs the game. Browsers send requests and show the state they get back.

| Part | File |
|---|---|
| Rules | `supabase/functions/_shared/game.js` |
| Edge Function: checks the session, calls the rules | `supabase/functions/quiz-game/index.ts` |
| Tables and the Realtime access rule | `supabase/migrations/20261216150315_create_quiz_game_tables.sql` |
| Client | `src/hooks/useMultiplayer.js` |

- **Identity:** each browser signs in anonymously. The function verifies the token's signature itself.
- **Requests:** `create`, `join`, `state`, `start`, `answer`, `reveal`, `advance`, `end` and `leave`. Each one locks
  the room's row, so simultaneous requests run one at a time.
- **Updates:** every change sends the complete state on the private channel `quiz:<room id>`. `version` rises each
  time, and clients ignore older versions. Only room members can listen, and no client can send.
- **The name** is sent only when the question has closed, except as one of the choices. A determined player can still
  match the image against the public Pokémon list. The owner accepted this (S9 in the audit).
- **Equal names** get a number, such as `Ann (2)`.
- **Time:** deadlines are stored with the room. There is no server timer: when time is up, clients ask the server to
  `advance`, the host first and others a second or two later. Only the first request counts, so the game
  continues without the host.
- **Leaving:** the longest-present player becomes host. Empty rooms are deleted, and others after 24 hours.

A question closes when everyone has answered, 3 seconds after the first correct answer, or after 30 seconds.

---

## 10. TV / Spectator View (removed)

The separate spectator view was never reachable and has been deleted. The TV is the host: see `TvHostView`.

---

## 11. Sound Effects Library

**File:** `src/lib/sounds.js`

All game sound effects using the **Web Audio API** — zero audio files required.

### API

```js
import sounds from '../lib/sounds'

sounds.correct()  // ascending 3-note arpeggio (correct answer)
sounds.wrong()    // descending 2-note (wrong answer)
sounds.skip()     // soft 2-note step-down (skip)
sounds.streak()   // 4-note triumphant fanfare (streak milestone)
sounds.click()    // short tick (UI interaction)
```

### Implementation pattern

```js
let _ctx = null
function getCtx() {
  if (!_ctx) _ctx = new (window.AudioContext || window.webkitAudioContext)()
  return _ctx
}

function note(freq, startTime, duration, gain = 0.3, type = 'square') {
  const ac = getCtx()
  const osc = ac.createOscillator()
  const g   = ac.createGain()
  osc.connect(g)
  g.connect(ac.destination)
  osc.frequency.value = freq
  osc.type = type
  g.gain.setValueAtTime(0, startTime)
  g.gain.linearRampToValueAtTime(gain, startTime + 0.01)
  g.gain.exponentialRampToValueAtTime(0.001, startTime + duration)
  osc.start(startTime)
  osc.stop(startTime + duration + 0.05)
}

const sounds = {
  correct: () => { const t = getCtx().currentTime; note(523, t, 0.1, 0.25); note(659, t+0.09, 0.12, 0.25); note(784, t+0.18, 0.18, 0.28) },
  wrong:   () => { const t = getCtx().currentTime; note(311, t, 0.18, 0.25, 'sawtooth'); note(233, t+0.16, 0.25, 0.22, 'sawtooth') },
  skip:    () => { const t = getCtx().currentTime; note(440, t, 0.05, 0.15, 'sine'); note(330, t+0.05, 0.1, 0.1, 'sine') },
  streak:  () => { const t = getCtx().currentTime; note(523,t,0.1,0.2); note(659,t+0.1,0.1,0.2); note(784,t+0.2,0.1,0.2); note(1046,t+0.3,0.25,0.3) },
  click:   () => { const t = getCtx().currentTime; note(1200, t, 0.03, 0.1, 'sine') },
}

export default sounds
```

**Key design decisions:**
- `AudioContext` is lazily created on first use (browsers block it until user gesture).
- Notes are scheduled with `AudioContext.currentTime` offsets — this ensures tight, glitch-free timing without `setTimeout`.
- `exponentialRampToValueAtTime` produces natural-sounding note decay.
- Imported by both `useQuiz.js` and `useMultiplayer.js`.

**For Music Quiz:** keep this as-is for UI feedback. Actual audio playback uses `<audio>` or the Web Audio `AudioBufferSourceNode` for the track preview.

---

## 12. Fuzzy Answer Matching

**File:** `supabase/functions/_shared/fuzzyMatch.js`

```js
import { isAnswerCorrect } from '../../supabase/functions/_shared/fuzzyMatch'
const ok = isAnswerCorrect(userInput, correctName, allNames)
```

**Algorithm:**
1. Normalize both strings: `toLowerCase().trim().replace(/[^a-z0-9]/g, '')`
2. Fast path: exact match after normalization.
3. Reject an exact match with any other name in `allNames`: Pidgeot is not a misspelling of Pidgeotto.
4. Compute Levenshtein edit distance (O(m×n) time, O(n) space with two rolling arrays).
5. Allow errors based on name length:
   - 1–3 chars → 0 errors (too short to guess fuzzily)
   - 4–5 chars → 1 error
   - 6+ chars → 2 errors

**For a Music Quiz:** reuse as-is. Works perfectly for song titles and artist names. Just pass `isAnswerCorrect(userInput, track.title, allTitles)` or implement a variant that also checks `track.artist`.

---

## 13. Scoring System

### Solo

| Event | Points |
|---|---|
| Correct in silhouette phase | +3 |
| Correct in image phase | +1 |
| Skip or wrong | +0 |

Stats displayed: `points, correct, total, accuracy (correct/total %)`, `streak`.

### Multiplayer

| Event | Points |
|---|---|
| First to answer correctly, silhouette | +5 |
| Correct, but someone already answered, silhouette | +3 |
| First to answer correctly, image | +3 |
| Correct, but someone already answered, image | +1 |
| Wrong / no answer | +0 |

The server decides who was first.

---

## 14. Component Catalogue

### `<Header score streak />`
Top bar always visible. Shows logo, correct count chip, total count chip. Shows flame streak chip when `streak >= 3`.

### `<StartScreen onStart onBack bestScore pool gameMode onSetGameMode />`
Solo pre-game screen. Animated Pokeball, title, description, mode selector, START button. Uses `<FloatingSilhouettes pool={pool} />` for background.

**Mode selector** — two buttons (Open / Multiple Choice) using `Type` and `List` icons from lucide-react:
- Active: `bg-poke-yellow text-poke-navy`
- Inactive: `bg-poke-dark-blue text-blue-300 border border-poke-blue/30`

**Best score badges** — shown when `bestScore.points > 0` or `bestScore.streak >= 3`:
- `<Star>` badge: all-time best points
- `<Flame>` badge: all-time best streak (shown when streak ≥ 3)

### `<FloatingSilhouettes pool? />`
Fetches all pokemon images from DB **unless** a `pool` prop is provided (avoids a redundant network call when `useQuiz` has already loaded the data). Cycles silhouettes through 8 fixed screen slots at staggered intervals. Pure decoration — `aria-hidden`, `pointer-events-none`.

### `<QuizGame pokemon answer setAnswer feedback revealed phase onReveal score accuracy streak onSubmit onSkip onBack gameMode options />`
Solo game card. Renders `<PokemonImage>`, answer UI, `<FeedbackMessage>`, `<ScoreBoard>`. Has a back button (ArrowLeft icon) and a "Reveal image (1 pt)" button in silhouette phase.

**Answer UI modes:**
- `gameMode === 'open'` → `<AnswerForm>` text input
- `gameMode === 'choice'` + `options.length > 0` + `feedback === null` → 2×2 grid of option buttons; each button calls `onSubmit(opt)` directly. The fuzzy-match hint and AnswerForm are hidden in this mode.

### `<PokemonImage pokemon showSilhouette />`
Animated image component. When `showSilhouette=true`, applies CSS filter to turn the image into a silhouette:
- `.png` files: `brightness(0) invert(1)` → pure white silhouette
- `.jpg` fallback: `brightness(0.15) contrast(1.5) saturate(0) blur(2px)` → dark blur

Reveals with spring animation. Shows `#NNN` number badge when revealed.

### `<AnswerForm answer setAnswer onSubmit onSkip disabled />`
Controlled text input with auto-focus when not disabled. GUESS + Skip buttons. Subtle floating animation on input when active.

### `<FeedbackMessage feedback pokemonName />`
Animated banner. Feedback keys and their display:

| `feedback` | Color | Icon | Text |
|---|---|---|---|
| `correct5` | green-400 | Zap | `Correct! It's {name}! +5 pts` |
| `correct3` | green-500 | Sparkles | `+3 pts` |
| `correct1` | green-600 | CheckCircle2 | `+1 pt` |
| `wrong` | red-500 | XCircle | `Wrong! It's {name}!` |
| `skipped` | dark-blue | Eye | `It was {name}!` |

In multiplayer, `It's {name}!` appears only when the question has closed.

### `<ScoreBoard score accuracy streak />`
Row of stat chips: Points, Wrong, Accuracy %, Streak (shown when ≥ 2).

### `<MultiplayerHome onCreate onJoin onBack initialCode? />`
Two-step form: choose Create or Join, then enter name (and room code for join). When `initialCode` is provided (from the QR code URL), the component opens directly to the join form with the room code pre-filled.

### `<MultiplayerLobby roomCode players isHost gameMode onSetGameMode questionCount onSetQuestionCount onStart />`
Shows room code with a **copy-to-clipboard button** (Check/Copy icons, `copied` state), player list (from presence), game mode selector (host only), question count selector (host only), START button (host only, disabled if no players).

### `<MultiplayerGame />`
In-game view for players. Shows mini-leaderboard, image card, answer input (text or 2×2 choice grid), feedback, "first to answer" banner, host-only Skip/Quit/Reveal controls.

The game continues if the host leaves. A lost connection is shown above the card until it is back.

### `<MultiplayerResults players userId gameHistory isHost onPlayAgain onBackToMenu />`
Two-tab results screen:
- **Leaderboard tab:** sorted players with rank medals, points, accuracy.
- **Rounds tab:** per-question history (image, name, who won, points, phase).

### `<TvHostView />`
Full-screen TV interface at `/board`. Uses `useMultiplayer` as host. Three sub-screens:
1. **Setup** — mode, generation and question count, then Create Room.
2. **Lobby** — shows room code, QR code (via `qrcode.react`), join URL, player list + start button. The QR code encodes `{origin}#/?join={roomCode}` so players can scan and auto-join.
3. **Game/Results** — shows the Pokémon panel and live scoreboard, driven by `useMultiplayer`.

---

## 15. Multiplayer Event Protocol

```
PLAYER                     quiz-game FUNCTION                 EVERYONE IN THE ROOM
  |-- answer ----------------->|                                      |
  |                            | lock room, check time, give points   |
  |<-- isCorrect, points ------|                                      |
  |                            |-- state (version n+1) -------------->|
  |                            |                                      |
  |-- advance (time is up) --->|                                      |
  |                            |-- state (version n+2) -------------->|
```

There is one event, `state`. `publicState` in `game.js` defines its fields.

---

## 16. Adapting to a Music Quiz (Spotify API)

Below is a concrete mapping of every piece from the Pokémon quiz to a music quiz.

### Database changes

Replace `pokemons` with `tracks`:

```sql
CREATE TABLE tracks (
  id          BIGSERIAL PRIMARY KEY,
  spotify_id  TEXT UNIQUE NOT NULL,
  title       TEXT NOT NULL,
  artist      TEXT NOT NULL,
  preview_url TEXT NOT NULL,   -- Spotify 30s preview URL
  cover_url   TEXT,            -- album artwork URL
  year        INT,
  genre       TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE tracks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow public read" ON tracks FOR SELECT USING (true);
```

### Data seeding

Replace the import script with a Spotify API script:

```js
// scripts/seed-spotify.js
import SpotifyWebApi from 'spotify-web-api-node'
import { createClient } from '@supabase/supabase-js'

// 1. Authenticate with Spotify Client Credentials Flow (no user login needed)
// 2. Fetch playlists / search tracks
// 3. Filter for tracks that have a preview_url (not all do)
// 4. Upsert into tracks table

const tracks = spotifyTracks
  .filter(t => t.preview_url)  // IMPORTANT: many tracks have no preview
  .map(t => ({
    spotify_id:  t.id,
    title:       t.name,
    artist:      t.artists[0].name,
    preview_url: t.preview_url,
    cover_url:   t.album.images[0]?.url,
    year:        new Date(t.album.release_date).getFullYear(),
  }))

await supabase.from('tracks').upsert(tracks, { onConflict: 'spotify_id' })
```

### Replacing `PokemonImage` → `TrackCard`

Instead of revealing a silhouette image, reveal an audio clip:

```jsx
// components/TrackCard.jsx
import { useEffect, useRef } from 'react'

export default function TrackCard({ track, revealed }) {
  const audioRef = useRef(null)

  // Autoplay preview when component mounts, stop when revealed (or keep playing)
  useEffect(() => {
    if (track?.preview_url) {
      audioRef.current?.play().catch(() => {}) // browsers block autoplay without user gesture
    }
  }, [track])

  return (
    <div className="relative flex flex-col items-center gap-4">
      {/* Album art — blurred until revealed */}
      <div className="relative w-56 h-56">
        <img
          src={track?.cover_url}
          alt={revealed ? track?.title : 'Mystery Track'}
          className={`w-full h-full object-cover rounded-2xl transition-all duration-500
            ${revealed ? '' : 'blur-3xl scale-95 brightness-50'}`}
        />
      </div>

      {/* Audio player */}
      <audio ref={audioRef} src={track?.preview_url} loop />

      {/* Reveal: show title/artist */}
      {revealed && (
        <div className="text-center">
          <p className="font-bangers text-2xl text-white">{track.title}</p>
          <p className="font-nunito text-blue-300">{track.artist}</p>
        </div>
      )}
    </div>
  )
}
```

**Silhouette equivalent for music:** play the audio preview with effects (lower pitch, muffled) first, then reveal the full preview. This requires Web Audio API — keep it simple by just playing the 30s preview from start.

### Replacing `useQuiz` → `useTrackQuiz`

Minimal changes:
1. Change `supabase.from('pokemons')` → `supabase.from('tracks')`
2. Change `select('id, number, name, image_url')` → `select('id, spotify_id, title, artist, preview_url, cover_url')`
3. Change `isAnswerCorrect(answer, pokemon.name, names)` → `isAnswerCorrect(answer, track.title, titles)` (and optionally also check `track.artist`)

### Replacing the multiplayer content

The rules are in `supabase/functions/_shared/game.js`, so most changes are there: read from `tracks` instead of
`quiz_pokemons`, and send the preview URL instead of the image. Scoring, timing and updates stay the same.

### Answer matching for music

The existing `isAnswerCorrect` (Levenshtein fuzzy match) works well for song titles. Consider:

```js
export function isTrackAnswerCorrect(userAnswer, track, allTitles) {
  // Accept if title matches
  if (isAnswerCorrect(userAnswer, track.title, allTitles)) return true
  // Also accept "Artist - Title" format
  const combined = `${track.artist} ${track.title}`
  if (isAnswerCorrect(userAnswer, combined, allTitles)) return true
  return false
}
```

### `FeedbackMessage` — reuse as-is

The feedback keys (`correct5`, `correct3`, `correct1`, `wrong`, `skipped`) and their display text are generic. Just change `It's ${name}!` to `It's "${title}" by ${artist}!` in the label functions.

### Renaming the design theme

For a music quiz, swap the Pokémon color palette for a music-inspired one in `tailwind.config.js`:

```js
colors: {
  music: {
    green:       '#1DB954',  // Spotify green
    'dark-green':'#158a3e',
    dark:        '#121212',  // Spotify black
    card:        '#282828',
    light:       '#B3B3B3',
  }
}
```

### Complete rename map

| Pokémon quiz | Music quiz |
|---|---|
| `pokemons` table | `tracks` table |
| `pokemon.name` | `track.title` |
| `pokemon.number` | `track.spotify_id` |
| `pokemon.image_url` | `track.preview_url` (audio) / `track.cover_url` (image) |
| `PokemonImage` component | `TrackCard` component |
| `FloatingSilhouettes` | `FloatingAlbumArt` (same pattern, use cover images) |
| `import-pokemon.js` | `seed-spotify.js` |
| `pokemon-images` bucket | not needed (Spotify CDN) |
| `BUCKET_NAME` | — |
| `Who's That Pokémon?` | `Name That Track!` |
| Silhouette reveal | Album art blur → reveal |
| Phase: `'silhouette'` / `'image'` | Phase: `'blind'` / `'revealed'` |

---

## Deployment

### Build

```bash
npm run build    # outputs to dist/
npm run preview  # local preview of dist/
```

### GitHub Pages

`.github/workflows/deploy.yml` tests, builds and publishes each push to `master`. It sets `VITE_BASE` to
`/pokemon_quiz/`, because the site is served from a sub-path. See the README for setup.

---

## Common Gotchas

2. **Stale closures in channel handlers.** Use `useRef` for any value that channel event handlers need to read. Update refs alongside state setters.

3. **Spotify previews aren't available for all tracks.** Always filter `track.preview_url !== null` when seeding and querying.

4. **Autoplay is blocked by browsers.** Audio playback requires a user gesture. The simplest solution: provide a visible "▶ Play" button that starts the audio, or use the answer submit form interaction as the gesture.

9. **QR code join URL format.** The QR code uses `{origin}#/?join={roomCode}` to work with both hash-router and standard routing. `PlayerApp` reads this on mount and cleans the URL.

8. **State vs Ref for game values.** Use `useState` for anything that drives component re-renders (display). Use `useRef` for values that only need to be read inside callbacks or timers (e.g. `questionIndexRef`).
