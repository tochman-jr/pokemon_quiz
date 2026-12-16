# Contract: Client and Supabase

Clients send requests to one Edge Function and receive updates on a private Realtime channel.
Clients never send Realtime messages. Types are defined in [data-model.md](../data-model.md).

## Requests: `supabase.functions.invoke('quiz-game', { body })`

Every request needs a session from anonymous sign-in. The user id always comes from the verified session,
never from the body.

| `action` | Other fields | Who | Result |
|----------|--------------|-----|--------|
| `create` | `name` or null for a TV host | Anyone | `state` |
| `join` | `code`, `name` | Anyone, if the room exists and is not full | `state` |
| `state` | `roomId` | Member | `state`, for reconnecting |
| `start` | `roomId`, `mode`, `generation`, `questionCount` | Host | `state` |
| `answer` | `roomId`, `questionId`, `text` | Playing member, once, before close | `isCorrect`, `points` |
| `reveal` | `roomId`, `questionId` | Host | none |
| `advance` | `roomId`, `questionIndex` | Any member after close; the host at any time (skip) | none |
| `end` | `roomId` | Host | none |
| `leave` | `roomId` | Member | none |

Errors return status 400, 403, 404 or 409 and `{ "error": "<code>" }`, with one of the codes `invalid`,
`not_allowed`, `room_not_found`, `room_full`, `already_answered`, `question_closed`.

## Updates: private channel `quiz:<Room.id>`, event `state`

After each change, the function broadcasts the complete public state. Clients replace what they have:

- room: `id`, `code`, `host_id`, `status`, `mode`, `question_index`, total questions
- players: `user_id`, `name`, score, number correct, and whether they have answered the current question
- question: `id`, `image_url`, `options`, `reveals_at`, `closes_at`, `winner_id`, plus the Pokémon's
  `name` and `number` only after the image is revealed and the question is closed
- `history`, only when `status` is `finished`
- `version`: goes up on every change; clients ignore an older version
- `server_time`: lets clients correct their clocks for countdowns

## Access rules

- The quiz adds one policy to `realtime.messages`, limited to `quiz:` topics: room members may read broadcasts for their own room.
- The quiz adds no insert policy, so clients cannot broadcast.

Points are unchanged: 5 for first and 3 for later answers in silhouette; 3 and 1 after the reveal.
