// Fast resolution lane (0070). Mirrors public.quick_resolution_deadline / record_quick_resolution / the
// fast-lane branch of complaints_status_guard; the database stays authoritative.
//   UK  FCA DISP 1.5: resolved by close of the third business day after receipt, customer accepted
//       (need not be in writing) → summary resolution communication instead of the full process.
//   IE  CPC 2025 Reg 105(3): resolved to the consumer's satisfaction within 5 working days of receipt →
//       the full procedure need not apply; the complaint stays in the log.

export type QuickLane = { country: 'GB' | 'IE'; days: number; unit: string; rule: string; letter: boolean; summary: string };

export const QUICK_LANES: Record<'GB' | 'IE', QuickLane> = {
  GB: {
    country: 'GB', days: 3, unit: 'business days', rule: 'FCA DISP 1.5', letter: true,
    summary: 'If the customer accepts a resolution by close of the third business day after the day you received the complaint, you can close it with a summary resolution communication instead of a final response. That letter must refer to the complaint and tell the customer they may be able to refer it to the Financial Ombudsman Service.',
  },
  IE: {
    country: 'IE', days: 5, unit: 'working days', rule: 'Consumer Protection Code 2025, Regulation 105(3)', letter: false,
    summary: 'If the complaint is resolved to the consumer’s satisfaction within 5 working days of receipt, the full complaints procedure (acknowledgement, updates, final response) need not apply. The complaint stays in your complaints log.',
  },
};

export const QUICK_OPEN_STATUSES = ['received', 'acknowledged', 'under_investigation', 'holding_response_sent'] as const;

export function quickLane(country: string | null | undefined): QuickLane | null {
  return country === 'GB' || country === 'IE' ? QUICK_LANES[country] : null;
}

/** Calendar day (UTC) of a timestamp, as the database compares it with the window's last day. */
export function utcDay(ts: string) {
  return new Date(ts).toISOString().slice(0, 10);
}

/** Why an acceptance cannot be recorded (null = it can). `deadline` is the window's last day (YYYY-MM-DD). */
export function acceptanceIssue(acceptedAt: string, note: string, receivedAt: string, deadline: string | null, now = new Date()) {
  if (!deadline) return 'The fast resolution lane applies to UK and Irish complaints only.';
  const t = Date.parse(acceptedAt);
  if (!Number.isFinite(t)) return 'Enter when the customer accepted.';
  if (t < Date.parse(receivedAt) || t > now.getTime() + 5 * 60_000) return 'The acceptance must be between receipt and now.';
  if (utcDay(acceptedAt) > deadline) return 'The customer accepted after the fast resolution window: use the full process.';
  const n = note.trim().length;
  if (n < 10 || n > 1000) return 'Describe how the customer accepted the resolution (at least 10 characters).';
  return null;
}

type Letter = { kind: string; status: string };

/** What the close checklist needs for a fast-lane case; null for every other case. */
export function quickClose(c: { country_code?: string | null; quick_resolution?: boolean | null }, letters: readonly Letter[]) {
  const lane = quickLane(c.country_code);
  if (!lane || !c.quick_resolution) return null;
  const srcSent = letters.some(l => l.kind === 'summary_resolution' && l.status === 'sent');
  return lane.letter
    ? { evidenceSent: srcSent, adrRequired: undefined as boolean | undefined, note: srcSent ? 'Resolved quickly: summary resolution communication sent.' : 'Resolved quickly: send the summary resolution communication (Letters) before closing.' }
    : { evidenceSent: true, adrRequired: false as boolean | undefined, note: 'Resolved quickly (Ireland, Regulation 105(3)): no final response or ombudsman referral is needed. The case stays in the complaints log.' };
}
