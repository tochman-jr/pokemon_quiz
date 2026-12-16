// @vitest-environment node
// Runs the real rules and the real migrations in an in-memory Postgres.
// Set TEST_DATABASE_URL to an empty throwaway database to also test true concurrency.
import { readFileSync, readdirSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'
import postgres from 'postgres'
import { handleAction } from '../supabase/functions/_shared/game.js'

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const [HOST, ANN, BOB, EVE] = [1, 2, 3, 4].map(id)
let sql, db, server

// The parts of Supabase that the migrations and rules rely on.
const SUPABASE = `
  create role anon; create role authenticated; create role service_role;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  create schema storage;
  create table storage.buckets (id text, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create schema auth; grant usage on schema auth to authenticated;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create schema realtime; grant usage on schema realtime to anon, authenticated;
  create table realtime.messages (id uuid default gen_random_uuid(), topic text, extension text, event text, payload jsonb, private boolean);
  alter table realtime.messages enable row level security;
  grant select, insert on realtime.messages to anon, authenticated;
  create function realtime.topic() returns text language sql stable as $$ select current_setting('test.topic', true) $$;
  create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language sql
    as $$ insert into realtime.messages (topic, extension, event, payload, private) values (topic, 'broadcast', event, payload, private) $$;`

beforeAll(async () => {
  let url = process.env.TEST_DATABASE_URL
  if (!url) {
    db = await PGlite.create()
    server = new PGLiteSocketServer({ db, port: 0, host: '127.0.0.1' })
    await server.start()
    url = `postgres://postgres:postgres@${server.getServerConn()}/postgres`
  }
  sql = postgres(url, { max: process.env.TEST_DATABASE_URL ? 10 : 1, prepare: false, onnotice: () => {} })
  await sql.unsafe(SUPABASE)
  for (const file of readdirSync('supabase/migrations').sort()) {
    await sql.unsafe(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  }
  await sql`
    insert into quiz_pokemons (number, name, image_url)
    select n, 'Mon' || translate(n::text, '0123456789', 'abcdefghij') || 'saur',
           'https://x.supabase.co/storage/v1/object/public/pokemon-images/' || gen_random_uuid() || '.png'
    from generate_series(1, 251) n`
}, 60_000)

afterAll(async () => {
  await sql?.end()
  await server?.stop()
  await db?.close()
})

beforeEach(() => sql`truncate quiz_rooms, realtime.messages cascade`)

const call = (userId, action, fields = {}) => handleAction(sql, userId, { action, ...fields })
const refused = (promise, code) => expect(promise).rejects.toThrow(code)

async function newGame({ players = [ANN, BOB], mode = 'choice', generation = 'gen1', questionCount = 5 } = {}) {
  const { state } = await call(HOST, 'create', { name: 'Host' })
  const roomId = state.room.id
  for (const [i, p] of players.entries()) await call(p, 'join', { code: state.room.code, name: `P${i}` })
  const started = (await call(HOST, 'start', { roomId, mode, generation, questionCount })).state
  return { roomId, code: state.room.code, state: started }
}
const currentName = async (roomId) => {
  const [{ name }] = await sql`
    select p.name from quiz_rooms r join quiz_questions q on q.room_id = r.id and q.index = r.question_index
    join quiz_pokemons p on p.id = q.pokemon_id where r.id = ${roomId}`
  return name
}
const answer = async (userId, roomId, text) => {
  const { state } = await call(userId, 'state', { roomId })
  return call(userId, 'answer', { roomId, questionId: state.question.id, text: text ?? (await currentName(roomId)) })
}
const rewind = (roomId, seconds) => sql`
  update quiz_rooms set reveals_at = reveals_at - ${seconds} * interval '1 second',
    closes_at = closes_at - ${seconds} * interval '1 second', next_at = next_at - ${seconds} * interval '1 second'
  where id = ${roomId}`
const points = (state) => Object.fromEntries(state.players.map((p) => [p.name, p.points]))

test('silhouette points are 5 for the first and 3 for later answers', async () => {
  const { roomId } = await newGame()
  expect((await answer(ANN, roomId)).result).toMatchObject({ isCorrect: true, points: 5 })
  const { state, result } = await answer(BOB, roomId)
  expect(result.points).toBe(3)
  expect(state.question.winnerName).toBe('P0')
  expect(points(state)).toEqual({ Host: 0, P0: 5, P1: 3 })
})

test('after the reveal, points are 3 and 1', async () => {
  const { roomId } = await newGame()
  await rewind(roomId, 6)
  expect((await answer(ANN, roomId)).result.points).toBe(3)
  expect((await answer(BOB, roomId)).result.points).toBe(1)
})

test('the host can reveal early', async () => {
  const { roomId } = await newGame()
  await refused(call(ANN, 'reveal', { roomId, questionIndex: 0 }), 'not_allowed')
  await call(HOST, 'reveal', { roomId, questionIndex: 0 })
  expect((await answer(ANN, roomId)).result.points).toBe(3)
})

test('answers sent at the same moment have exactly one winner', async () => {
  const players = Array.from({ length: 10 }, (_, i) => id(100 + i))
  const { roomId, state } = await newGame({ players })
  const text = await currentName(roomId)
  const results = await Promise.all(
    players.map((p) => call(p, 'answer', { roomId, questionId: state.question.id, text }))
  )
  expect(results.map((r) => r.result.points).sort()).toEqual([3, 3, 3, 3, 3, 3, 3, 3, 3, 5])
})

test('repeated, late and outdated answers are refused', async () => {
  const { roomId, state } = await newGame()
  await answer(ANN, roomId, 'wrong')
  await refused(answer(ANN, roomId), 'already_answered')
  await rewind(roomId, 31)
  await refused(answer(BOB, roomId), 'question_closed')
  await call(HOST, 'advance', { roomId, questionIndex: 0, phase: 'question' })
  await call(HOST, 'advance', { roomId, questionIndex: 0, phase: 'answer' })
  await refused(call(BOB, 'answer', { roomId, questionId: state.question.id, text: 'x' }), 'question_closed')
})

test('a question closes when everyone has answered, also when all are wrong', async () => {
  const { roomId } = await newGame()
  await answer(ANN, roomId, 'wrong')
  await answer(BOB, roomId, 'wrong')
  const { state } = await answer(HOST, roomId, 'wrong')
  expect(state.question.phase).toBe('answer')
})

test('a player who leaves does not hold up the question', async () => {
  const { roomId } = await newGame({ players: [ANN] })
  await answer(HOST, roomId)
  await call(ANN, 'leave', { roomId })
  expect((await call(HOST, 'state', { roomId })).state.question.phase).toBe('answer')
})

test('the first correct answer leaves others three seconds', async () => {
  const { roomId } = await newGame()
  const { state } = await answer(ANN, roomId)
  const left = Date.parse(state.question.closesAt) - Date.parse(state.serverTime)
  expect(left).toBeGreaterThan(2000)
  expect(left).toBeLessThanOrEqual(3000)
})

test('any player can finish the game when the host is gone, but not skip ahead', async () => {
  const { roomId } = await newGame()
  const step = async (questionIndex, phase) => (await call(ANN, 'advance', { roomId, questionIndex, phase })).state
  expect((await step(0, 'question')).question.phase).toBe('question') // too early
  for (let i = 0; i < 5; i++) {
    await rewind(roomId, 60)
    expect((await step(i, 'question')).question.phase).toBe('answer')
    await rewind(roomId, 60)
    const state = await step(i, 'answer')
    if (i < 4) expect(state.question.index).toBe(i + 1)
    else expect(state).toMatchObject({ room: { status: 'finished' }, question: null })
  }
})

test('simultaneous and repeated advance calls move one step', async () => {
  const { roomId } = await newGame()
  await call(HOST, 'advance', { roomId, questionIndex: 0, phase: 'question' })
  await Promise.all(Array.from({ length: 8 }, () => call(HOST, 'advance', { roomId, questionIndex: 0, phase: 'answer' })))
  expect((await call(HOST, 'state', { roomId })).state.question.index).toBe(1)
})

test('the name is hidden until the question closes', async () => {
  const { roomId } = await newGame({ mode: 'open' })
  const name = await currentName(roomId)
  await rewind(roomId, 6) // image revealed, still open
  const open = (await call(ANN, 'state', { roomId })).state
  expect(JSON.stringify(open)).not.toContain(name)
  expect(open.question.options).toEqual([])
  const closed = (await call(HOST, 'advance', { roomId, questionIndex: 0, phase: 'question' })).state
  expect(closed.question).toMatchObject({ name, nextImageUrl: expect.stringMatching(/^https:/) })
  const sent = await sql`select payload from realtime.messages where payload->'question'->>'phase' = 'question'`
  expect(sent.length).toBeGreaterThan(0)
  expect(JSON.stringify(sent)).not.toContain(name)
})

test('an answer does not reveal the name while others can still answer', async () => {
  const { roomId } = await newGame({ mode: 'open' })
  const name = await currentName(roomId)
  expect(JSON.stringify(await answer(ANN, roomId, 'wrong'))).not.toContain(name)
  expect(JSON.stringify(await answer(BOB, roomId))).not.toContain(name)
})

test('choices are four different names, including the right one', async () => {
  const { roomId, state } = await newGame()
  expect(new Set(state.question.options).size).toBe(4)
  expect(state.question.options).toContain(await currentName(roomId))
})

test('replay draws from the full pool, resets scores and works with other settings', async () => {
  const { roomId } = await newGame()
  await answer(ANN, roomId)
  const ended = (await call(HOST, 'end', { roomId })).state
  expect(ended.history).toHaveLength(1)
  expect(ended.history[0]).toMatchObject({ winnerName: 'P0', winnerPoints: 5 })

  const { state } = await call(HOST, 'start', { roomId, mode: 'open', generation: 'gen2', questionCount: 20 })
  expect(state.question.total).toBe(20)
  expect(points(state)).toEqual({ Host: 0, P0: 0, P1: 0 })
  const [{ low }] = await sql`select min(p.number) as low from quiz_questions q join quiz_pokemons p on p.id = q.pokemon_id`
  expect(low).toBeGreaterThanOrEqual(152)
  expect((await call(HOST, 'end', { roomId })).state.history).toHaveLength(1)
})

test('a full game of all 251 works', async () => {
  const { state } = await newGame({ generation: 'both', questionCount: 0 })
  expect(state.question.total).toBe(251)
})

test('someone who joins mid-game gets the current question', async () => {
  const { roomId, code } = await newGame()
  const { state } = await call(EVE, 'join', { code: code.toLowerCase(), name: 'Eve' })
  expect(state.question.id).toBe((await call(HOST, 'state', { roomId })).state.question.id)
})

test('players with the same name look different, and rejoining keeps the name and score', async () => {
  const { roomId, code } = await newGame({ players: [ANN] })
  await answer(ANN, roomId)
  await call(EVE, 'join', { code, name: 'P0' })
  await call(ANN, 'leave', { roomId })
  const { state } = await call(ANN, 'join', { code, name: 'P0' })
  expect(state.players.slice(1).map((p) => [p.id, p.name, p.points])).toEqual([[ANN, 'P0', 5], [EVE, 'P0 (2)', 0]])
})

test('distinct names stay within 20 characters', async () => {
  const { state } = await call(HOST, 'create', { name: 'A'.repeat(20) })
  await call(ANN, 'join', { code: state.room.code, name: 'a'.repeat(20) })
  const joined = await call(BOB, 'join', { code: state.room.code, name: '🎉'.repeat(10) })
  const last = await call(EVE, 'join', { code: state.room.code, name: '🎉'.repeat(10) })
  expect(joined.state.players[1].name).toBe('a'.repeat(16) + ' (2)')
  expect(last.state.players[3].name).toBe('🎉'.repeat(10) + ' (2)')
})

test('a TV host is not a player', async () => {
  const { state } = await call(HOST, 'create', { name: null })
  const roomId = state.room.id
  expect(state.players).toEqual([])
  const settings = { roomId, mode: 'choice', generation: 'gen1', questionCount: 5 }
  await refused(call(HOST, 'start', settings), 'no_players')
  await call(ANN, 'join', { code: state.room.code, name: 'Ann' })
  await call(HOST, 'start', settings)
  await refused(answer(HOST, roomId), 'not_allowed')
  expect((await answer(ANN, roomId)).state.question.phase).toBe('answer')
})

test('a room takes 20 players', async () => {
  const { state } = await call(HOST, 'create', { name: 'Host' })
  const join = (n) => call(id(100 + n), 'join', { code: state.room.code, name: `P${n}` })
  const results = await Promise.allSettled(Array.from({ length: 22 }, (_, n) => join(n)))
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(19)
  expect(results.find((r) => r.status === 'rejected').reason.message).toBe('room_full')
})

test('the next player becomes host when the host leaves, and an empty room is deleted', async () => {
  const { roomId } = await newGame({ players: [ANN] })
  await call(HOST, 'leave', { roomId })
  expect((await call(ANN, 'state', { roomId })).state.room.hostId).toBe(ANN)
  await call(ANN, 'leave', { roomId })
  expect(await sql`select 1 from quiz_rooms`).toHaveLength(0)
})

test('outsiders and players cannot use host actions', async () => {
  const { roomId } = await newGame()
  const settings = { roomId, mode: 'open', generation: 'gen1', questionCount: 5 }
  for (const user of [ANN, EVE]) {
    await refused(call(user, 'start', settings), 'not_allowed')
    await refused(call(user, 'end', { roomId }), 'not_allowed')
  }
  for (const action of ['state', 'leave', 'advance', 'reveal']) await refused(call(EVE, action, { roomId }), 'not_allowed')
  await refused(answer(HOST, id(999)), 'room_not_found')
})

test('malformed requests are refused', async () => {
  const { roomId, state } = await newGame()
  const questionId = state.question.id
  const bad = [
    null, [], 'x', {}, { action: 'constructor' }, { action: '__proto__' }, { action: 5 },
    { action: 'create', name: '  ' }, { action: 'create', name: 'x'.repeat(21) }, { action: 'create', name: {} },
    { action: 'join', code: 'ABCDE' }, { action: 'join', name: 'x', code: ['ABCDE'] },
    { action: 'state' }, { action: 'state', roomId: "' or 1=1 --" }, { action: 'state', roomId: { a: 1 } },
    { action: 'answer', roomId, questionId, text: '' }, { action: 'answer', roomId, questionId, text: 'x'.repeat(41) },
    { action: 'answer', roomId, questionId, text: null }, { action: 'answer', roomId, questionId: 1, text: 'x' },
    { action: 'start', roomId, mode: 'x', generation: 'gen1', questionCount: 5 },
    { action: 'start', roomId, mode: 'open', generation: 'toString', questionCount: 5 },
    { action: 'start', roomId, mode: 'open', generation: ['gen1'], questionCount: 5 },
    { action: 'start', roomId, mode: 'open', generation: 'gen1', questionCount: 1e9 },
    { action: 'start', roomId, mode: 'open', generation: 'gen1', questionCount: '5' },
  ]
  for (const body of bad) {
    await expect(handleAction(sql, HOST, body), JSON.stringify(body)).rejects.toMatchObject({ message: 'invalid', status: 400 })
  }
  await refused(call(HOST, 'join', { code: 'ZZZZZ', name: 'x' }), 'room_not_found')
})

test('one user can create 20 rooms an hour', async () => {
  for (let i = 0; i < 20; i++) await call(HOST, 'create', { name: 'Host' })
  await refused(call(HOST, 'create', { name: 'Host' }), 'too_many_rooms')
})

test('old rooms are cleaned up', async () => {
  const { state } = await call(HOST, 'create', { name: 'Host' })
  await sql`update quiz_rooms set created_at = now() - interval '25 hours'`
  await call(ANN, 'create', { name: 'Ann' })
  expect(await sql`select 1 from quiz_rooms where id = ${state.room.id}`).toHaveLength(0)
})

test('clients cannot read game tables or other rooms, or broadcast', async () => {
  const { roomId } = await newGame()
  const as = (userId, query, role = 'authenticated') =>
    sql.begin(async (tx) => {
      await tx`select set_config('test.uid', ${userId}, true), set_config('test.topic', ${'quiz:' + roomId}, true)`
      await tx.unsafe(`set local role ${role}`)
      return tx.unsafe(query)
    })
  for (const table of ['quiz_rooms', 'quiz_questions', 'quiz_answers', 'quiz_players']) {
    await refused(as(ANN, `select * from ${table}`), 'permission denied')
    await refused(as(ANN, `delete from ${table}`), 'permission denied')
    await refused(as(ANN, `select * from ${table}`, 'anon'), 'permission denied')
  }
  expect((await as(ANN, 'select room_id, user_id from quiz_players')).map((r) => r.user_id)).toEqual([ANN])
  expect((await as(ANN, 'select * from realtime.messages')).length).toBeGreaterThan(0)
  expect(await as(EVE, 'select * from realtime.messages')).toHaveLength(0)
  expect(await as(ANN, 'select * from realtime.messages', 'anon')).toHaveLength(0)
  await refused(as(ANN, `insert into realtime.messages (topic, extension) values ('quiz:${roomId}', 'broadcast')`), 'row-level security')
  await call(ANN, 'leave', { roomId })
  expect(await as(ANN, 'select * from realtime.messages')).toHaveLength(0)
})
