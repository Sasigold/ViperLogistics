/**
 * מיקום מוייפר פליט (0246) — הקריאות ל-`fleet-locations`.
 *
 * הכול חי ולא נשמר: מפתחות תחת `['vehicles', 'fleet', …]`, כך שעדכון רכב
 * (קישור/ניתוק) מרענן גם אותם. המיקום החי מתרענן כל 30 שניות כשהמסך פתוח;
 * נסיעות ומסלול של יום שעבר אינם משתנים, ולכן נשמרים בזיכרון דקות ארוכות.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { invokeFunction, supabase } from '../../lib/supabase'
import type { FleetLinkableVehicle, FleetLiveVehicle, FleetRoute, FleetTrips } from '../../types/domain'
import { isNotConfigured } from './fleetLocation'

const FN = 'fleet-locations'
export const LIVE_REFRESH_MS = 30_000

/** "לא מחובר" לא יתוקן בניסיון חוזר — רק שגיאת רשת שווה ניסיון נוסף. */
const retryUnlessConfig = (count: number, error: unknown) => !isNotConfigured(error) && count < 1

/** הרכבים בוייפר פליט שאפשר לקשר אליהם — רק לעורך רכב (`fleet.edit`). */
export function useFleetVehicles(enabled: boolean) {
  return useQuery({
    queryKey: ['vehicles', 'fleet', 'linkable'],
    enabled,
    staleTime: 5 * 60_000,
    retry: retryUnlessConfig,
    queryFn: async () =>
      (await invokeFunction<{ vehicles: FleetLinkableVehicle[] }>(FN, { action: 'fleet_vehicles' })).vehicles,
  })
}

/** מיקום חי. `vehicleIds` null = כל הרכבים המקושרים שמותר לי לראות. */
export function useFleetLive(vehicleIds: string[] | null, enabled = true) {
  const ids = vehicleIds ? [...vehicleIds].sort() : null
  return useQuery({
    queryKey: ['vehicles', 'fleet', 'live', ids],
    enabled: enabled && (ids === null || ids.length > 0),
    refetchInterval: LIVE_REFRESH_MS,
    refetchIntervalInBackground: false,
    retry: retryUnlessConfig,
    queryFn: async () =>
      (await invokeFunction<{ vehicles: FleetLiveVehicle[]; fetched_at: string }>(FN, {
        action: 'live',
        ...(ids ? { vehicle_ids: ids } : {}),
      })).vehicles,
  })
}

/** טווח שהסתיים לא ישתנה; טווח שכולל את עכשיו — מתרענן. */
const rangeStale = (to: string) => (Date.parse(to) < Date.now() ? 30 * 60_000 : 60_000)

export function useFleetTrips(vehicleId: string, range: { from: string; to: string }, enabled = true) {
  return useQuery({
    queryKey: ['vehicles', 'fleet', 'trips', vehicleId, range.from, range.to],
    enabled,
    staleTime: rangeStale(range.to),
    retry: retryUnlessConfig,
    queryFn: () => invokeFunction<FleetTrips>(FN, { action: 'trips', vehicle_id: vehicleId, ...range }),
  })
}

export function useFleetRoute(vehicleId: string, range: { from: string; to: string }, enabled = true) {
  return useQuery({
    queryKey: ['vehicles', 'fleet', 'route', vehicleId, range.from, range.to],
    enabled,
    staleTime: rangeStale(range.to),
    retry: retryUnlessConfig,
    queryFn: () => invokeFunction<FleetRoute>(FN, { action: 'route', vehicle_id: vehicleId, ...range }),
  })
}

/** קישור רכב למכשיר בוייפר פליט, או ניתוק (null). `fleet.edit`, דרך המדיניות של `vehicles`. */
export function useLinkFleetDevice(vehicleId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (deviceId: number | null) => {
      const { error } = await supabase.from('vehicles').update({ fleet_device_id: deviceId }).eq('id', vehicleId)
      if (error) {
        // 23505: האינדקס הייחודי — המכשיר כבר משויך לרכב אחר
        if (error.code === '23505') throw new Error('הרכב הזה בוייפר פליט כבר משויך לרכב אחר ברשימה')
        throw error
      }
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['vehicles'] }),
  })
}
