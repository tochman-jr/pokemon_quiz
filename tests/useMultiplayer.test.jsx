import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

// The server's rules are tested in game.test.js. This checks what the client does with its answers.
const h = vi.hoisted(() => ({ calls: [], replies: {}, channels: [], removed: 0, session: null }))
vi.mock('../src/lib/supabase', () => ({
  supabase: {
    from: () => ({ select: () => Object.assign(Promise.resolve({ data: [] }), { order: async () => ({ data: [], error: null }) }) }),
    auth: {
      getSession: async () => ({ data: { session: h.session } }),
      signInAnonymously: async () => ({ data: { user: { id: 'me' } }, error: null }),
    },
    realtime: { setAuth: async () => {} },
    functions: {
      invoke: async (name, { body }) => {
        h.calls.push(body)
        const reply = h.replies[body.action]
        if (typeof reply === 'string') return { data: null, error: { context: { json: async () => ({ error: reply }) } } }
        return { data: structuredClone(reply ?? {}), error: null }
      },
    },
    channel: (topic, options) => {
      const c = { topic, options, on: (_t, _f, cb) => ((c.emit = (payload) => act(() => cb({ payload }))), c), subscribe: (cb) => ((c.status = cb), c) }
      h.channels.push(c)
      return c
    },
    removeChannel: () => { h.removed++ },
  },
}))
vi.mock('../src/lib/sounds', () => ({ sounds: { correct() {}, wrong() {} } }))
import App from '../src/App'
import TvHostView from '../src/components/multiplayer/TvHostView'
import { useMultiplayer } from '../src/hooks/useMultiplayer'

const iso = (ms) => new Date(Date.now() + ms).toISOString()
const game = (version, { status = 'lobby', hostId = 'me', question = null, players, history = [], skew = 0 } = {}) => ({
  version, serverTime: iso(skew), history, question,
  room: { id: 'room1', code: 'ABCDE', hostId, status, mode: 'open' },
  players: players ?? [{ id: 'me', name: 'Sam', points: 0, correct: 0, total: 0, answered: false }],
})
const question = (over = {}, skew = 0) => ({
  id: 'q1', index: 0, total: 5, phase: 'question', imageUrl: 'https://x.test/1.png', options: [],
  revealsAt: iso(5000 + skew), closesAt: iso(30000 + skew), nextAt: null, winnerName: null, ...over,
})
const asked = (action) => h.calls.filter((c) => c.action === action)
// Small steps, so screen transitions can render between them
const tick = async (ms) => {
  for (let left = ms; left > 0; left -= 100) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(left, 100)) })
}

beforeAll(() => { vi.useFakeTimers() }) // one clock for all tests: the animation loop does not survive a new one
afterAll(() => { vi.useRealTimers() })
beforeEach(() => {
  HTMLMediaElement.prototype.play = () => Promise.resolve()
  Object.assign(h, { calls: [], channels: [], removed: 0, session: null, replies: { create: { state: game(1) }, join: { state: game(1, { hostId: 'x' }) } } })
})
afterEach(cleanup)

async function inRoom(action = 'create') {
  const { result } = renderHook(() => useMultiplayer())
  await act(async () => { await (action === 'create' ? result.current.createRoom('Sam') : result.current.joinRoom('Sam', 'ABCDE')) })
  return result
}

test('creating a room signs in and listens on its private channel', async () => {
  const m = await inRoom()
  expect(m.current).toMatchObject({ screen: 'lobby', isHost: true, roomCode: 'ABCDE', error: null })
  expect(h.channels[0]).toMatchObject({ topic: 'quiz:room1', options: { config: { private: true } } })
})

test('older updates are ignored', async () => {
  const m = await inRoom()
  h.channels[0].emit(game(5, { status: 'playing', question: question() }))
  h.channels[0].emit(game(4))
  expect(m.current.screen).toBe('game')
})

test('the countdown follows the server clock, not the device clock', async () => {
  const m = await inRoom()
  const skew = 3_600_000
  h.channels[0].emit(game(2, { status: 'playing', question: question({}, skew), skew }))
  expect(m.current).toMatchObject({ phase: 'silhouette', silhouetteCountdown: 5 })
  await tick(5100)
  expect(m.current.phase).toBe('image')
})

test.each([['create', 100], ['join', 2100]])('after %s, the client asks to move on once time is up, and again if needed', async (action, wait) => {
  await inRoom(action)
  h.channels[0].emit(game(2, { hostId: action === 'create' ? 'me' : 'x', status: 'playing', question: question() }))
  h.replies.advance = 'offline'
  await tick(29_900)
  expect(asked('advance')).toHaveLength(0)
  await tick(100 + wait)
  expect(asked('advance')).toEqual([{ action: 'advance', roomId: 'room1', questionIndex: 0, phase: 'question' }])
  await tick(3100)
  expect(asked('advance')).toHaveLength(2)
})

