// Customer satisfaction from the status page (0096): average, share satisfied (4–5), distribution, latest comments.
export function satisfactionSummary(rows: readonly { rating: number; comment: string | null }[]) {
  const byRating: Record<number, number> = {};
  for (const r of rows) byRating[r.rating] = (byRating[r.rating] ?? 0) + 1;
  const count = rows.length;
  const average = count ? Math.round(rows.reduce((a, r) => a + r.rating, 0) / count * 10) / 10 : null;
  const satisfiedPct = count ? Math.round(rows.filter(r => r.rating >= 4).length / count * 100) : null;
  return { count, average, satisfiedPct, byRating, comments: rows.flatMap(r => r.comment ? [r.comment] : []) };
}
