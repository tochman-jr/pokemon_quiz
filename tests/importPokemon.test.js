// @vitest-environment node
import { expect, test } from 'vitest'
import Jimp from 'jimp'
import { parsePokedex, removeWhiteBackground } from '../scripts/import-pokemon.js'

const row = (number, slug, name) =>
  `<span class="infocard-cell-data">${number}</span></td> <td class="cell-name"><a class="ent-name" href="/pokedex/${slug}" title="x">${name}</a>`

test('reads names and image slugs, once per number, within range', () => {
  const html = [
    row('0003', 'venusaur', 'Venusaur'),
    row('0003', 'venusaur', 'Venusaur'),
    row('0029', 'nidoran-f', 'Nidoran&#x2640;'),
    row('0083', 'farfetchd', 'Farfetch&#39;d'),
    row('0252', 'treecko', 'Treecko'),
  ].join('\n')

  expect(parsePokedex(html)).toEqual([
    { number: 3, name: 'Venusaur', slug: 'venusaur' },
    { number: 29, name: 'Nidoran♀', slug: 'nidoran-f' },
    { number: 83, name: "Farfetch'd", slug: 'farfetchd' },
  ])
})

test('clears the white background but keeps the subject and white inside it', async () => {
  const image = new Jimp(9, 9, 0xffffffff)
  for (let x = 2; x <= 6; x++) for (let y = 2; y <= 6; y++) image.setPixelColor(0xff0000ff, x, y)
  image.setPixelColor(0xffffffff, 4, 4)

  const result = await Jimp.read(await removeWhiteBackground(await image.getBufferAsync(Jimp.MIME_PNG)))

  expect(Jimp.intToRGBA(result.getPixelColor(0, 0)).a).toBe(0)
  expect(Jimp.intToRGBA(result.getPixelColor(2, 2)).a).toBe(255)
  expect(Jimp.intToRGBA(result.getPixelColor(4, 4)).a).toBe(255)
})
