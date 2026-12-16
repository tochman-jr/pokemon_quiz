/**
 * The multiplayer game. All rules live here; clients only display the state this produces.
 *
 * Every change locks the room row first, so requests for a room run one at a time.
 * `sql` is a postgres.js client. `userId` must come from a verified session.
 */

import { isAnswerCorrect } from './fuzzyMatch.js'

export const SILHOUETTE_MS = 5_000 // before the image is revealed
export const QUESTION_MS = 30_000 // time limit per question
export const LAST_CHANCE_MS = 3_000 // time left after the first correct answer
export const ANSWER_MS = 2_500 // how long the name is shown
export const MAX_PLAYERS = 20
export const MAX_ROOMS_PER_HOUR = 20

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // 32 characters, none that look alike
const COUNTS = [0, 5, 10, 15, 20] // 0 = all
const GENERATIONS = { gen1: [1, 151], gen2: [152, 251], both: [1, 251] }
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const STATUS = { invalid: 400, not_allowed: 403, room_not_found: 404 } // anything else is a 409

export class GameError extends Error {
  constructor(code) {
    super(code)
    this.status = STATUS[code] ?? 409
  }
}

function check(condition, code = 'invalid') {
  if (!condition) throw new GameError(code)
}

function cleanText(value, max) {
  check(typeof value === 'string')
  const text = value.trim()
  check(text.length >= 1 && text.length <= max)
  return text
}

/** Adds a number when someone else in the room already uses the name, so players can tell each other apart. */
function distinctName(name, taken) {
  const used = new Set(taken.map((t) => t.toLowerCase()))
  let result = name
  for (let n = 2; used.has(result.toLowerCase()); n++) {
    const suffix = ` (${n})`
    result = [...name].slice(0, 20 - suffix.length).join('').trimEnd() + suffix
  }
  return result
}

function randomCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => CODE_ALPHABET[b % 32]).join('')
}

function shuffle(list) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

const after = (now, ms) => new Date(now.getTime() + ms)

async function clock(tx) {
  // Not now(): that is when the transaction began, before any wait for the room lock.
  const [{ now }] = await tx`select clock_timestamp() as now`
  return now
}

// ── State ────────────────────────────────────────────────────────────────────

async function publicState(tx, room) {
  const [current] = await tx`
    select q.id, q.options, q.winner_id, p.name, p.number, p.image_url,
           (select count(*)::int from quiz_questions where room_id = ${room.id}) as total,
           (select np.image_url from quiz_questions n join quiz_pokemons np on np.id = n.pokemon_id
            where n.room_id = ${room.id} and n.index = ${room.question_index + 1}) as next_image_url
    from quiz_questions q join quiz_pokemons p on p.id = q.pokemon_id
    where q.room_id = ${room.id} and q.index = ${room.question_index}`

  const players = await tx`
    select p.user_id as id, p.name,
           coalesce(sum(a.points), 0)::int as points,
           (count(*) filter (where a.is_correct))::int as correct,
           count(a.user_id)::int as total,
           coalesce(bool_or(a.question_id = ${current?.id ?? null}::uuid), false) as answered
    from quiz_players p
    left join quiz_questions q on q.room_id = p.room_id
    left join quiz_answers a on a.question_id = q.id and a.user_id = p.user_id
    where p.room_id = ${room.id} and p.is_playing and p.left_at is null
    group by p.user_id, p.name, p.joined_at
    order by p.joined_at, p.user_id`

  const state = {
    version: room.version,
    serverTime: (await clock(tx)).toISOString(),
    room: { id: room.id, code: room.code, hostId: room.host_id, status: room.status, mode: room.mode },
    players: [...players],
    question: null,
    history: [],
  }

  if (room.status === 'playing') {
    const [winner] = await tx`
      select name from quiz_players where room_id = ${room.id} and user_id = ${current.winner_id}`
    state.question = {
      id: current.id,
      index: room.question_index,
      total: current.total,
      phase: room.phase,
      imageUrl: current.image_url,
      options: current.options,
      revealsAt: room.reveals_at.toISOString(),
      closesAt: room.closes_at.toISOString(),
      nextAt: room.next_at?.toISOString() ?? null,
      winnerName: winner?.name ?? null,
      // The name stays on the server until nobody can answer any more.
      ...(room.phase === 'answer' && {
        name: current.name,
        number: current.number,
        nextImageUrl: current.next_image_url, // so clients can load it in time
      }),
    }
  }

  if (room.status === 'finished') {
    state.history = [...(await tx`
      select p.name, p.image_url as "imageUrl", w.name as "winnerName", a.points as "winnerPoints"
      from quiz_questions q
      join quiz_pokemons p on p.id = q.pokemon_id
      left join quiz_players w on w.room_id = q.room_id and w.user_id = q.winner_id
      left join quiz_answers a on a.question_id = q.id and a.user_id = q.winner_id
      where q.room_id = ${room.id} and q.index <= ${room.question_index}
      order by q.index`)]
  }
  return state
}

