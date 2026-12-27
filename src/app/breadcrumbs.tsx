import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * Lets a detail screen contribute the entity's real name to the header
 * breadcrumb ("לקוחות / אלפא הפקות") instead of a generic "פרטים".
 * Purely presentational — nothing is fetched here.
 *
 * ‏אותו הקשר מחזיק גם את **המקום של כותרת המסך** בסרגל העליון: המסך מצייר את
 * ה-h1 שלו לתוך המסגרת (`ShellTitle`), והשובל מוותר על הקטע שהיה חוזר עליו.
 */
const Ctx = createContext<{
  title: string | null
  setTitle: (t: string | null) => void
  slot: HTMLElement | null
  setSlot: (el: HTMLElement | null) => void
  /** כמה כותרות יושבות עכשיו במסגרת; 0 = השובל כותב את שם המסך בעצמו */
  claimed: number
  claim: () => () => void
}>({
  title: null,
  setTitle: () => {},
  slot: null,
  setSlot: () => {},
  claimed: 0,
  claim: () => () => {},
})

export function PageTitleProvider({ children }: { children: ReactNode }) {
  const [title, setTitle] = useState<string | null>(null)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [claimed, setClaimed] = useState(0)
  const claim = useCallback(() => {
    setClaimed((n) => n + 1)
    return () => setClaimed((n) => n - 1)
  }, [])
  const value = useMemo(
    () => ({ title, setTitle, slot, setSlot, claimed, claim }),
    [title, slot, claimed, claim],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useCurrentPageTitle() {
  return useContext(Ctx).title
}

export function useShellTitleSlot() {
  const { setSlot, claimed } = useContext(Ctx)
  return { setSlot, claimed: claimed > 0 }
}

/** Call from a detail screen once its entity has loaded. */
export function usePageTitle(title: string | null | undefined) {
  const { setTitle } = useContext(Ctx)
  useEffect(() => {
    setTitle(title ?? null)
    return () => setTitle(null)
  }, [title, setTitle])
}

/**
 * ‏כותרת המסך, מצוירת בסרגל העליון. מחוץ למסגרת (חלון מוטמע, מסך התחברות)
 * אין סרגל, והיא נשארת במקומה. בהדפסה הסרגל מוסתר, ולכן העותק שבגוף הדף
 * מופיע שם במקומו.
 */
export function ShellTitle({ children }: { children: ReactNode }) {
  const { slot, claim } = useContext(Ctx)
  const inShell = !!slot
  useLayoutEffect(() => (inShell ? claim() : undefined), [inShell, claim])

  if (!slot) return <h1 className="type-heading">{children}</h1>
  return (
    <>
      {createPortal(
        <h1 className="flex min-w-0 items-center gap-2 text-[0.9375rem] font-semibold leading-tight text-ink max-sm:line-clamp-2 sm:text-xl sm:leading-7">
          {children}
        </h1>,
        slot,
      )}
      <div className="hidden type-heading print:block" aria-hidden>
        {children}
      </div>
    </>
  )
}
