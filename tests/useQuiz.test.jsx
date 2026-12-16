import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'

const data = Array.from({ length: 251 }, (_, i) => ({
  id: i + 1, number: i + 1, name: `Mon${String.fromCharCode(97 + (i % 26)).repeat(5)}${i}`, image_url: `https://x.test/${i}.png`,
}))
vi.mock('../src/lib/supabase', () => ({
  supabase: { from: () => ({ select: () => ({ order: () => Promise.resolve({ data, error: null }) }) }) },
}))
vi.mock('../src/lib/sounds', () => ({ sounds: { correct() {}, wrong() {}, skip() {}, streak() {} } }))
import { useQuiz } from '../src/hooks/useQuiz'

beforeEach(() => { vi.useFakeTimers(); localStorage.clear() })
afterEach(() => { cleanup(); vi.useRealTimers() })

async function solo(count) {
  const { result } = renderHook(() => useQuiz())
  await act(async () => {})
  act(() => result.current.setQuestionCount(count))
  act(() => result.current.startGame())
  return result
}
const answer = (q, text) => act(() => q.current.submitAnswer(text ?? q.current.pokemon.name))
const tick = (ms = 2000) => act(() => { vi.advanceTimersByTime(ms) })

test('the last answer gets feedback before the summary', async () => {
  const q = await solo(1)
  answer(q)
  expect(q.current).toMatchObject({ feedback: 'correct3', roundComplete: false })
  tick()
  expect(q.current.roundComplete).toBe(true)
})

test('leaving and restarting does not skip a question', async () => {
  const q = await solo(10)
  answer(q)
  act(() => q.current.exitGame())
  act(() => q.current.startGame())
  const { id } = q.current.pokemon
  tick(5000)
  expect(q.current.pokemon.id).toBe(id)
  expect(q.current).toMatchObject({ feedback: null, score: { points: 0, correct: 0, total: 0 } })
})

test('a round has the chosen number of questions', async () => {
  const q = await solo(10)
  const seen = new Set()
  for (let i = 0; i < 10; i++) {
    expect(q.current.roundComplete).toBe(false)
    seen.add(q.current.pokemon.id)
    answer(q)
    tick()
  }
  expect(seen.size).toBe(10)
  expect(q.current).toMatchObject({ roundComplete: true, score: { points: 30, correct: 10, total: 10 } })
})

test('equalling the best score is not a new best', async () => {
  const q = await solo(1)
  answer(q)
  tick()
  expect(q.current.isNewBest).toBe(true)
  act(() => q.current.startNewRound())
  answer(q)
  tick()
  expect(q.current).toMatchObject({ roundComplete: true, isNewBest: false })
})