/** Saves the changes, sends the new state to everyone in the room and returns it. */
async function publish(tx, room, changes = {}) {
  const next = { ...room, ...changes, version: room.version + 1 }
  await tx`
    update quiz_rooms set
      host_id = ${next.host_id}, status = ${next.status}, mode = ${next.mode},
      question_index = ${next.question_index}, phase = ${next.phase}, reveals_at = ${next.reveals_at},
      closes_at = ${next.closes_at}, next_at = ${next.next_at}, version = ${next.version}
    where id = ${room.id}`
  const state = await publicState(tx, next)
  await tx`select realtime.send(${tx.json(state)}::jsonb, 'state', ${'quiz:' + room.id}, true)`
  return state
}

/** Runs `fn` with the room locked, for a current member only. */
function inRoom(sql, userId, roomId, fn) {
  check(typeof roomId === 'string' && UUID.test(roomId))
  return sql.begin(async (tx) => {
    const [room] = await tx`select * from quiz_rooms where id = ${roomId} for update`
    check(room, 'room_not_found')
    const [member] = await tx`
      select * from quiz_players where room_id = ${roomId} and user_id = ${userId} and left_at is null`
    check(member, 'not_allowed')
    return fn(tx, room, { ...member, isHost: room.host_id === userId })
  })
}

// ── Question flow ────────────────────────────────────────────────────────────

async function openQuestion(tx, index) {
  const now = await clock(tx)
  return {
    status: 'playing',
    question_index: index,
    phase: 'question',
    reveals_at: after(now, SILHOUETTE_MS),
    closes_at: after(now, QUESTION_MS),
    next_at: null,
  }
}

async function closeQuestion(tx) {
  const now = await clock(tx)
  return { phase: 'answer', closes_at: now, next_at: after(now, ANSWER_MS) }
}

async function everyoneAnswered(tx, room) {
  const [{ waiting, playing }] = await tx`
    select (count(*) filter (where a.user_id is null))::int as waiting, count(*)::int as playing
    from quiz_players p
    join quiz_questions q on q.room_id = p.room_id and q.index = ${room.question_index}
    left join quiz_answers a on a.question_id = q.id and a.user_id = p.user_id
    where p.room_id = ${room.id} and p.is_playing and p.left_at is null`
  return playing > 0 && waiting === 0
}

// ── Actions ──────────────────────────────────────────────────────────────────

