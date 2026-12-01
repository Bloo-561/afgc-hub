// src/renderer/lib/regions.ts
//
// Tour regions as the tours name them: Asia, Oceania, EMEA, NA, LATAM. The data
// keeps the country regions (Europe, North America, South America, Middle East,
// Africa); circuit screens, graphics and exports show these names. Same as
// regionLabel in main/services/graphics.service.ts.
export function tourRegion(region: string | null | undefined): string {
  switch ((region || '').toLowerCase()) {
    case 'asia':
      return 'Asia';
    case 'oceania':
      return 'Oceania';
    case 'europe':
    case 'middle east':
    case 'africa':
    case 'emea':
      return 'EMEA';
    case 'north america':
    case 'na':
      return 'NA';
    case 'south america':
    case 'latam':
    case 'latin america':
      return 'LATAM';
    default:
      return region || '';
  }
}
