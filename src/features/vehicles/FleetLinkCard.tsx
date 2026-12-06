/**
 * "איתור (וייפר פליט)" בפרטי הרכב (0246): לאיזה רכב בוייפר פליט הרכב הזה
 * שייך. הקישור הוא מזהה המכשיר ב-Traccar (`vehicles.fleet_device_id`);
 * הרשימה לבחירה נקראת חי מוייפר פליט, רק לעורך רכב (`fleet.edit`).
 */
import { useState } from 'react'
import { Badge, Button, Card, CardBody, CardHeader, Field, Select, useToast } from '../../components/ui'
import { ICON, Link2, STROKE } from '../../components/ui/icons'
import { errorMessage } from '../../lib/errors'
import type { Vehicle } from '../../types/domain'
import { isNotConfigured } from './fleetLocation'
import { useFleetVehicles, useLinkFleetDevice } from './fleetQueries'
import { formatPlate } from './vehicles'

export function FleetLinkCard({ vehicle, canEdit }: { vehicle: Vehicle; canEdit: boolean }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const list = useFleetVehicles(canEdit)
  const link = useLinkFleetDevice(vehicle.id)
  const linked = vehicle.fleet_device_id
  const current = list.data?.find((v) => v.traccar_device_id === linked)

  const save = (deviceId: number | null) =>
    link.mutate(deviceId, {
      onSuccess: () => {
        toast.success(deviceId ? 'הרכב קושר לוייפר פליט' : 'הקישור לוייפר פליט הוסר')
        setOpen(false)
      },
      onError: (e) => toast.error(errorMessage(e)),
    })

  const label = (v: { name: string | null; plate_number: string | null; traccar_device_id: number }) =>
    [v.plate_number ? formatPlate(v.plate_number) : null, v.name].filter(Boolean).join(' · ') ||
    `מכשיר ${v.traccar_device_id}`

  return (
    <Card>
      <CardHeader
        title="איתור (וייפר פליט)"
        subtitle="מקור המיקום, הנסיעות וההתראה לפני משמרת"
        icon={<Link2 size={ICON.md} strokeWidth={STROKE} />}
      />
      <CardBody className="space-y-3">
        <div className="flex flex-wrap items-center gap-3 type-body">
          {linked ? (
            <>
              <Badge tone="success" dot>
                מקושר
              </Badge>
              <span>{current ? label(current) : `מכשיר ${linked}`}</span>
            </>
          ) : (
            <Badge tone="neutral">לא מקושר</Badge>
          )}
          {canEdit && !open && (
            <Button size="sm" onClick={() => setOpen(true)}>
              {linked ? 'החלפה' : 'קישור לרכב בוייפר פליט'}
            </Button>
          )}
          {canEdit && linked && !open && (
            <Button size="sm" variant="ghost" loading={link.isPending} onClick={() => save(null)}>
              ניתוק
            </Button>
          )}
        </div>

        {canEdit && open && (
          <div className="flex flex-wrap items-end gap-2">
            <Field label="הרכב בוייפר פליט" className="min-w-64 flex-1">
              <Select
                disabled={list.isLoading || !!list.error || link.isPending}
                defaultValue={linked ?? ''}
                onChange={(e) => e.target.value && save(Number(e.target.value))}
              >
                <option value="">{list.isLoading ? 'טוען מוייפר פליט…' : 'בחרו רכב'}</option>
                {(list.data ?? []).map((v) => (
                  <option key={v.traccar_device_id} value={v.traccar_device_id}>
                    {label(v)}
                  </option>
                ))}
              </Select>
            </Field>
            <Button size="md" variant="ghost" onClick={() => setOpen(false)}>
              ביטול
            </Button>
          </div>
        )}
        {canEdit && open && !!list.error && (
          <p className="type-body-sm text-error-text">
            {isNotConfigured(list.error)
              ? 'וייפר פליט עוד לא מחובר: חסר מפתח API בשרת.'
              : errorMessage(list.error)}
          </p>
        )}
      </CardBody>
    </Card>
  )
}
