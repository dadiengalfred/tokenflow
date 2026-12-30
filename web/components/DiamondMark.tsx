export function DiamondMark({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.9" />
      <path
        d="M12 4.5C13.6 8.8 15.2 10.4 19.5 12C15.2 13.6 13.6 15.2 12 19.5C10.4 15.2 8.8 13.6 4.5 12C8.8 10.4 10.4 8.8 12 4.5Z"
        fill="currentColor"
      />
    </svg>
  )
}
