/** Malha fixa só para parecer um QR: não é um código de verdade. */
export function FakeQr({ className }: { className?: string }) {
  const cells = Array.from({ length: 625 }, (_, i) => {
    const [x, y] = [i % 25, Math.floor(i / 25)];
    const corner = (cx: number, cy: number) => {
      const [dx, dy] = [Math.abs(x - cx), Math.abs(y - cy)];
      const m = Math.max(dx, dy);
      return m <= 4 ? (m === 3 || m <= 1 ? 1 : 0) : null;
    };
    const c = corner(3, 3) ?? corner(21, 3) ?? corner(3, 21);
    return c ?? (((Math.imul(x + 3, 73856093) ^ Math.imul(y + 5, 19349663)) >>> 9) % 9 < 4 ? 1 : 0);
  });
  return (
    <svg viewBox="0 0 25 25" className={className} shapeRendering="crispEdges" fill="#0a0a0b" aria-hidden>
      {cells.map((on, i) => (on ? <rect key={i} x={i % 25} y={Math.floor(i / 25)} width="1" height="1" /> : null))}
    </svg>
  );
}
