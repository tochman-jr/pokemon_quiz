import postgres from 'npm:postgres@3.4.7'
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@6.1.0'
import { corsHeaders } from 'npm:@supabase/supabase-js@2.98.0/cors'
import { GameError, handleAction } from '../_shared/game.js'

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 3, idle_timeout: 20, prepare: false })

const issuer = Deno.env.get('SUPABASE_URL') + '/auth/v1'
const signingKeys = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks.json'))

/** The player's id from a session token signed by this project, or null. API keys are not sessions. */
async function userIdFrom(req: Request): Promise<string | null> {
  const token = req.headers.get('Authorization')?.replace(/^Bearer /i, '')
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, signingKeys, { issuer, audience: 'authenticated' })
    return payload.sub ?? null
  } catch {
    return null
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: corsHeaders })

  const userId = await userIdFrom(req)
  if (!userId) return reply({ error: 'not_signed_in' }, 401)

  try {
    return reply(await handleAction(sql, userId, await req.json().catch(() => null)))
  } catch (err) {
    if (err instanceof GameError) return reply({ error: err.message }, err.status)
    console.error(err)
    return reply({ error: 'server_error' }, 500)
  }
})
