// src/renderer/lib/countries.ts
export { COUNTRIES, REGIONS, findCountry, regionForCountry, countryCode } from '../../main/services/countries';
export type { Region, CountryInfo } from '../../main/services/countries';

/** Short labels for tight spaces. */
export const REGION_SHORT: Record<string, string> = {
  'North America': 'NA',
  'South America': 'LATAM',
  Europe: 'EU',
  Asia: 'Asia',
  Oceania: 'OCE',
  'Middle East': 'ME',
  Africa: 'AF',
  Online: 'Online',
  Unassigned: 'None',
  Unknown: '?',
};
