export function DefaultProfileBanner({ className = '' }: { className?: string }) {
  return (
    <div
      role="img"
      aria-label="APX default profile banner"
      className={`relative overflow-hidden bg-[radial-gradient(ellipse_at_76%_18%,rgba(139,92,246,.32),transparent_42%),linear-gradient(115deg,#111116_0%,#211735_52%,#101014_100%)] ${className}`}
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 opacity-35"
        style={{ backgroundImage: 'repeating-linear-gradient(132deg, transparent 0 42px, rgba(167,139,250,.14) 43px 44px, transparent 45px 88px)' }}
      />
      <span className="absolute bottom-3 right-4 text-[9px] font-medium tracking-[0.2em] text-white/45">APX · OVERCOME</span>
    </div>
  )
}
