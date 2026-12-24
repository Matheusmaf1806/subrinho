/** Ondas de sinal saindo de um ponto, na cor do texto (bloco do chip). Com "menos movimento" ficam paradas. */
export function SignalRings({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 360 360" className={className} fill="none" stroke="currentColor" aria-hidden>
      {[44, 80, 116, 152].map((r, i) => (
        <circle key={r} cx="180" cy="180" r={r} strokeWidth="18" className="signal-ring" style={{ animationDelay: `${i * 220}ms`, opacity: 0.3 - i * 0.06 }} />
      ))}
      <circle cx="180" cy="180" r="16" fill="currentColor" stroke="none" />
    </svg>
  );
}
