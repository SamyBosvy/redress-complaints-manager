// Spain pack (upgrade 20, migration 0075): Ley 44/2002 as amended by Ley 10/2025 (firms must comply from
// 28 Dec 2026).
//   art. 29 ter.1     complaints can be filed on paper or electronically, not by phone
//   art. 29 quater.1  written acknowledgement recording the content, time and date of filing, with an identifying key
//   art. 29 quater.2  the customer gets 10 natural days to complete the complaint; that time interrupts the clock
//   art. 29 septies.4 the answer is notified in the language the complaint was made in
// The database records pauses and moves the deadlines (pause/resume_complaint_clock); these helpers word it.

import { formatDay } from './dates';

export const PAUSE_MAX_DAYS = 10;

/** How an open pause reads. Dates are YYYY-MM-DD in the firm's calendar. */
export function pauseState(startedOn: string, today: string) {
  const elapsed = Math.max(0, Math.round((Date.parse(today) - Date.parse(startedOn)) / 86_400_000));
  const end = new Date(Date.parse(startedOn) + PAUSE_MAX_DAYS * 86_400_000).toISOString().slice(0, 10);
  return elapsed >= PAUSE_MAX_DAYS
    ? { elapsed, end, expired: true, note: `The customer's ${PAUSE_MAX_DAYS} days ended on ${formatDay(end)}. If the complaint is still incomplete you can close it as withdrawn; resuming credits ${PAUSE_MAX_DAYS} days at most.` }
    : { elapsed, end, expired: false, note: `The customer has until ${formatDay(end)} to complete the complaint. Resuming moves the deadlines by the days paused (${elapsed} so far).` };
}

export function phoneWarning(country: string | null | undefined, channel: string | null | undefined) {
  return country === 'ES' && channel === 'phone'
    ? 'In Spain a complaint cannot be filed by phone (Ley 44/2002 art. 29 ter.1). Ask the customer to send it in writing or electronically; log the call as a query.'
    : null;
}

export function languageIssue(country: string | null | undefined, complaintLanguage: string | null | undefined, letterLanguage: string) {
  return country === 'ES' && complaintLanguage && complaintLanguage !== letterLanguage
    ? 'In Spain the answer must be in the language the complaint was made in (Ley 44/2002 art. 29 septies.4).'
    : null;
}
