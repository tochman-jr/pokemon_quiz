import { vi, test, expect, beforeEach, afterEach } from 'vitest'
import { renderHook, act, render, screen, cleanup } from '@testing-library/react'
const h = vi.hoisted(() => {
  const state = { rooms: {}, data: [] }
  const supabase = {
    from: () => ({ select: () => Object.assign(Promise.resolve({ data: state.data, error: null }), { order: () => Promise.resolve({ data: state.data, error: null }) }) }),
    removeChannel: (c) => { const r = state.rooms[c.topic]; if (r) { r.delete(c); c.meta=null; sync(c.topic) } },
    channel: (topic, opts) => {
      const c = { topic, key: opts?.config?.presence?.key, hs: [], meta: null,
        on(t, f, cb) { this.hs.push([t, f.event, cb]); return this },
        subscribe(cb) { (state.rooms[topic] ??= new Set()).add(this); cb?.('SUBSCRIBED'); sync(topic); return this },
        track(m) { this.meta = m; sync(topic); return Promise.resolve('ok') },
        presenceState() { const o = {}; for (const x of state.rooms[topic] ?? []) if (x.meta) (o[x.key] ??= []).push({ ...x.meta }); return o },
        send({ event, payload }) { for (const x of [...state.rooms[topic]]) if (x !== this) x.emit('broadcast', event, { payload: structuredClone(payload) }) },
        emit(t, e, a) { this.hs.filter(q => q[0] === t && q[1] === e).forEach(q => q[2](a)) } }
      return c } }
  const sync = (t) => { for (const x of state.rooms[t] ?? []) x.emit('presence', 'sync') }
  return { state, supabase }
})
vi.mock('../../../src/lib/supabase', () => ({ supabase: h.supabase }))
vi.mock('../../../src/lib/sounds', () => ({ sounds: { correct(){}, wrong(){}, skip(){}, streak(){} } }))
import { useMultiplayer } from '../../../src/hooks/useMultiplayer'
import { useQuiz } from '../../../src/hooks/useQuiz'
import TvHostView from '../../../src/components/multiplayer/TvHostView'
import App from '../../../src/App'
import { MemoryRouter } from 'react-router-dom'
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); h.state.rooms = {}
  h.state.data = Array.from({ length: 251 }, (_, i) => ({ id: i+1, number: i+1, name: `Mon${String.fromCharCode(97+i%26).repeat(4)}${i}`.padEnd(14,'q'), image_url: `http://x/${i+1}.png` })) })
afterEach(() => { cleanup(); vi.useRealTimers() })
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })
async function room(n = 1, count = 5) {
  const host = renderHook(() => useMultiplayer()); await flush()
  await act(async () => { await host.result.current.createRoom('Host') })
  act(() => host.result.current.setQuestionCount(count))
  const ps = []
  for (let i = 0; i < n; i++) { const p = renderHook(() => useMultiplayer()); await flush()
    await act(async () => { await p.result.current.joinRoom('P' + i, host.result.current.roomCode) }); ps.push(p) }
  return { host, ps, code: host.result.current.roomCode }
}
const R = (x) => x.result.current
const answer = (p, t) => act(() => R(p).submitAnswer(t ?? R(p).pokemon.name))
const tick = (ms) => act(() => { vi.advanceTimersByTime(ms) })
const attacker = (code) => { const c = h.supabase.channel('room:' + code, { config: { presence: { key: 'evil' } } }); c.subscribe(); return c }

