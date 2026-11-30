export function DefaultProfileBanner({ className = '' }: { className?: string }) {
  return (
    <div
      role="img"
      aria-label="APX default profile banner"
      className={`relative overflow-hidden bg-surface ${className}`}
      style={{ backgroundImage: 'linear-gradient(115deg, var(--apx-surface) 0%, var(--apx-elevated) 60%, var(--apx-surface) 100%)' }}
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 opacity-25"
        style={{ backgroundImage: 'repeating-linear-gradient(132deg, transparent 0 54px, rgba(193,18,47,.12) 55px 56px, transparent 57px 108px)' }}
      />
      <span className="absolute bottom-3 right-4 text-[9px] font-medium tracking-[0.2em] text-white/45">APX · OVERCOME</span>
    </div>
  )
}
