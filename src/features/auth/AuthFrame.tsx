import type { ReactNode } from 'react'
import { FrameRoad } from '../../app/FrameRoad'

/** מסכי הכניסה: אותה מסגרת לילה של המערכת, והטופס על כרטיס בערכת הדף. */
export function AuthFrame({
  title,
  subtitle,
  footer,
  children,
}: {
  title: string
  subtitle: string
  footer?: string
  children: ReactNode
}) {
  return (
    <div className="relative isolate flex min-h-full items-center justify-center overflow-hidden bg-[var(--vl-frame)] p-4">
      <FrameRoad className="absolute bottom-0 left-0 -z-10 h-[70%] w-full opacity-70" />
      <div className="w-full max-w-sm">
        <div className="mb-7 flex flex-col items-center gap-3 text-center text-white">
          <img src="/icons/icon-192.png" className="size-16 shrink-0 rounded-xl" alt="ViperLogistics" />
          <div>
            <h1 className="type-heading">{title}</h1>
            <p className="mt-1 type-body text-white/75">{subtitle}</p>
          </div>
        </div>
        {children}
        {footer && <p className="mt-6 text-center type-caption text-white/75">{footer}</p>}
      </div>
    </div>
  )
}
