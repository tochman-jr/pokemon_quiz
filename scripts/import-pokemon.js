/**
 * Imports Pokémon #1-251 into Supabase: reads the list from pokemondb.net, makes each image's
 * white background transparent, uploads it, and saves the row.
 *
 * Usage: npm run import-pokemon             (skips Pokémon that are already imported)
 *        npm run import-pokemon -- --force  (re-imports everything)
 *
 * Needs VITE_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local.
 */

import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import Jimp from 'jimp'

const LAST_NUMBER = 251
const BUCKET = 'pokemon-images'
const TABLE = 'quiz_pokemons'
const FUZZ = 30 // color tolerance for near-white pixels (0-255)
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; PokemonQuizImport/1.0)' }

const decodeEntities = (s) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, '&')

/** Returns one { number, name, slug } per Pokédex number; later rows for a number are alternate forms. */
export function parsePokedex(html, last = LAST_NUMBER) {
  const row = /infocard-cell-data">(\d+)<\/span><\/td>\s*<td class="cell-name"><a class="ent-name" href="\/pokedex\/([a-z0-9-]+)"[^>]*>([^<]+)</g
  const byNumber = new Map()
  for (const [, num, slug, name] of html.matchAll(row)) {
    const number = Number(num)
    if (number >= 1 && number <= last && !byNumber.has(number)) {
      byNumber.set(number, { number, name: decodeEntities(name).trim(), slug })
    }
  }
  return [...byNumber.values()]
}

/** Flood-fills near-white pixels from the four corners with transparency. Returns a PNG buffer. */
export async function removeWhiteBackground(jpg) {
  const image = await Jimp.read(jpg)
  const width = image.getWidth()
  const height = image.getHeight()
  const visited = new Uint8Array(width * height)
  const stack = [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]]

  while (stack.length > 0) {
    const [x, y] = stack.pop()
    if (x < 0 || x >= width || y < 0 || y >= height || visited[y * width + x]) continue
    visited[y * width + x] = 1
    const { r, g, b } = Jimp.intToRGBA(image.getPixelColor(x, y))
    if (Math.min(r, g, b) < 255 - FUZZ) continue
    image.setPixelColor(0x00000000, x, y)
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1])
  }
  return image.getBufferAsync(Jimp.MIME_PNG)
}

async function download(url) {
  const res = await fetch(url, { headers: HEADERS })
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
  return res
}

async function main() {
  const { VITE_SUPABASE_URL: url, SUPABASE_SECRET_KEY: key } = process.env
  if (!url || !key) throw new Error('VITE_SUPABASE_URL or SUPABASE_SECRET_KEY is missing in .env.local')
  const supabase = createClient(url, key, { auth: { persistSession: false } })
  const bucket = supabase.storage.from(BUCKET)

  const { data: existing, error } = await supabase.from(TABLE).select('number, image_url')
  if (error) throw new Error(`Could not read ${TABLE}: ${error.message}`)
  const oldUrls = new Map(existing.map((p) => [p.number, p.image_url]))

  const all = parsePokedex(await (await download('https://pokemondb.net/pokedex/all')).text())
  if (all.length !== LAST_NUMBER) throw new Error(`Expected ${LAST_NUMBER} Pokémon, found ${all.length}. The page may have changed.`)

  const todo = process.argv.includes('--force') ? all : all.filter((p) => !oldUrls.has(p.number))
  console.log(`${todo.length} to import, ${all.length - todo.length} already done`)

  let failed = 0
  for (const { number, name, slug } of todo) {
    // A random file name, so the image address does not give the answer away.
    const file = `${randomUUID()}.png`
    try {
      const jpg = await download(`https://img.pokemondb.net/artwork/large/${slug}.jpg`)
      const png = await removeWhiteBackground(Buffer.from(await jpg.arrayBuffer()))

      const upload = await bucket.upload(file, png, { contentType: 'image/png' })
      if (upload.error) throw upload.error

      const image_url = bucket.getPublicUrl(file).data.publicUrl
      const saved = await supabase.from(TABLE).upsert({ number, name, image_url }, { onConflict: 'number' })
      if (saved.error) {
        await bucket.remove([file])
        throw saved.error
      }

      const oldUrl = oldUrls.get(number)
      if (oldUrl) await bucket.remove([oldUrl.split('/').pop()])
      console.log(`#${number} ${name}`)
    } catch (err) {
      failed++
      console.error(`#${number} ${name} failed: ${err.message}`)
    }
  }

  console.log(`Done: ${todo.length - failed} imported, ${failed} failed`)
  if (failed > 0) process.exitCode = 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message)
    process.exitCode = 1
  })
}
