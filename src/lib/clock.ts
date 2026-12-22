/** "22:10" → "22h10"; "09:00" → "9h". */
export function formatClock(v: string): string {
  const m = v.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return v;
  return `${Number(m[1])}h${m[2] === "00" ? "" : m[2]}`;
}
