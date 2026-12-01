// src/main/services/region-mapping.ts
//
// Maps a country (as reported by start.gg or set manually) to a circuit region.
// Backed by the full country table in countries.ts. Kept as a separate module
// because the circuit code imports these two functions.
import { regionForCountry } from './countries';

export function getRegionForCountry(country: string | null | undefined): string | null {
  return regionForCountry(country);
}

export function getRegionForCountryFiltered(country: string | null | undefined, validRegions: string[]): string | null {
  const region = getRegionForCountry(country);
  if (!region) return null;
  const normalized = validRegions.map((r) => r.toLowerCase());
  return normalized.includes(region.toLowerCase()) ? region : null;
}
