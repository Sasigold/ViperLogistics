// fleet-locations — where our vehicles are, read live from viper fleet (migration 0246) and stored
// nowhere.
//
// viper fleet (repo traccar-web) keeps the positions in Traccar and answers through its public API
// (`/v1/locations/*`) to a key with the `locations` scope. That API applies the fleet's privacy
// rules — no place outside working hours or while the driver's private switch is on — and records
// every look in its view log, with the name we send in `X-Actor`. This function adds nothing to
// those rules and takes nothing away: it holds the key, asks only about devices our database says
// the caller may ask about, and passes the answer through.
//
// Authorisation, both halves from the database, never re-derived here:
//   • **locations** (`live`, `route`, `trips`) — `fleet_location_targets` read as the caller: it
//     requires `fleet.location_view` and returns only live vehicles linked to a fleet device. The
//     browser names our vehicles, never a device ID, so it cannot ask about a device we did not link;
//   • **the fleet's vehicle list** (`fleet_vehicles`, for linking in the vehicle form) —
//     `fleet.edit`, asked of `get_my_permissions` as `viperflow-spec` asks.
//
// Secrets (Edge Function secrets — on the VPS, the `functions` service's environment):
//   VIPER_FLEET_API_URL  viper fleet's address (the host, `…/functions/v1/public-api` or `…/v1`)
//   VIPER_FLEET_API_KEY  vf_… with the `read` and `locations` scopes (created in viper fleet:
//                        צי → חיבורים → מפתחות API, "גם מיקומי רכבים")
// Without them this function answers 503 and the screens say the fleet is not connected.
//
// Deploy normally — JWT verification stays ON: every caller is a person with a session.

import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  type FleetLiveRow,
  type FleetTarget,
  type FleetVehicleRow,
  MAX_FLEET_PAGES,
  actorHeader,
  fleetApiBase,
  fleetErrorMessage,
  linkableVehicles,
  liveByVehicle,
  locationsPath,
  parseFleetRequest,
} from '../_shared/fleet.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const TIMEOUT_MS = 20_000

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })
}

class FleetError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

async function fleetGet(base: string, path: string, key: string, actor: string): Promise<unknown> {
  let res: Response
  try {
    res = await fetch(`${base}${path}`, {
      headers: {
        'X-API-Key': key,
        'X-Actor': actor,
        Accept: 'application/json',
        'User-Agent': 'ViperLogistics-Fleet/1.0',
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new FleetError(fleetErrorMessage(0), 502)
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null
    console.warn(`[fleet-locations] ${path.split('?')[0]} → ${res.status} ${body?.error?.code ?? ''}`)
    throw new FleetError(fleetErrorMessage(res.status, body?.error?.code), res.status === 404 ? 404 : 502)
  }
  return await res.json()
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  const parsed = parseFleetRequest(await req.json().catch(() => ({})))
  if ('error' in parsed) return json({ error: parsed.error }, 400)

  // ── who is asking ───────────────────────────────────────────────────────
  const authHeader = req.headers.get('Authorization') ?? ''
  if (!authHeader) return json({ error: 'לא מחובר' }, 401)
  const asUser = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  })
  const { data: me, error: meErr } = await asUser.rpc('get_my_permissions')
  if (meErr || !me) return json({ error: 'לא מחובר' }, 401)
  const caller = me.profile as { is_admin: boolean; full_name: string | null }
  const caps = (me.capabilities ?? {}) as Record<string, boolean>
  const actor = actorHeader(caller.full_name)

  const base = fleetApiBase(Deno.env.get('VIPER_FLEET_API_URL') ?? '')
  const key = Deno.env.get('VIPER_FLEET_API_KEY') ?? ''

  try {
    // ── the fleet's vehicles, for linking ─────────────────────────────────
    if (parsed.action === 'fleet_vehicles') {
      if (!caller.is_admin && caps['fleet.edit'] !== true) {
        return json({ error: 'אין לך הרשאה לקשר רכב לאיתור' }, 403)
      }
      if (!base || !key) return json({ error: 'וייפר פליט אינו מחובר', code: 'not_configured' }, 503)
      const rows: FleetVehicleRow[] = []
      let cursor: string | null = null
      for (let page = 0; page < MAX_FLEET_PAGES; page++) {
        const q = new URLSearchParams({ limit: '1000' })
        if (cursor) q.set('cursor', cursor)
        const answer = (await fleetGet(base, `/vehicles?${q}`, key, actor)) as {
          data?: FleetVehicleRow[]
          next_cursor?: string | null
        }
        rows.push(...(answer.data ?? []))
        cursor = answer.next_cursor ?? null
        if (!cursor) break
      }
      return json({ vehicles: linkableVehicles(rows) })
    }

    // ── locations: only what our database says this person may ask about ─
    const ids = parsed.action === 'live' ? parsed.vehicleIds : [parsed.vehicleId]
    const { data: targetRows, error: tErr } = await asUser.rpc('fleet_location_targets', {
      p_vehicle_ids: ids,
    })
    if (tErr) {
      const denied = tErr.code === '42501'
      return json({ error: denied ? 'אין לך הרשאה לצפות במיקום רכבים' : tErr.message }, denied ? 403 : 400)
    }
    const targets = (targetRows ?? []) as FleetTarget[]

    if (parsed.action === 'live') {
      if (!targets.length) return json({ vehicles: [], fetched_at: new Date().toISOString() })
      if (!base || !key) return json({ error: 'וייפר פליט אינו מחובר', code: 'not_configured' }, 503)
      const devices = targets.map((t) => t.fleet_device_id)
      const answer = (await fleetGet(base, locationsPath('live', devices), key, actor)) as { data?: FleetLiveRow[] }
      return json({ vehicles: liveByVehicle(targets, answer.data ?? []), fetched_at: new Date().toISOString() })
    }

    const target = targets[0]
    if (!target) return json({ error: 'הרכב אינו מקושר לאיתור' }, 404)
    if (!base || !key) return json({ error: 'וייפר פליט אינו מחובר', code: 'not_configured' }, 503)
    const answer = (await fleetGet(
      base,
      locationsPath(parsed.action, [target.fleet_device_id], { from: parsed.from, to: parsed.to }),
      key,
      actor,
    )) as { data?: Record<string, unknown> }
    // The fleet's own vehicle id, name and plate are its business; ours are the ones the screen knows.
    const { vehicle_id: _fleetVehicle, name: _n, plate_number: _p, ...rest } = answer.data ?? {}
    return json({ vehicle_id: target.vehicle_id, ...rest })
  } catch (e) {
    if (e instanceof FleetError) return json({ error: e.message }, e.status)
    console.error('[fleet-locations]', e)
    return json({ error: 'וייפר פליט לא ענה — נסו שוב' }, 502)
  }
})
