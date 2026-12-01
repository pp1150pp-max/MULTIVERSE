/**
 * Time left, as written under a buff icon (owner 2026-12-01): "45" under a minute, "2:30" under an hour, then whole
 * hours "4h". Seconds round up, so a running buff never reads 0; '' once it is over (or has no end).
 */
export function buffTimeText(sec: number): string {
  const s = Math.ceil(sec);
  if (!(s > 0) || s === Infinity) return '';
  if (s < 60) return String(s);
  if (s < 3600) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return `${Math.floor(s / 3600)}h`;
}