const actions = {
  /** A null name means a TV host, which is not a player. */
  create: (sql, userId, { name = null }) => {
    const playerName = name === null ? 'TV' : cleanText(name, 20)
    return sql.begin(async (tx) => {
      await tx`delete from quiz_rooms where created_at < now() - interval '24 hours'`
      const [{ recent }] = await tx`
        select count(*)::int as recent from quiz_rooms
        where host_id = ${userId} and created_at > now() - interval '1 hour'`
      check(recent < MAX_ROOMS_PER_HOUR, 'too_many_rooms')

      let room
      while (!room) {
        ;[room] = await tx`
          insert into quiz_rooms (code, host_id) values (${randomCode()}, ${userId})
          on conflict (code) do nothing returning *`
      }
      await tx`
        insert into quiz_players (room_id, user_id, name, is_playing)
        values (${room.id}, ${userId}, ${playerName}, ${name !== null})`
      return { state: await publicState(tx, room) }
    })
  },

  join: (sql, userId, { code, name }) => {
    const playerName = cleanText(name, 20)
    const roomCode = cleanText(code, 5).toUpperCase()
    return sql.begin(async (tx) => {
      const [room] = await tx`select * from quiz_rooms where code = ${roomCode} for update`
      check(room, 'room_not_found')
      const others = await tx`
        select name from quiz_players
        where room_id = ${room.id} and is_playing and left_at is null and user_id <> ${userId}`
      check(others.length < MAX_PLAYERS, 'room_full')
      const shownName = distinctName(playerName, others.map((o) => o.name))
      await tx`
        insert into quiz_players (room_id, user_id, name) values (${room.id}, ${userId}, ${shownName})
        on conflict (room_id, user_id) do update set name = excluded.name, is_playing = true, left_at = null`
      return { state: await publish(tx, room) }
    })
  },

  state: (sql, userId, { roomId }) =>
    inRoom(sql, userId, roomId, async (tx, room) => ({ state: await publicState(tx, room) })),

  start: (sql, userId, { roomId, mode, generation, questionCount }) => {
    check(mode === 'open' || mode === 'choice')
    check(typeof generation === 'string' && Object.hasOwn(GENERATIONS, generation))
    check(COUNTS.includes(questionCount))
    return inRoom(sql, userId, roomId, async (tx, room, me) => {
      check(me.isHost && room.status !== 'playing', 'not_allowed')
      const [{ ready }] = await tx`
        select exists (select 1 from quiz_players
          where room_id = ${room.id} and is_playing and left_at is null) as ready`
      check(ready, 'no_players')

      const [from, to] = GENERATIONS[generation]
      const pool = await tx`select id, name from quiz_pokemons where number between ${from} and ${to}`
      check(pool.length >= 4, 'no_content')

      const questions = shuffle(pool)
        .slice(0, questionCount || pool.length)
        .map((p, index) => ({
          index,
          pokemon_id: Number(p.id),
          options:
            mode === 'choice'
              ? shuffle([p.name, ...shuffle(pool.filter((o) => o.id !== p.id)).slice(0, 3).map((o) => o.name)])
              : [],
        }))

      // Removing the old questions also removes their answers, so scores start at zero.
      await tx`delete from quiz_questions where room_id = ${room.id}`
      await tx`
        insert into quiz_questions (room_id, index, pokemon_id, options)
        select ${room.id}, q.index, q.pokemon_id, q.options
        from jsonb_to_recordset(${tx.json(questions)}::jsonb) as q(index int, pokemon_id bigint, options jsonb)`
      return { state: await publish(tx, room, { mode, ...(await openQuestion(tx, 0)) }) }
    })
  },

  answer: (sql, userId, { roomId, questionId, text }) => {
    const answer = cleanText(text, 40)
    check(typeof questionId === 'string' && UUID.test(questionId))
    return inRoom(sql, userId, roomId, async (tx, room, me) => {
      check(me.is_playing, 'not_allowed')
      const [question] = await tx`
        select q.*, p.name from quiz_questions q join quiz_pokemons p on p.id = q.pokemon_id
        where q.room_id = ${room.id} and q.index = ${room.question_index}`
      const now = await clock(tx)
      check(
        room.status === 'playing' && question.id === questionId && room.phase === 'question' && now < room.closes_at,
        'question_closed'
      )

      let isCorrect = answer === question.name
      if (!isCorrect && room.mode === 'open') {
        const names = await tx`select name from quiz_pokemons`
        isCorrect = isAnswerCorrect(answer, question.name, names.map((n) => n.name))
      }
      const isFirst = isCorrect && question.winner_id === null
      const points = !isCorrect ? 0 : (now < room.reveals_at ? 3 : 1) + (isFirst ? 2 : 0)

      const saved = await tx`
        insert into quiz_answers (question_id, user_id, is_correct, points)
        values (${question.id}, ${userId}, ${isCorrect}, ${points})
        on conflict do nothing returning 1`
      check(saved.length === 1, 'already_answered')

      const changes = {}
      if (isFirst) {
        await tx`update quiz_questions set winner_id = ${userId} where id = ${question.id}`
        const lastChance = after(now, LAST_CHANCE_MS)
        if (lastChance < room.closes_at) changes.closes_at = lastChance
      }
      if (await everyoneAnswered(tx, room)) Object.assign(changes, await closeQuestion(tx))

      return { state: await publish(tx, room, changes), result: { isCorrect, points } }
    })
  },

  reveal: (sql, userId, { roomId, questionIndex }) =>
    inRoom(sql, userId, roomId, async (tx, room, me) => {
      check(me.isHost, 'not_allowed')
      const now = await clock(tx)
      const applies =
        room.status === 'playing' && room.phase === 'question' &&
        room.question_index === questionIndex && now < room.reveals_at
      return { state: applies ? await publish(tx, room, { reveals_at: now }) : await publicState(tx, room) }
    }),

  /**
   * Moves on from the phase the caller names: question → answer → next question or results.
   * Every client calls this when time is up and only the first call counts. The host may call it early.
   */
  advance: (sql, userId, { roomId, questionIndex, phase }) =>
    inRoom(sql, userId, roomId, async (tx, room, me) => {
      const unchanged = async () => ({ state: await publicState(tx, room) })
      if (room.status !== 'playing' || room.question_index !== questionIndex || room.phase !== phase) return unchanged()

      const deadline = phase === 'question' ? room.closes_at : room.next_at
      if (!me.isHost && (await clock(tx)) < deadline) return unchanged()

      if (phase === 'question') return { state: await publish(tx, room, await closeQuestion(tx)) }

      const [next] = await tx`
        select 1 from quiz_questions where room_id = ${room.id} and index = ${questionIndex + 1}`
      const changes = next ? await openQuestion(tx, questionIndex + 1) : { status: 'finished' }
      return { state: await publish(tx, room, changes) }
    }),

  end: (sql, userId, { roomId }) =>
    inRoom(sql, userId, roomId, async (tx, room, me) => {
      check(me.isHost && room.status === 'playing', 'not_allowed')
      return { state: await publish(tx, room, { status: 'finished' }) }
    }),

  /** The oldest remaining player takes over from a host who leaves. An empty room is deleted. */
  leave: (sql, userId, { roomId }) =>
    inRoom(sql, userId, roomId, async (tx, room, me) => {
      await tx`update quiz_players set left_at = now() where room_id = ${room.id} and user_id = ${userId}`
      const [heir] = await tx`
        select user_id from quiz_players where room_id = ${room.id} and left_at is null
        order by joined_at, user_id limit 1`
      if (!heir) {
        await tx`delete from quiz_rooms where id = ${room.id}`
        return {}
      }
      const changes = me.isHost ? { host_id: heir.user_id } : {}
      if (room.status === 'playing' && room.phase === 'question' && (await everyoneAnswered(tx, room))) {
        Object.assign(changes, await closeQuestion(tx))
      }
      await publish(tx, room, changes)
      return {}
    }),
}

export async function handleAction(sql, userId, body) {
  check(body && typeof body === 'object' && typeof body.action === 'string')
  check(Object.hasOwn(actions, body.action))
  return actions[body.action](sql, userId, body)
}
