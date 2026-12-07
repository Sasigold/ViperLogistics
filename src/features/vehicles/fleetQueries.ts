/**
 * מיקום מוייפר פליט (0246) — הקריאות ל-`fleet-locations`.
 *
 * הכול חי ולא נשמר: מפתחות תחת `['vehicles', 'fleet', …]`, כך שעדכון רכב
 * (קישור/ניתוק) מרענן גם אותם. המיקום החי מתרענן כל 30 שניות כשהמסך פתוח;
 * נסיעות ומסלול של יום שעבר אינם משתנים, ולכן נשמרים בזיכרון דקות ארוכות.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { invokeFunction, supabase } from '../../lib/supabase'
import type {
  FleetDepartureCheck,
  FleetDepartureSettings,
  FleetLinkableVehicle,
  FleetLiveVehicle,
  FleetLocationTarget,
  FleetRoute,
  FleetTrips,
} from '../../types/domain'
import { DEPARTURE_DEFAULTS, isNotConfigured } from './fleetLocation'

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

/**
 * הרכבים המקושרים שמותר לי לראות, ומי הנהג הקבוע של כל אחד — מהמסד שלנו
 * בלבד, בלי לשאול את וייפר פליט. הלו״ז מצייר מזה את סימן הרכב; המיקום עצמו
 * נשאל רק כשלוחצים עליו, כדי שיומן הצפייה של הצי ירשום צפייה ולא רענון.
 */
export function useFleetTargets(enabled: boolean) {
  return useQuery({
    queryKey: ['vehicles', 'fleet', 'targets'],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('fleet_location_targets')
      if (error) throw error
      return (data ?? []) as FleetLocationTarget[]
    },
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

/* ── התראת היציאה לפני משמרת (0247) ─────────────────────────────────────── */

const DEPARTURE_KEY = ['vehicles', 'fleet', 'departure'] as const

/** ההגדרות — `app_settings` קריא לכל מחובר; כתיבה רק דרך ה-RPC. */
export function useFleetDepartureSettings(enabled = true) {
  return useQuery({
    queryKey: [...DEPARTURE_KEY, 'settings'],
    enabled,
    queryFn: async (): Promise<FleetDepartureSettings> => {
      const { data, error } = await supabase
        .from('app_settings')
        .select('value')
        .eq('key', 'fleet.departure_alert')
        .maybeSingle()
      if (error) throw error
      return { ...DEPARTURE_DEFAULTS, ...((data?.value ?? {}) as Partial<FleetDepartureSettings>) }
    },
  })
}

export function useSaveFleetDepartureSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (s: FleetDepartureSettings) => {
      const { data, error } = await supabase.rpc('fleet_departure_settings_save', {
        p_enabled: s.enabled,
        p_minutes_before: s.minutes_before,
        p_min_meters: s.min_meters,
        p_lookback_minutes: s.lookback_minutes,
        p_recipients: s.recipients,
        p_board_hours_before: s.board_hours_before,
      })
      if (error) throw error
      return data as FleetDepartureSettings
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: [...DEPARTURE_KEY, 'settings'] }),
  })
}

/** הבדיקות האחרונות — למנהלים (RLS); לאחרים הרשימה ריקה. */
export function useFleetDepartureChecks(enabled = true) {
  return useQuery({
    queryKey: [...DEPARTURE_KEY, 'checks'],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('fleet_departure_checks')
        .select('*, profile:profiles(full_name), contractor_worker:contractor_workers(full_name), vehicle:vehicles(name, plate_number)')
        .order('shift_start', { ascending: false })
        .limit(20)
      if (error) throw error
      return (data ?? []) as unknown as FleetDepartureCheck[]
    },
  })
}
