// fleet-departure-sweep — did the driver's vehicle leave before the shift? (migration 0247)
//
// Run every 5 minutes by pg_cron (`fleet-departure-5min` → `app.fleet_departure_kick()` → pg_net),
// with the header `x-sweep-secret`. Each run:
//   1. `fleet_departure_due()` — which drivers need a check now: the regular driver of a live
//      vehicle linked to viper fleet, whose shift (warehouse or field start, as marked for them)
//      starts within the configured minutes; plus those already alerted, still being followed.
//   2. viper fleet `/v1/locations/movement` — moved / not moved since the configured point before
//      the shift, and when. Yes/no only: no coordinates come back and none are stored.
//   3. `fleet_departure_report(results)` — records each check once and notifies the system admins
//      (in-app + push): "the vehicle hasn't left yet", and later "on the way" if it moves. It is
//      called even with no results, so follow-ups close two hours after the shift starts.
//
// All rules (who, when, wording, once-only) live in the database and are tested in suite 90. A
// question that fails on the way is not reported: the next run asks again, and nothing is recorded
// as "did not move" for a vehicle we could not ask about.
//
// The fleet logs every movement question in its view log as "ViperLogistics (התראת יציאה)".
//
// Secrets (the `functions` service's environment on the VPS):
//   FLEET_DEPARTURE_SECRET  must match the `x-sweep-secret` the database sends (Vault
//                           `fleet_departure_secret`)
//   VIPER_FLEET_API_URL, VIPER_FLEET_API_KEY  the same as `fleet-locations`
//
// Deploy WITHOUT JWT verification: the caller is pg_net, not a person. On the VPS add
// `fleet-departure-sweep` to the NO_JWT list in `main/index.ts`. The secret is the gate.

import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  type DepartureCheck,
  type FleetMovementRow,
  departureResults,
  fleetApiBase,
  movementBatches,
  movementKey,
  movementPath,
} from '../_shared/fleet.ts'

const TIMEOUT_MS = 20_000
const ACTOR = encodeURIComponent('ViperLogistics (התראת יציאה)')

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  const secret = Deno.env.get('FLEET_DEPARTURE_SECRET') ?? ''
  if (!secret) return json({ error: 'sweep secret not configured' }, 503)
  if (req.headers.get('x-sweep-secret') !== secret) return json({ error: 'forbidden' }, 403)

  const base = fleetApiBase(Deno.env.get('VIPER_FLEET_API_URL') ?? '')
  const key = Deno.env.get('VIPER_FLEET_API_KEY') ?? ''
  if (!base || !key) return json({ error: 'fleet not configured', code: 'not_configured' }, 503)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  const { data: due, error: dueErr } = await admin.rpc('fleet_departure_due')
  if (dueErr) return json({ error: dueErr.message }, 500)
  const settings = (due?.settings ?? {}) as { enabled?: boolean; min_meters?: number }
  const checks = (due?.checks ?? []) as DepartureCheck[]

  const answers = new Map<string, FleetMovementRow>()
  let failed = 0
  for (const batch of movementBatches(checks)) {
    try {
      const res = await fetch(`${base}${movementPath(batch.deviceIds, batch.since, settings.min_meters ?? 300)}`, {
        headers: {
          'X-API-Key': key,
          'X-Actor': ACTOR,
          Accept: 'application/json',
          'User-Agent': 'ViperLogistics-Fleet/1.0',
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null
        console.warn(`[fleet-departure-sweep] movement → ${res.status} ${body?.error?.code ?? ''}`)
        failed += batch.deviceIds.length
        continue
      }
      const body = (await res.json()) as { data?: FleetMovementRow[] }
      for (const row of body.data ?? []) answers.set(movementKey(batch.since, row.traccar_device_id), row)
    } catch (e) {
      console.warn(`[fleet-departure-sweep] movement failed: ${e instanceof Error ? e.message : e}`)
      failed += batch.deviceIds.length
    }
  }

  const results = departureResults(checks, answers)
  const { data: report, error: repErr } = await admin.rpc('fleet_departure_report', { p_results: results })
  if (repErr) return json({ error: repErr.message }, 500)

  return json({ enabled: !!settings.enabled, checks: checks.length, answered: results.length, failed, ...report })
})
