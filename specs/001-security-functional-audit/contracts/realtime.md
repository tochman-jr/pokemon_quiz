# Contract: Client and Supabase

Clients send requests to one Edge Function and receive updates on a private Realtime channel.
Clients never send Realtime messages. Types are defined in [data-model.md](../data-model.md).

## Requests: `supabase.functions.invoke('quiz-game', { body })`

Every request needs a session from anonymous sign-in. The user id always comes from the verified session,
never from the body.

| `action` | Other fields | Who | Result |
|----------|--------------|-----|--------|
| `create` | `name` or null for a TV host | Anyone | `state` |
| `join` | `code`, `name` (numbered if another player has it) | Anyone, if the room exists and is not full | `state` |
| `state` | `roomId` | Member | `state`, for reconnecting |
| `start` | `roomId`, `mode`, `generation`, `questionCount` | Host | `state` |
| `answer` | `roomId`, `questionId`, `text` | Playing member, once, before close | `state` and `result`: `isCorrect`, `points` |
| `reveal` | `roomId`, `questionIndex` | Host | `state` |
| `advance` | `roomId`, `questionIndex`, `phase` | Any member when time is up; the host at any time (skip) | `state` |
| `end` | `roomId` | Host | `state` |
| `leave` | `roomId` | Member | none |

Errors return status 400, 403, 404 or 409 and `{ "error": "<code>" }`, with one of the codes `invalid`,
`not_allowed`, `room_not_found`, `room_full`, `already_answered`, `question_closed`, `too_many_rooms`, `no_players`,
`no_content`. A missing or invalid session returns 401.

## Updates: private channel `quiz:<Room.id>`, event `state`

After each change, the function broadcasts the complete public state. Clients replace what they have:

- `room`: `id`, `code`, `hostId`, `status`, `mode`
- `players`: `id`, `name`, `points`, `correct`, `total`, `answered`
- `question`, only while playing: `id`, `index`, `total`, `phase`, `imageUrl`, `options`, `revealsAt`, `closesAt`,
  `nextAt`, `winnerName`, plus `name`, `number` and `nextImageUrl` only when the question has closed
- `history`, only when finished
- `version`: goes up on every change; clients ignore an older version
- `serverTime`: lets clients correct their clocks for countdowns

## Access rules

- The quiz adds one policy to `realtime.messages`, limited to `quiz:` topics: room members may read broadcasts for their own room.
- The quiz adds no insert policy, so clients cannot broadcast.

Points are unchanged: 5 for first and 3 for later answers in silhouette; 3 and 1 after the reveal.
