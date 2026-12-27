/** הדרך של הלוגו, כסימן מים במסגרת הכהה. קישוט בלבד; המקום והגודל של הקורא. */
export function FrameRoad({ className }: { className: string }) {
  return (
    <svg className={`pointer-events-none ${className}`} viewBox="0 300 440 240" preserveAspectRatio="xMinYMid slice" aria-hidden="true">
      <path d="M316 315.5C139.4 331.1 13.9 366.5 -18 560L78 560C55.7 379.1 163.5 340.3 316 315.5Z" fill="#fff" opacity="0.08" />
      <path d="M376 315.5C228.1 327.5 103 393.2 198 560L376 560C218.3 464.4 157.2 358.6 376 315.5Z" fill="#2f6bff" opacity="0.4" />
    </svg>
  )
}
