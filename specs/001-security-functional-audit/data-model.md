# Data Model

All tables have Row Level Security. Visitors can read `quiz_pokemons` only. The `quiz-game` Edge Function
reads and writes the rest over a direct database connection. The prefix keeps the quiz apart from anything else in the same project.

### Pokemon (`quiz_pokemons`)

| Field | Rule |
|-------|------|
| `id` | Primary key |
| `number` | Required, unique, at least 1 |
| `name` | Required, 1-40 characters |
| `image_url` | Required; a file in the project's `pokemon-images` bucket whose name does not reveal the Pokémon |

### Room (`quiz_rooms`)

| Field | Rule |
|-------|------|
| `id` | UUID; the Realtime topic is `quiz:<id>` |
| `code` | 5 characters, unique, from a cryptographic random source |
| `host_id` | The creator's user id |
| `status` | `lobby`, `playing` or `finished` |
| `mode` | `open` or `choice` |
| `question_index` | Integer, 0 or more |
| `phase` | `question` or `answer` |
| `reveals_at` | Start plus 5 seconds, or now on host reveal |
| `closes_at` | Start plus 30 seconds; shortened to 3 seconds after the first correct answer, or to now when all have answered |
| `next_at` | When the next question may start: 2.5 seconds after closing |
| `version` | Goes up by one on every change |
| `created_at` | Set by the database; rooms older than 24 hours are deleted when a new room is created |

### Player (`quiz_players`)

| Field | Rule |
|-------|------|
| `room_id`, `user_id` | Primary key together; `user_id` comes from the verified session |
| `name` | Trimmed, 1-20 characters; not unique |
| `is_playing` | False for a TV host, which is left out of the player list |
| `left_at` | Null while in the room |

A room has at most 20 playing players.

### Question (`quiz_questions`)

| Field | Rule |
|-------|------|
| `id` | UUID |
| `room_id`, `index` | Unique together |
| `pokemon_id` | References Pokemon; not sent to clients before the question closes |
| `options` | Empty for `open`; 4 distinct names, including the answer, for `choice` |
| `winner_id` | Null, or the first correct player; set once |

### Answer (`quiz_answers`)

| Field | Rule |
|-------|------|
| `question_id`, `user_id` | Unique together, so each player answers once |
| `is_correct` | Set by the function |
| `points` | 0, 1, 3 or 5; set by the function |

Scores are the sum of `Answer.points` in the room. They are never stored, and starting a game deletes the
previous questions and answers, so it starts at zero and nothing can be counted twice.

## Question states

`silhouette` (before `reveals_at`) → `image` → `closed` (after `closes_at`) → next question or results

No server timer is needed. Each client calls `advance` when `closes_at` passes. The function checks the
time and moves on only if `question_index` and `phase` are still the ones the client named, so only the first call counts.
