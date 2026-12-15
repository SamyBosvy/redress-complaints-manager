// Estimated Financial Ombudsman Service case fees for the FOS financial year (1 April – 31 March).
// Source: FOS Plans and Budget 2026/27 (published 31 March 2026): standard case fee £680, charged whatever the
// outcome; the old three free cases became a £2,000 annual allowance; £500 when a professional representative
// brings the case and it is decided in the firm's favour. Update FOS_FEES each April.
export const FOS_FEES = { year: '2026/27', fee: 680, allowance: 2000, repFirmWins: 500, from: '2026-04-01', to: '2027-03-31' } as const;

export const isFos = (body: string | null | undefined) => /financial ombudsman service|\bFOS\b/i.test(body ?? '');

export function fosFeeEstimate(cases: readonly { body_name: string | null; received_on: string }[]) {
  const n = cases.filter(c => isFos(c.body_name) && c.received_on >= FOS_FEES.from && c.received_on <= FOS_FEES.to).length;
  const gross = n * FOS_FEES.fee;
  return { cases: n, gross, net: Math.max(0, gross - FOS_FEES.allowance), allowanceLeft: Math.max(0, FOS_FEES.allowance - gross) };
}
