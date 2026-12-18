export const CURRENCIES = ['EUR', 'GBP', 'PLN', 'CZK', 'HUF', 'RON', 'SEK', 'DKK', 'NOK', 'CHF', 'BGN', 'ISK', 'USD'] as const;
const COUNTRY_CURRENCY: Record<string, (typeof CURRENCIES)[number]> = { GB: 'GBP', PL: 'PLN', CZ: 'CZK', HU: 'HUF', RO: 'RON', SE: 'SEK', DK: 'DKK', NO: 'NOK', CH: 'CHF', IS: 'ISK' };
/** Currency first offered for money on a complaint: the customer's country's own, otherwise the firm's base currency. Only a starting choice; a recorded currency is never changed. */
export const caseCurrency = (country: string | null | undefined, base: string): string => COUNTRY_CURRENCY[country ?? ''] ?? base;
