import { expect, test } from 'vitest'
import { isAnswerCorrect } from '../supabase/functions/_shared/fuzzyMatch.js'

// Real names that are within two typos of each other
const names = ['Nidoran♀', 'Nidoran♂', 'Nidorina', 'Nidorino', 'Mew', 'Mewtwo', 'Slowbro', 'Slowking', 'Slowpoke',
  'Kabuto', 'Kabutops', 'Hitmonlee', 'Hitmontop', 'Hitmonchan', 'Weedle', 'Seel', 'Seadra', 'Kingdra', 'Golbat', 'Crobat',
  'Wooper', 'Hooh', 'Ho-oh', 'Lugia', "Farfetch'd", 'Mr. Mime', 'Poliwag', 'Poliwhirl', 'Poliwrath', 'Abra', 'Kadabra']

test('one name is never accepted for another, except the two Nidoran', () => {
  const key = (n) => n.toLowerCase().replace(/[^a-z0-9]/g, '')
  for (const a of names) for (const b of names) expect(isAnswerCorrect(a, b, names), `${a} for ${b}`).toBe(key(a) === key(b))
})

test.each([
  ['kadabbra', 'Kadabra', true], ['mr mime', 'Mr. Mime', true], ['farfetchd', "Farfetch'd", true],
  ['meww', 'Mew', false], ['pikachu', 'Kadabra', false], ['  ', 'Mew', false],
])('"%s" for %s is %s', (answer, name, expected) => {
  expect(isAnswerCorrect(answer, name, names)).toBe(expected)
})
