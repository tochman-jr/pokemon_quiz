import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, renderHook, screen, waitFor } from '@testing-library/react'

const db = vi.hoisted(() => ({ result: null, tables: [] }))
vi.mock('../src/lib/supabase', () => ({
  supabase: {
    from: (table) => {
      db.tables.push(table)
      return { select: () => ({ order: () => Promise.resolve(db.result) }) }
    },
  },
}))

import TvHostView from '../src/components/multiplayer/TvHostView'
import { useQuiz } from '../src/hooks/useQuiz'

const pokemon = [{ id: 1, number: 1, name: 'Bulbasaur', image_url: 'https://x.test/1.png' }]

afterEach(() => {
  cleanup()
  db.tables = []
})

test('solo loads a question from the quiz table', async () => {
  db.result = { data: pokemon, error: null }
  const { result } = renderHook(() => useQuiz())
  await waitFor(() => expect(result.current.pokemon?.name).toBe('Bulbasaur'))
  expect(result.current.error).toBeNull()
  expect(db.tables).toEqual(['quiz_pokemons'])
})

test.each([
  ['the request fails', { data: null, error: { message: 'offline' } }],
  ['there is no content', { data: [], error: null }],
])('solo and the party screen report it when %s', async (_, result) => {
  db.result = result
  const solo = renderHook(() => useQuiz())
  await waitFor(() => expect(solo.result.current.error).toBeTruthy())

  render(<TvHostView />)
  expect((await screen.findByRole('alert')).textContent).toMatch(/could not load/i)
})