test('an answer is sent once, and its result is shown', async () => {
  const m = await inRoom()
  h.channels[0].emit(game(2, { status: 'playing', question: question() }))
  h.replies.answer = { state: game(3, { status: 'playing', question: question() }), result: { isCorrect: true, points: 5 } }
  await act(async () => { m.current.submitAnswer('mew') })
  await act(async () => { m.current.submitAnswer('mew') })
  expect(asked('answer')).toHaveLength(1)
  expect(m.current).toMatchObject({ answered: true, feedback: 'correct5', pokemon: { name: undefined } })
  h.channels[0].emit(game(4, { status: 'playing', question: question({ id: 'q2', index: 1 }) }))
  expect(m.current).toMatchObject({ answered: false, feedback: null, answer: '', pokemon: { name: undefined } })
})

test('an answer that did not arrive can be sent again', async () => {
  const m = await inRoom()
  h.channels[0].emit(game(2, { status: 'playing', question: question() }))
  h.replies.answer = 'server_error'
  await act(async () => { m.current.submitAnswer('mew') })
  expect(m.current.answered).toBe(false)
  expect(m.current.error).toMatch(/could not reach/i)
})

test('reconnecting fetches missed updates', async () => {
  const m = await inRoom()
  h.replies.state = { state: game(9, { status: 'finished' }) }
  await act(async () => { h.channels[0].status('SUBSCRIBED') })
  expect(m.current.screen).toBe('results')
})

test('a lost live connection is shown until it is back, but not after leaving', async () => {
  const m = await inRoom()
  act(() => h.channels[0].status('CHANNEL_ERROR'))
  expect(m.current.error).toMatch(/reconnect/i)
  h.replies.state = { state: game(2) }
  await act(async () => { h.channels[0].status('SUBSCRIBED') })
  expect(m.current.error).toBeNull()
  act(() => m.current.leaveRoom())
  act(() => h.channels[0].status('CLOSED'))
  expect(m.current.error).toBeNull()
})

test('wrong codes and full rooms are explained', async () => {
  h.replies.join = 'room_not_found'
  const m = await inRoom('join')
  expect(m.current).toMatchObject({ screen: 'home', error: expect.stringMatching(/no room/i) })
  h.replies.join = 'room_full'
  await act(async () => { await m.current.joinRoom('Sam', 'ABCDE') })
  expect(m.current.error).toMatch(/full/i)
})

test('leaving from the results gives a fresh start', async () => {
  window.history.replaceState({}, '', '/?join=ABCDE')
  h.replies.join = { state: game(1, { hostId: 'x', status: 'finished', history: [{ name: 'Mew', imageUrl: 'https://x.test/1.png', winnerName: 'Sam', winnerPoints: 5 }] }) }
  render(<MemoryRouter><App /></MemoryRouter>)
  await tick(500)
  fireEvent.change(screen.getByPlaceholderText('Ash Ketchum'), { target: { value: 'Sam' } })
  fireEvent.click(screen.getByRole('button', { name: 'JOIN ROOM' }))
  await tick(2000)
  fireEvent.click(screen.getByRole('button', { name: /Rounds \(1\)/ }))
  screen.getByText('Mew')
  fireEvent.click(screen.getByRole('button', { name: /Menu/ }))
  await tick(2000)
  expect(asked('leave')).toHaveLength(1)
  expect(h.removed).toBe(1)
  fireEvent.click(screen.getByRole('button', { name: /WITH FRIENDS/ }))
  await tick(2000)
  screen.getByRole('button', { name: /CREATE ROOM/ })
})

test('the party screen plays through, without showing the name early', async () => {
  const players = [{ id: 'a', name: 'Sam', points: 3, correct: 1, total: 1, answered: true }, { id: 'b', name: 'Sam', points: 0, correct: 0, total: 0, answered: false }]
  h.replies.create = { state: game(1, { players: [] }) }
  render(<MemoryRouter><TvHostView /></MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: /CREATE ROOM/ }))
  await tick(2000)
  h.channels[0].emit(game(2, { players }))
  fireEvent.click(screen.getByRole('button', { name: 'Gen 2' }))
  h.replies.start = { state: game(3, { players, status: 'playing', question: question() }) }
  fireEvent.click(screen.getByRole('button', { name: /START GAME/ }))
  await tick(2000)
  expect(asked('start')[0]).toMatchObject({ generation: 'gen2', questionCount: 10, mode: 'open' })
  screen.getByText('1 / 5')
  await tick(4000) // image revealed
  screen.getByAltText('Unnamed Pokémon')
  h.channels[0].emit(game(4, { players, status: 'playing', question: question({ phase: 'answer', name: 'Mew', number: 151, nextAt: iso(2500) }) }))
  await tick(500)
  screen.getByText('MEW')
})

test('party mode opens from the start page, and Back returns', async () => {
  render(<MemoryRouter><App /></MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: /PARTY MODE/ }))
  await tick(500)
  fireEvent.click(screen.getByRole('link', { name: /Back/ }))
  await tick(500)
  screen.getByRole('button', { name: /SOLO/ })
})
