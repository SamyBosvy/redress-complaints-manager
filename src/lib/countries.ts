export const COUNTRIES: Record<string, string> = {
  AT: "Austria", BE: "Belgium", BG: "Bulgaria", HR: "Croatia", CY: "Cyprus", CZ: "Czechia",
  DK: "Denmark", EE: "Estonia", FI: "Finland", FR: "France", DE: "Germany", GR: "Greece",
  HU: "Hungary", IS: "Iceland", IE: "Ireland", IT: "Italy", LV: "Latvia", LI: "Liechtenstein",
  LT: "Lithuania", LU: "Luxembourg", MT: "Malta", NL: "Netherlands", NO: "Norway", PL: "Poland",
  PT: "Portugal", RO: "Romania", SK: "Slovakia", SI: "Slovenia", ES: "Spain", SE: "Sweden",
  CH: "Switzerland", GB: "United Kingdom",
};

export const LICENCE_LABELS = {
  payment_institution: "Payment Institution",
  e_money_institution: "E-Money Institution",
  credit_institution: "Credit Institution",
  other: "Other",
} as const;

/** Sort country codes (or rows with country_code) by their English name. */
export const countryName=(code:string)=>COUNTRIES[code]??code;
export function byCountryName<T extends string|{country_code:string}>(items:readonly T[]):T[]{const code=(x:T)=>typeof x==='string'?x:x.country_code;return [...items].sort((a,b)=>countryName(code(a)).localeCompare(countryName(code(b))));}
