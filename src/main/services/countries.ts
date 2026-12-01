// src/main/services/countries.ts
//
// Every country start.gg can report, with its ISO code and the AFGC region it
// belongs to. Pure data — safe to import from both the main process and the UI.
//
// Region conventions (kept from the original region mapping):
//   Central America and the Caribbean count as "South America" (LATAM).
//   Egypt and the rest of North Africa count as "Africa".

export type Region = 'North America' | 'South America' | 'Europe' | 'Asia' | 'Middle East' | 'Oceania' | 'Africa';

export const REGIONS: Region[] = ['North America', 'South America', 'Europe', 'Asia', 'Oceania', 'Middle East', 'Africa'];

const NA: Region = 'North America';
const SA: Region = 'South America';
const EU: Region = 'Europe';
const AS: Region = 'Asia';
const ME: Region = 'Middle East';
const OC: Region = 'Oceania';
const AF: Region = 'Africa';

// [ISO code, display name, region, ...other names start.gg or people use]
const TABLE: Array<[string, string, Region, ...string[]]> = [
  // North America (as the tours count it: US, Canada, Mexico, Puerto Rico, Dominican Republic)
  ['US', 'United States', NA, 'usa', 'united states of america', 'america', 'u.s.', 'u.s.a.'],
  ['CA', 'Canada', NA],
  ['MX', 'Mexico', NA, 'méxico'],
  ['BM', 'Bermuda', NA],
  ['GL', 'Greenland', NA],
  ['PM', 'Saint Pierre and Miquelon', NA],
  ['UM', 'United States Minor Outlying Islands', NA],
  // LATAM (South + Central America + Caribbean)
  ['AR', 'Argentina', SA], ['BO', 'Bolivia', SA], ['BR', 'Brazil', SA, 'brasil'], ['CL', 'Chile', SA],
  ['CO', 'Colombia', SA], ['EC', 'Ecuador', SA], ['GY', 'Guyana', SA], ['PY', 'Paraguay', SA],
  ['PE', 'Peru', SA, 'perú'], ['SR', 'Suriname', SA], ['UY', 'Uruguay', SA], ['VE', 'Venezuela', SA],
  ['GF', 'French Guiana', SA], ['FK', 'Falkland Islands', SA],
  ['BZ', 'Belize', SA], ['CR', 'Costa Rica', SA], ['SV', 'El Salvador', SA], ['GT', 'Guatemala', SA],
  ['HN', 'Honduras', SA], ['NI', 'Nicaragua', SA], ['PA', 'Panama', SA, 'panamá'],
  ['AG', 'Antigua and Barbuda', SA], ['AW', 'Aruba', SA], ['BS', 'Bahamas', SA, 'the bahamas'], ['BB', 'Barbados', SA],
  ['CU', 'Cuba', SA], ['CW', 'Curaçao', SA, 'curacao'], ['DM', 'Dominica', SA], ['DO', 'Dominican Republic', NA],
  ['GD', 'Grenada', SA], ['GP', 'Guadeloupe', SA], ['HT', 'Haiti', SA], ['JM', 'Jamaica', SA],
  ['MQ', 'Martinique', SA], ['MS', 'Montserrat', SA], ['PR', 'Puerto Rico', NA], ['KN', 'Saint Kitts and Nevis', SA],
  ['LC', 'Saint Lucia', SA], ['VC', 'Saint Vincent and the Grenadines', SA], ['SX', 'Sint Maarten', SA],
  ['TT', 'Trinidad and Tobago', SA], ['TC', 'Turks and Caicos Islands', SA], ['KY', 'Cayman Islands', SA],
  ['VG', 'British Virgin Islands', SA], ['VI', 'United States Virgin Islands', SA, 'us virgin islands', 'u.s. virgin islands'],
  ['AI', 'Anguilla', SA], ['BL', 'Saint Barthélemy', SA], ['MF', 'Saint Martin', SA], ['BQ', 'Caribbean Netherlands', SA],
  // Europe
  ['GB', 'United Kingdom', EU, 'uk', 'great britain', 'britain', 'england', 'scotland', 'wales', 'northern ireland'],
  ['IE', 'Ireland', EU], ['FR', 'France', EU], ['DE', 'Germany', EU, 'deutschland'], ['IT', 'Italy', EU, 'italia'],
  ['ES', 'Spain', EU, 'españa'], ['PT', 'Portugal', EU], ['NL', 'Netherlands', EU, 'holland', 'the netherlands'],
  ['BE', 'Belgium', EU], ['LU', 'Luxembourg', EU], ['CH', 'Switzerland', EU], ['AT', 'Austria', EU],
  ['DK', 'Denmark', EU], ['SE', 'Sweden', EU], ['NO', 'Norway', EU], ['FI', 'Finland', EU], ['IS', 'Iceland', EU],
  ['PL', 'Poland', EU], ['CZ', 'Czech Republic', EU, 'czechia'], ['SK', 'Slovakia', EU], ['HU', 'Hungary', EU],
  ['SI', 'Slovenia', EU], ['HR', 'Croatia', EU], ['BA', 'Bosnia and Herzegovina', EU], ['RS', 'Serbia', EU],
  ['ME', 'Montenegro', EU], ['MK', 'North Macedonia', EU, 'macedonia'], ['AL', 'Albania', EU], ['XK', 'Kosovo', EU],
  ['GR', 'Greece', EU], ['BG', 'Bulgaria', EU], ['RO', 'Romania', EU], ['MD', 'Moldova', EU], ['UA', 'Ukraine', EU],
  ['BY', 'Belarus', EU], ['RU', 'Russia', EU, 'russian federation'], ['LT', 'Lithuania', EU], ['LV', 'Latvia', EU],
  ['EE', 'Estonia', EU], ['TR', 'Turkey', EU, 'türkiye', 'turkiye'], ['CY', 'Cyprus', EU], ['MT', 'Malta', EU],
  ['GE', 'Georgia', EU], ['AM', 'Armenia', EU], ['AZ', 'Azerbaijan', EU], ['AD', 'Andorra', EU], ['MC', 'Monaco', EU],
  ['SM', 'San Marino', EU], ['VA', 'Vatican City', EU, 'holy see'], ['LI', 'Liechtenstein', EU], ['GG', 'Guernsey', EU],
  ['JE', 'Jersey', EU], ['IM', 'Isle of Man', EU], ['GI', 'Gibraltar', EU], ['FO', 'Faroe Islands', EU], ['AX', 'Åland Islands', EU],
  // Asia
  ['JP', 'Japan', AS, '日本'], ['KR', 'South Korea', AS, 'korea', 'republic of korea', 'korea, republic of'],
  ['KP', 'North Korea', AS], ['CN', 'China', AS, "people's republic of china"], ['TW', 'Taiwan', AS],
  ['HK', 'Hong Kong', AS], ['MO', 'Macau', AS, 'macao'], ['MN', 'Mongolia', AS], ['SG', 'Singapore', AS],
  ['MY', 'Malaysia', AS], ['TH', 'Thailand', AS], ['ID', 'Indonesia', AS], ['PH', 'Philippines', AS],
  ['VN', 'Vietnam', AS, 'viet nam'], ['KH', 'Cambodia', AS], ['LA', 'Laos', AS], ['MM', 'Myanmar', AS, 'burma'],
  ['BN', 'Brunei', AS], ['TL', 'Timor-Leste', AS, 'east timor'], ['IN', 'India', AS], ['PK', 'Pakistan', AS],
  ['BD', 'Bangladesh', AS], ['LK', 'Sri Lanka', AS], ['NP', 'Nepal', AS], ['BT', 'Bhutan', AS], ['MV', 'Maldives', AS],
  ['AF', 'Afghanistan', AS], ['KZ', 'Kazakhstan', AS], ['UZ', 'Uzbekistan', AS], ['KG', 'Kyrgyzstan', AS],
  ['TJ', 'Tajikistan', AS], ['TM', 'Turkmenistan', AS],
  // Middle East
  ['SA', 'Saudi Arabia', ME], ['AE', 'United Arab Emirates', ME, 'uae'], ['KW', 'Kuwait', ME], ['QA', 'Qatar', ME],
  ['BH', 'Bahrain', ME], ['OM', 'Oman', ME], ['YE', 'Yemen', ME], ['JO', 'Jordan', ME], ['LB', 'Lebanon', ME],
  ['IL', 'Israel', ME], ['PS', 'Palestine', ME], ['SY', 'Syria', ME], ['IQ', 'Iraq', ME], ['IR', 'Iran', ME],
  // Oceania
  ['AU', 'Australia', OC], ['NZ', 'New Zealand', OC], ['FJ', 'Fiji', OC], ['PG', 'Papua New Guinea', OC],
  ['NC', 'New Caledonia', OC], ['PF', 'French Polynesia', OC], ['GU', 'Guam', OC], ['AS', 'American Samoa', OC],
  ['WS', 'Samoa', OC], ['TO', 'Tonga', OC], ['VU', 'Vanuatu', OC], ['SB', 'Solomon Islands', OC], ['KI', 'Kiribati', OC],
  ['FM', 'Micronesia', OC], ['MH', 'Marshall Islands', OC], ['PW', 'Palau', OC], ['NR', 'Nauru', OC], ['TV', 'Tuvalu', OC],
  ['MP', 'Northern Mariana Islands', OC], ['CK', 'Cook Islands', OC], ['NU', 'Niue', OC], ['WF', 'Wallis and Futuna', OC],
  // Africa
  ['EG', 'Egypt', AF], ['MA', 'Morocco', AF], ['DZ', 'Algeria', AF], ['TN', 'Tunisia', AF], ['LY', 'Libya', AF],
  ['SD', 'Sudan', AF], ['SS', 'South Sudan', AF], ['ZA', 'South Africa', AF], ['NG', 'Nigeria', AF], ['GH', 'Ghana', AF],
  ['KE', 'Kenya', AF], ['ET', 'Ethiopia', AF], ['TZ', 'Tanzania', AF], ['UG', 'Uganda', AF], ['RW', 'Rwanda', AF],
  ['BI', 'Burundi', AF], ['CD', 'DR Congo', AF, 'democratic republic of the congo', 'congo (kinshasa)'],
  ['CG', 'Republic of the Congo', AF, 'congo', 'congo (brazzaville)'], ['CM', 'Cameroon', AF], ['GA', 'Gabon', AF],
  ['GQ', 'Equatorial Guinea', AF], ['CF', 'Central African Republic', AF], ['TD', 'Chad', AF], ['NE', 'Niger', AF],
  ['ML', 'Mali', AF], ['BF', 'Burkina Faso', AF], ['SN', 'Senegal', AF], ['GM', 'Gambia', AF], ['GN', 'Guinea', AF],
  ['GW', 'Guinea-Bissau', AF], ['SL', 'Sierra Leone', AF], ['LR', 'Liberia', AF], ['CI', 'Ivory Coast', AF, "côte d'ivoire", "cote d'ivoire"],
  ['TG', 'Togo', AF], ['BJ', 'Benin', AF], ['MR', 'Mauritania', AF], ['CV', 'Cape Verde', AF], ['AO', 'Angola', AF],
  ['ZM', 'Zambia', AF], ['ZW', 'Zimbabwe', AF], ['MW', 'Malawi', AF], ['MZ', 'Mozambique', AF], ['NA', 'Namibia', AF],
  ['BW', 'Botswana', AF], ['LS', 'Lesotho', AF], ['SZ', 'Eswatini', AF, 'swaziland'], ['MG', 'Madagascar', AF],
  ['MU', 'Mauritius', AF], ['SC', 'Seychelles', AF], ['KM', 'Comoros', AF], ['RE', 'Réunion', AF, 'reunion'],
  ['YT', 'Mayotte', AF], ['DJ', 'Djibouti', AF], ['ER', 'Eritrea', AF], ['SO', 'Somalia', AF], ['ST', 'São Tomé and Príncipe', AF],
  // No region
  ['AQ', 'Antarctica', null as unknown as Region],
];

export interface CountryInfo {
  code: string;
  name: string;
  region: Region | null;
}

const byKey = new Map<string, CountryInfo>();
export const COUNTRIES: CountryInfo[] = TABLE.map(([code, name, region, ...aliases]) => {
  const info: CountryInfo = { code, name, region: region || null };
  for (const key of [code, name, ...aliases]) byKey.set(key.trim().toLowerCase(), info);
  return info;
}).sort((a, b) => a.name.localeCompare(b.name));

/** Looks up a country by ISO code, name or common alias. */
export function findCountry(value: string | null | undefined): CountryInfo | null {
  if (!value) return null;
  return byKey.get(value.trim().toLowerCase()) || null;
}

export function regionForCountry(value: string | null | undefined): Region | null {
  return findCountry(value)?.region ?? null;
}

export function countryCode(value: string | null | undefined): string | null {
  return findCountry(value)?.code ?? null;
}
