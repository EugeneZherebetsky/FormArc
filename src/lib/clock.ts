// Used by the website and the Worker.

/**
 * Start and end of a workout that ended by [now]. A device whose clock runs ahead sends times in the future;
 * both move back by the same amount, so the length stays.
 */
export function endedBy(s: { startedAt: number; endedAt: number }, now: number): { startedAt: number; endedAt: number } {
  const ahead = Math.max(0, s.endedAt - now)
  return { startedAt: s.startedAt - ahead, endedAt: s.endedAt - ahead }
}
