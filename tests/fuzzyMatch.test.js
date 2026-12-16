import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { isAnswerCorrect } from '../supabase/functions/_shared/fuzzyMatch.js'

const names = JSON.parse(readFileSync('tests/pokemonNames.json', 'utf8'))

test('none of the 251 names is accepted for another, except the two Nidoran', () => {
  expect(new Set(names).size).toBe(251)
  const key = (n) => n.toLowerCase().replace(/[^a-z0-9]/g, '')
  const wrong = names.flatMap((a) => names.filter((b) => isAnswerCorrect(a, b, names) !== (key(a) === key(b))).map((b) => `${a} for ${b}`))
  expect(wrong).toEqual([])
})

test.each([
  ['kadabbra', 'Kadabra', true], ['mr mime', 'Mr. Mime', true], ['farfetchd', "Farfetch'd", true],
  ['meww', 'Mew', false], ['pikachu', 'Kadabra', false], ['  ', 'Mew', false],
])('"%s" for %s is %s', (answer, name, expected) => {
  expect(isAnswerCorrect(answer, name, names)).toBe(expected)
})