test('baseline: basic round advances', async () => { const { host, ps } = await room(); act(() => R(host).startGame()); expect(R(ps[0]).pokemon).toEqual(R(host).pokemon); answer(ps[0]); tick(3000); expect(R(host).questionIndex).toBe(1) })
test('1 replay pool limited to the previous question list', async () => { const { host } = await room(); act(() => R(host).startGame()); const first = R(host).allPokemonLength; act(() => R(host).quitGame()); act(() => R(host).setQuestionCount(20)); act(() => R(host).startGame()); console.log('REPLAY pool: asked 20, got', R(host).allPokemonLength, 'first', first) ; expect(R(host).allPokemonLength).toBe(20) })
test('2 replay with other generation', async () => { const { host } = await room(); act(() => R(host).startGame()); act(() => R(host).quitGame()); act(() => { R(host).setGeneration('gen2'); R(host).setGameMode('choice') }); act(() => R(host).startGame()); expect(R(host).pokemon).toBeTruthy() })
test('3 scores reset on replay', async () => { const { host, ps } = await room(); act(() => R(host).startGame()); answer(ps[0]); act(() => R(host).quitGame()); act(() => R(host).startGame()); expect(R(ps[0]).myScore.points).toBe(0) })
test('4 late joiner sees the same pokemon', async () => { const { host, code } = await room(); act(() => R(host).startGame()); const p = renderHook(() => useMultiplayer()); await flush(); await act(async () => { await R(p).joinRoom('Late', code) }); act(() => R(host).skipQuestion()); expect(R(p).pokemon.id).toBe(R(host).pokemon.id) })
test('5 first correct stays first', async () => { const { host, ps } = await room(2); act(() => R(host).startGame()); answer(ps[0]); answer(ps[1]); expect(R(host).firstCorrect).toBe('P0') })
test('6 host own correct answer is in host history', async () => { const { host } = await room(); act(() => R(host).startGame()); answer(host); act(() => R(host).quitGame()); expect(R(host).gameHistory[0].winnerName).toBe('Host') })
test('7 all wrong advances', async () => { const { host, ps } = await room(); act(() => R(host).startGame()); answer(ps[0], 'zzz'); answer(host, 'zzz'); tick(60000); expect(R(host).questionIndex).toBe(1) })
test('8 score matches after presence-then-broadcast', async () => { const { host, ps } = await room(); act(() => R(host).startGame()); answer(ps[0]); expect(R(host).players.find(p => p.name === 'P0').points).toBe(R(ps[0]).myScore.points) })
test('9 late correct answer after skip does not skip next', async () => { const { host, code } = await room(); act(() => R(host).startGame()); const a = attacker(code); act(() => R(host).skipQuestion()); act(() => a.send({ event: 'correct_answer', payload: { name: 'P0', points: 3, phase: 'image' } })); tick(3000); expect(R(host).questionIndex).toBe(1) })
test('10 cap of 20 enforced', async () => { const { host } = await room(22); expect(R(host).players.length).toBeLessThanOrEqual(20) })
test('11 outsider cannot end the game', async () => { const { host, code } = await room(); act(() => R(host).startGame()); act(() => attacker(code).send({ event: 'game_over', payload: {} })); expect(R(host).screen).toBe('game') })
test('12 outsider cannot forge score', async () => { const { host, code } = await room(); act(() => R(host).startGame()); act(() => attacker(code).send({ event: 'correct_answer', payload: { name: 'P0', points: 99999, phase: 'image' } })); expect(R(host).players.find(p => p.name === 'P0').points).toBeLessThan(6) })
test('13 outsider cannot push image url', async () => { const { ps, code } = await room(); act(() => attacker(code).send({ event: 'question', payload: { index: 0, gameList: [{ id: 1, number: 1, name: 'x', image_url: 'https://evil.example/t.png' }] } })); expect(R(ps[0]).pokemon?.image_url).not.toBe('https://evil.example/t.png') })
test('14 TV lobby survives malformed presence', async () => { render(<TvHostView />); await flush(); act(() => screen.getByRole('button',{name:/CREATE ROOM/}).click()); for (let i=0;i<40;i++) await act(async()=>{vi.advanceTimersByTime(100)}); console.log('LOBBY SHOWN', !!screen.queryByText(/JOIN THIS GAME/)); const t = Object.keys(h.state.rooms)[0]; const a = attacker(t.slice(5)); let err; const s = vi.spyOn(console, 'error').mockImplementation(() => {}); try { act(() => { a.track({ foo: 1 }) }) } catch (e) { err = e }; s.mockRestore(); console.log('TV ERR', err?.message, '| body still rendered:', document.body.textContent.length>0); expect(err).toBeUndefined() })
test('15 solo: exit+restart within 2s keeps first pokemon', async () => { const q = renderHook(() => useQuiz()); await flush(); act(() => R(q).startGame()); answer(q); act(() => R(q).exitGame()); act(() => R(q).startNewRound()); const id = R(q).pokemon.id; tick(2000); expect(R(q).pokemon.id).toBe(id) })
test('16 solo: last question feedback is visible before summary', async () => { const q = renderHook(() => useQuiz()); await flush(); act(() => R(q).setQuestionCount(1)); act(() => R(q).startGame()); answer(q); expect(R(q).roundComplete).toBe(false) })
test('17 duplicate names are distinguishable', async () => { const { host, code } = await room(); const p = renderHook(() => useMultiplayer()); await flush(); await act(async () => { await R(p).joinRoom('P0', code) }); const n = R(host).players.map(x => x.name); expect(new Set(n).size).toBe(n.length) })
test('18 player history clean on replay', async () => { const { host, ps } = await room(); act(() => R(host).startGame()); act(() => R(host).quitGame()); act(() => R(host).startGame()); act(() => R(host).quitGame()); expect(R(ps[0]).gameHistory.length).toBe(R(host).gameHistory.length) })
test('19 Menu then Multiplayer returns to a fresh home', async () => { HTMLMediaElement.prototype.play = () => Promise.resolve(); window.history.replaceState({}, '', '/?join=ABCDE'); render(<MemoryRouter><App /></MemoryRouter>); await flush(); const inp = screen.getAllByRole('textbox'); const { fireEvent } = await import('@testing-library/react'); fireEvent.change(inp[0], { target: { value: 'Bob' } }); act(() => screen.getByRole('button', { name: 'JOIN ROOM' }).click()); await flush(); act(() => attacker('ABCDE').send({ event: 'game_over', payload: {} })); await act(async()=>{vi.advanceTimersByTime(2000)}); act(() => screen.getByRole('button', { name: /Menu/ }).click()); await act(async()=>{vi.advanceTimersByTime(2000)}); act(() => screen.getByRole('button', { name: /MULTIPLAYER/ }).click()); await act(async()=>{vi.advanceTimersByTime(2000)}); expect(screen.queryByRole('button', { name: /CREATE ROOM/ })).not.toBeNull() })
