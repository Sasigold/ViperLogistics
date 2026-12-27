import { AuthFrame } from './AuthFrame'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { AlertCircle, ICON, STROKE } from '../../components/ui/icons'
import { Button, Field, Input, useToast } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { errorMessage } from '../../lib/errors'
import { useAuth } from '../../state/auth'

/**
 * היעד של קישור האיפוס מהמייל. הקישור פותח את הדף עם סשן recovery —
 * supabase-js קולט אותו מה-URL (detectSessionInUrl, ברירת המחדל) —
 * ולכן משתמש "מחובר" הוא בדיוק המצב שהדף משרת, ואין להפנות ממנו החוצה.
 *
 * דרישות תפעול (פעם אחת, בדשבורד של Supabase): SMTP מוגדר ב-Auth,
 * ו-<origin>/reset-password ברשימת ה-Redirect URLs.
 */
export default function ResetPasswordPage() {
  const { session, booted } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (password.length < 6) {
      setError('הסיסמה צריכה להיות באורך 6 תווים לפחות')
      return
    }
    if (password !== confirm) {
      setError('הסיסמאות אינן זהות')
      return
    }
    setSaving(true)
    const { error } = await supabase.auth.updateUser({ password })
    setSaving(false)
    if (error) {
      setError(errorMessage(error))
      return
    }
    toast.success('הסיסמה עודכנה')
    navigate('/', { replace: true })
  }

  return (
    <AuthFrame title="בחירת סיסמה חדשה" subtitle="ViperLogistics">
        <div className="surface-raised p-6">
          {booted && !session ? (
            <div className="space-y-4 text-center">
              <p className="type-body text-ink-secondary">הקישור אינו תקף או שפג תוקפו.</p>
              <Link to="/login" className="type-caption text-primary-text hover:underline">
                חזרה למסך ההתחברות לבקשת קישור חדש
              </Link>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4" noValidate>
              <Field label="סיסמה חדשה" required>
                <Input
                  type="password"
                  dir="ltr"
                  inputSize="lg"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  invalid={!!error}
                  autoFocus
                  required
                />
              </Field>
              <Field label="אימות סיסמה" required>
                <Input
                  type="password"
                  dir="ltr"
                  inputSize="lg"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  invalid={!!error}
                  required
                />
              </Field>

              {error && (
                <div
                  role="alert"
                  className="flex animate-slide-up items-center gap-2 rounded-lg border border-error-border bg-error-subtle px-3 py-2 type-body text-error-text"
                >
                  <AlertCircle size={ICON.md} className="shrink-0" strokeWidth={STROKE} />
                  {error}
                </div>
              )}

              <Button type="submit" variant="primary" size="lg" block loading={saving}>
                עדכון סיסמה
              </Button>
            </form>
          )}
        </div>
    </AuthFrame>
  )
}
