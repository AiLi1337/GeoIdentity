import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { asyncBufferFromUrl, parquetMetadataAsync, parquetReadObjects } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import { US_ADDRESSES } from '../src/data/addresses/us';
import { DE_ADDRESSES } from '../src/data/addresses/de';
import { FR_ADDRESSES } from '../src/data/addresses/fr';
import { EXTENDED_ADDRESSES } from '../src/data/addresses/extended';
import { isValidCountryPostcode } from '../src/data/addresses/postcodeRules';
import type { CountryCode } from '../src/types/identity';

export type OvertureBuildingType =
  | 'apartments'
  | 'residential'
  | 'house'
  | 'detached'
  | 'semidetached_house'
  | 'terrace';

export interface OvertureResidentialAddress {
  id: string;
  building: OvertureBuildingType;
  street: string;
  city: string;
  state: string;
  postcode: string;
  countryCode: CountryCode;
  lat: number;
  lng: number;
  dataset: string;
  license: string;
  release: string;
}

export interface Bbox {
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
}

export interface OvertureSyncArea {
  countryCode: CountryCode;
  city: string;
  state: string;
  bbox: Bbox;
  maxEntries: number;
}

export interface RawOvertureAddressRow {
  id?: string;
  country?: string;
  street?: string;
  number?: string;
  postcode?: string;
  postal_city?: string | null;
  address_levels?: Array<{ value?: string }> | null;
  sources?: Array<{ dataset?: string; license?: string }> | null;
  bbox?: Bbox | null;
}

export interface RawOvertureBuildingRow {
  subtype?: string | null;
  class?: string | null;
  bbox?: Bbox | null;
}

export interface OvertureAreaData {
  release: string;
  addresses: RawOvertureAddressRow[];
  buildings: RawOvertureBuildingRow[];
}

export type OvertureAreaFetcher = (area: OvertureSyncArea) => Promise<OvertureAreaData>;

export class OvertureQueryUnavailableError extends Error {
  constructor(areaLabel: string, cause: unknown) {
    super(`Overture Maps query for ${areaLabel} failed`, { cause });
  }
}

export const OVERTURE_STAC_CATALOG_URL = 'https://stac.overturemaps.org/catalog.json';
export const DEFAULT_OVERTURE_RELEASE = '2026-12-16.0';

export function compareOvertureReleases(a: string, b: string): number {
  const matchA = /^(\d{4}-\d{2}-\d{2})\.(\d+)$/.exec(a.trim());
  const matchB = /^(\d{4}-\d{2}-\d{2})\.(\d+)$/.exec(b.trim());
  if (matchA && matchB) {
    if (matchA[1] !== matchB[1]) return matchA[1] < matchB[1] ? -1 : 1;
    return Number(matchA[2]) - Number(matchB[2]);
  }
  return a.localeCompare(b);
}

export const ALLOWED_OVERTURE_LICENSES = new Set<string>([
  'CC0-1.0',
  'CC-BY-4.0',
  'CC-BY-3.0',
  'ODbL-1.0',
  'etalab-2.0',
  'DL-DE-ZERO-2.0',
  'DL-DE-BY-2.0',
  'LicenseRef-Public-Domain-US',
  'OGL-UK-3.0',
  'OGL-Canada-2.0',
  'CDLA-Permissive-2.0'
]);

const ALLOWED_RESIDENTIAL_CLASSES = new Set<OvertureBuildingType>([
  'apartments',
  'residential',
  'house',
  'detached',
  'semidetached_house',
  'terrace'
]);

const NON_RESIDENTIAL_SUBTYPES = new Set<string>([
  'commercial',
  'industrial',
  'civic',
  'religious',
  'medical',
  'education',
  'transportation',
  'service',
  'agricultural',
  'entertainment',
  'military'
]);

const STREET_BEFORE_NUMBER_COUNTRIES = new Set<CountryCode>(['DE', 'ES', 'NL']);
const BUILDING_FACADE_TOLERANCE_DEG = 0.00003;
const EXCLUDED_STREET_KEYWORDS = [
  'station', 'shinkansen', 'terminal', 'airport', 'cenotaph',
  'memorial', 'cathedral', 'duomo', 'palace'
];

export const OVERTURE_AREAS: readonly OvertureSyncArea[] = [
  { countryCode: 'FR', city: 'Paris', state: 'IDF', bbox: { xmin: 2.333, ymin: 48.833, xmax: 2.338, ymax: 48.836 }, maxEntries: 10 },
  { countryCode: 'FR', city: 'Lyon', state: 'ARA', bbox: { xmin: 4.845, ymin: 45.755, xmax: 4.852, ymax: 45.760 }, maxEntries: 10 },
  { countryCode: 'DE', city: 'Berlin', state: 'BE', bbox: { xmin: 13.414, ymin: 52.539, xmax: 13.420, ymax: 52.543 }, maxEntries: 10 },
  { countryCode: 'DE', city: 'Hamburg', state: 'HH', bbox: { xmin: 9.965, ymin: 53.568, xmax: 9.973, ymax: 53.573 }, maxEntries: 10 },
  { countryCode: 'ES', city: 'Madrid', state: 'MD', bbox: { xmin: -3.680, ymin: 40.428, xmax: -3.674, ymax: 40.432 }, maxEntries: 10 },
  { countryCode: 'ES', city: 'Barcelona', state: 'CT', bbox: { xmin: 2.155, ymin: 41.388, xmax: 2.162, ymax: 41.392 }, maxEntries: 10 },
  { countryCode: 'NL', city: 'Amsterdam', state: 'NH', bbox: { xmin: 4.868, ymin: 52.353, xmax: 4.875, ymax: 52.357 }, maxEntries: 10 },
  { countryCode: 'NL', city: 'Rotterdam', state: 'ZH', bbox: { xmin: 4.465, ymin: 51.922, xmax: 4.473, ymax: 51.927 }, maxEntries: 10 },
  { countryCode: 'LU', city: 'Luxembourg', state: 'LU-LU', bbox: { xmin: 6.115, ymin: 49.608, xmax: 6.125, ymax: 49.615 }, maxEntries: 12 },
  { countryCode: 'US', city: 'Austin', state: 'TX', bbox: { xmin: -97.752, ymin: 30.292, xmax: -97.742, ymax: 30.303 }, maxEntries: 10 }
];

const addressKey = (countryCode: string, street: string, city: string, state: string) =>
  `${countryCode}|${street}|${city}|${state}`.toLowerCase().replace(/\s+/g, '');

function intersectsBbox(a: Bbox, b: Bbox): boolean {
  return a.xmin <= b.xmax && a.xmax >= b.xmin && a.ymin <= b.ymax && a.ymax >= b.ymin;
}

function expandBbox(b: Bbox, delta: number): Bbox {
  return { xmin: b.xmin - delta, ymin: b.ymin - delta, xmax: b.xmax + delta, ymax: b.ymax + delta };
}

function extractRowGroupBbox(rg: { columns?: Array<{ meta_data?: { path_in_schema?: string[]; statistics?: Record<string, unknown> } }> }): Bbox | null {
  const stats: Partial<Bbox> = {};
  for (const col of rg.columns || []) {
    const pathKey = col.meta_data?.path_in_schema?.join('.');
    const s = col.meta_data?.statistics;
    if (!pathKey || !s) continue;
    const minVal = typeof s.min_value === 'number' ? s.min_value : typeof s.min === 'number' ? s.min : undefined;
    const maxVal = typeof s.max_value === 'number' ? s.max_value : typeof s.max === 'number' ? s.max : undefined;
    if (pathKey === 'bbox.xmin' && minVal !== undefined) stats.xmin = minVal;
    if (pathKey === 'bbox.xmax' && maxVal !== undefined) stats.xmax = maxVal;
    if (pathKey === 'bbox.ymin' && minVal !== undefined) stats.ymin = minVal;
    if (pathKey === 'bbox.ymax' && maxVal !== undefined) stats.ymax = maxVal;
  }
  if (stats.xmin === undefined || stats.xmax === undefined || stats.ymin === undefined || stats.ymax === undefined) {
    return null;
  }
  return stats as Bbox;
}

function normalizePostcode(countryCode: CountryCode, raw: string): string {
  const trimmed = raw.trim();
  if (countryCode === 'NL' && /^\d{4}[A-Za-z]{2}$/.test(trimmed)) {
    return `${trimmed.slice(0, 4)} ${trimmed.slice(4).toUpperCase()}`;
  }
  return trimmed;
}

function formatStreet(countryCode: CountryCode, houseNumber: string, streetName: string): string {
  return STREET_BEFORE_NUMBER_COUNTRIES.has(countryCode)
    ? `${streetName} ${houseNumber}`
    : `${houseNumber} ${streetName}`;
}

function resolveBuildingType(bldg: RawOvertureBuildingRow): OvertureBuildingType | null {
  const cls = (bldg.class || '').trim().toLowerCase() as OvertureBuildingType;
  if (ALLOWED_RESIDENTIAL_CLASSES.has(cls)) return cls;
  const sub = (bldg.subtype || '').trim().toLowerCase();
  if (sub === 'residential' && !cls) return 'residential';
  return null;
}

function isNonResidentialBuilding(bldg: RawOvertureBuildingRow): boolean {
  const sub = (bldg.subtype || '').trim().toLowerCase();
  const cls = (bldg.class || '').trim().toLowerCase();
  if (NON_RESIDENTIAL_SUBTYPES.has(sub)) return true;
  if (cls && !ALLOWED_RESIDENTIAL_CLASSES.has(cls as OvertureBuildingType)) return true;
  return false;
}

function timedFetch(timeoutMs = 45000, maxRetries = 2): typeof fetch {
  return async (input, init) => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const res = await fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(timeoutMs) });
        if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429)) return res;
        lastError = new Error(`HTTP ${res.status}`);
      } catch (error) {
        lastError = error;
      }
      if (attempt < maxRetries) {
        await new Promise(resolve => setTimeout(resolve, 800 * (attempt + 1)));
      }
    }
    throw lastError;
  };
}

function createLiveOvertureFetcher(releaseOverride?: string): OvertureAreaFetcher {
  interface StacIndexItem {
    collection: string;
    bbox: Bbox;
    assets?: { aws?: { href?: string }; azure?: { href?: string } };
  }
  const fetchWithTimeout = timedFetch(45000, 2);
  let indexPromise: Promise<{ release: string; addrItems: StacIndexItem[]; bldgItems: StacIndexItem[] }> | null = null;
  const parquetCache = new Map<string, Promise<{ file: Awaited<ReturnType<typeof asyncBufferFromUrl>>; metadata: Awaited<ReturnType<typeof parquetMetadataAsync>> }>>();

  async function loadIndex() {
    if (!indexPromise) {
      indexPromise = (async () => {
        let release = releaseOverride || '';
        if (!release) {
          const catRes = await fetchWithTimeout(OVERTURE_STAC_CATALOG_URL);
          if (!catRes.ok) {
            throw new Error(`Overture STAC catalog returned HTTP ${catRes.status}`);
          }
          const cat = await catRes.json() as { latest?: string };
          if (!cat.latest || !/^\d{4}-\d{2}-\d{2}\.\d+$/.test(cat.latest)) {
            throw new Error(`Overture STAC catalog missing valid latest release`);
          }
          release = cat.latest;
        }
        const indexUrl = `https://stac.overturemaps.org/${release}/collections.parquet`;
        const idxFile = await asyncBufferFromUrl({ url: indexUrl, fetch: fetchWithTimeout });
        const rows = await parquetReadObjects({
          file: idxFile,
          compressors,
          columns: ['collection', 'bbox', 'assets']
        }) as unknown as StacIndexItem[];
        return {
          release,
          addrItems: rows.filter(r => r.collection === 'address' && r.bbox && r.assets?.aws?.href),
          bldgItems: rows.filter(r => r.collection === 'building' && r.bbox && r.assets?.aws?.href)
        };
      })();
      indexPromise.catch(() => { indexPromise = null; });
    }
    return indexPromise;
  }

  function getParquet(url: string) {
    let cached = parquetCache.get(url);
    if (!cached) {
      cached = (async () => {
        const file = await asyncBufferFromUrl({ url, fetch: fetchWithTimeout });
        const metadata = await parquetMetadataAsync(file);
        return { file, metadata };
      })();
      cached.catch(() => { parquetCache.delete(url); });
      parquetCache.set(url, cached);
    }
    return cached;
  }

  async function queryParquet<T extends { bbox?: Bbox | null }>(url: string, columns: string[], bbox: Bbox, maxRowGroups = 2): Promise<T[]> {
    const { file, metadata } = await getParquet(url);
    const matches: T[] = [];
    let rowOffset = 0;
    let scanned = 0;
    for (const rg of metadata.row_groups) {
      const numRows = Number(rg.num_rows);
      const rgBox = extractRowGroupBbox(rg as any);
      if (!rgBox || intersectsBbox(rgBox, bbox)) {
        scanned++;
        if (scanned > maxRowGroups) break;
        const chunk = await parquetReadObjects({
          file,
          metadata,
          compressors,
          columns,
          rowStart: rowOffset,
          rowEnd: rowOffset + numRows
        }) as unknown as T[];
        for (const row of chunk) {
          if (row.bbox && intersectsBbox(row.bbox, bbox)) {
            matches.push(row);
          }
        }
      }
      rowOffset += numRows;
    }
    return matches;
  }

  return async (area: OvertureSyncArea): Promise<OvertureAreaData> => {
    try {
      const { release, addrItems, bldgItems } = await loadIndex();
      const matchedAddrItems = addrItems.filter(it => intersectsBbox(it.bbox, area.bbox));
      const matchedBldgItems = bldgItems.filter(it => intersectsBbox(it.bbox, area.bbox));
      if (matchedAddrItems.length === 0 || matchedBldgItems.length === 0) {
        throw new Error(`No Overture STAC partition found for ${area.countryCode}:${area.city}`);
      }
      const addrUrls = [matchedAddrItems[0].assets?.aws?.href, matchedAddrItems[0].assets?.azure?.href].filter((u): u is string => Boolean(u));
      const bldgUrls = [matchedBldgItems[0].assets?.aws?.href, matchedBldgItems[0].assets?.azure?.href].filter((u): u is string => Boolean(u));

      const queryWithFallback = async <T extends { bbox?: Bbox | null }>(urls: string[], columns: string[]): Promise<T[]> => {
        let lastErr: unknown;
        for (const url of urls) {
          try {
            return await queryParquet<T>(url, columns, area.bbox);
          } catch (err) {
            lastErr = err;
          }
        }
        throw lastErr;
      };

      const [addresses, buildings] = await Promise.all([
        queryWithFallback<RawOvertureAddressRow>(
          addrUrls,
          ['id', 'country', 'street', 'number', 'postcode', 'postal_city', 'address_levels', 'sources', 'bbox']
        ),
        queryWithFallback<RawOvertureBuildingRow>(
          bldgUrls,
          ['subtype', 'class', 'bbox']
        )
      ]);
      return { release, addresses, buildings };
    } catch (error) {
      throw new OvertureQueryUnavailableError(`${area.countryCode}:${area.city}`, error);
    }
  };
}

function buildStaticAddressKeys(): Set<string> {
  const existing = new Set<string>();
  const staticLists = [
    ...US_ADDRESSES,
    ...DE_ADDRESSES,
    ...FR_ADDRESSES,
    ...(EXTENDED_ADDRESSES.ES || []),
    ...(EXTENDED_ADDRESSES.NL || []),
    ...(EXTENDED_ADDRESSES.LU || [])
  ];
  for (const a of staticLists) {
    existing.add(addressKey(a.countryCode, a.street, a.city, a.state));
  }
  return existing;
}

function extractAreaCandidates(
  area: OvertureSyncArea,
  data: OvertureAreaData,
  seenIds: Set<string>,
  seenAddresses: Set<string>
): OvertureResidentialAddress[] {
  const residentialBuildings = data.buildings
    .map(b => ({ b, type: resolveBuildingType(b) }))
    .filter((x): x is { b: RawOvertureBuildingRow; type: OvertureBuildingType } => x.type !== null && Boolean(x.b.bbox));

  const nonResidentialBuildings = data.buildings.filter(b => Boolean(b.bbox) && isNonResidentialBuilding(b));

  const sortedAddresses = [...data.addresses].sort((a, b) => (a.id || '').localeCompare(b.id || ''));
  const selected: OvertureResidentialAddress[] = [];
  for (const row of sortedAddresses) {
    if (selected.length >= area.maxEntries) break;
    const id = row.id?.trim() || '';
    const country = row.country?.trim().toUpperCase() || '';
    const rawNumber = row.number?.trim() || '';
    const rawStreet = row.street?.trim() || '';
    const rawPostcode = row.postcode?.trim() || '';
    const source = row.sources?.[0];
    const license = source?.license?.trim() || '';
    const dataset = source?.dataset?.trim() || '';
    const bbox = row.bbox;

    if (!id || country !== area.countryCode || !bbox) continue;
    if (!ALLOWED_OVERTURE_LICENSES.has(license) || !dataset) continue;
    if (!/^\d+(?:[\/-][A-Za-z0-9]+)?[A-Za-z]?$/.test(rawNumber) || !rawStreet) continue;
    const streetLower = rawStreet.toLowerCase();
    if (EXCLUDED_STREET_KEYWORDS.some(kw => streetLower.includes(kw))) continue;

    const postcode = normalizePostcode(area.countryCode, rawPostcode);
    if (!isValidCountryPostcode(area.countryCode, postcode, { source: 'OvertureMaps' })) continue;

    const lat = Number(((bbox.ymin + bbox.ymax) / 2).toFixed(6));
    const lng = Number(((bbox.xmin + bbox.xmax) / 2).toFixed(6));
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;

    const probeBox = expandBbox(bbox, BUILDING_FACADE_TOLERANCE_DEG);
    const matchedRes = residentialBuildings.find(({ b }) => intersectsBbox(probeBox, b.bbox!));
    if (!matchedRes) continue;
    const conflictsNonRes = nonResidentialBuildings.some(b => intersectsBbox(bbox, b.bbox!));
    if (conflictsNonRes) continue;

    const street = formatStreet(area.countryCode, rawNumber, rawStreet);
    const city = area.city;
    const key = addressKey(area.countryCode, street, city, area.state);
    if (seenIds.has(id) || seenAddresses.has(key)) continue;

    seenIds.add(id);
    seenAddresses.add(key);
    selected.push({
      id,
      building: matchedRes.type,
      street,
      city,
      state: area.state,
      postcode,
      countryCode: area.countryCode,
      lat,
      lng,
      dataset,
      license,
      release: data.release
    });
  }

  return selected;
}

export async function syncOvertureResidential(
  fetcher: OvertureAreaFetcher = createLiveOvertureFetcher(),
  areas: readonly OvertureSyncArea[] = OVERTURE_AREAS
): Promise<OvertureResidentialAddress[]> {
  const seenIds = new Set<string>();
  const seenAddresses = buildStaticAddressKeys();
  const result: OvertureResidentialAddress[] = [];
  const batchSize = 2;

  for (let i = 0; i < areas.length; i += batchSize) {
    const batch = areas.slice(i, i + batchSize);
    const fetched = await Promise.all(batch.map(area => fetcher(area)));
    for (let j = 0; j < batch.length; j++) {
      const area = batch[j];
      const data = fetched[j];
      if (!data || !Array.isArray(data.addresses) || !Array.isArray(data.buildings) || !data.release) {
        throw new Error(`Invalid Overture Maps response for ${area.countryCode}:${area.city}`);
      }
      const selected = extractAreaCandidates(area, data, seenIds, seenAddresses);
      if (selected.length === 0) {
        throw new Error(`Overture Maps returned no valid open-license residential building addresses for ${area.countryCode}:${area.city}`);
      }
      result.push(...selected);
    }
  }

  return result.sort((a, b) => a.id.localeCompare(b.id));
}

export async function syncOvertureResidentialIfAvailable(
  fetcher?: OvertureAreaFetcher,
  areas?: readonly OvertureSyncArea[]
): Promise<OvertureResidentialAddress[] | null> {
  try {
    return await syncOvertureResidential(fetcher, areas);
  } catch (error) {
    if (error instanceof OvertureQueryUnavailableError) return null;
    throw error;
  }
}

export function assertOvertureSnapshotContinuity(
  previous: Array<Pick<OvertureResidentialAddress, 'id' | 'state' | 'countryCode'> & { release?: string }>,
  next: Array<Pick<OvertureResidentialAddress, 'id' | 'state' | 'countryCode'> & { release?: string }>
): void {
  const nextByScope = new Map<string, Set<string>>();
  const seenIds = new Set<string>();
  const previousScopes = new Map<string, string>();
  let maxPreviousRelease: string | null = null;
  for (const addr of previous) {
    previousScopes.set(addr.id, `${addr.countryCode}:${addr.state}`);
    if (addr.release && (!maxPreviousRelease || compareOvertureReleases(addr.release, maxPreviousRelease) > 0)) {
      maxPreviousRelease = addr.release;
    }
  }
  let minNextRelease: string | null = null;
  for (const addr of next) {
    if (seenIds.has(addr.id)) {
      throw new Error(`Duplicate Overture Maps object ${addr.id} in the next snapshot`);
    }
    seenIds.add(addr.id);
    if (addr.release && (!minNextRelease || compareOvertureReleases(addr.release, minNextRelease) < 0)) {
      minNextRelease = addr.release;
    }
    const scope = `${addr.countryCode}:${addr.state}`;
    const prevScope = previousScopes.get(addr.id);
    if (prevScope && prevScope !== scope) {
      throw new Error(`Overture Maps object ${addr.id} moved from ${prevScope} to ${scope}`);
    }
    const ids = nextByScope.get(scope) || new Set<string>();
    ids.add(addr.id);
    nextByScope.set(scope, ids);
  }

  const prevCounts = new Map<string, number>();
  for (const addr of previous) {
    const scope = `${addr.countryCode}:${addr.state}`;
    prevCounts.set(scope, (prevCounts.get(scope) || 0) + 1);
  }
  for (const [scope, prevCount] of prevCounts) {
    const nextCount = nextByScope.get(scope)?.size || 0;
    const minRequired = prevCount - Math.floor(prevCount * 0.1);
    if (nextCount < minRequired) {
      throw new Error(`Incomplete Overture Maps snapshot for ${scope}: got ${nextCount}/${prevCount} residential buildings`);
    }
  }
  if (maxPreviousRelease && minNextRelease && compareOvertureReleases(minNextRelease, maxPreviousRelease) < 0) {
    throw new Error(`Overture Maps snapshot release downgraded from ${maxPreviousRelease} to ${minNextRelease}`);
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  const t0 = Date.now();
  console.log(`🔄 Fetching Overture Maps open-license residential addresses across ${OVERTURE_AREAS.length} areas...`);
  syncOvertureResidential()
    .then(records => {
      const targetPath = path.resolve(__dirname, '../src/data/addresses/overtureResidential.json');
      fs.writeFileSync(targetPath, JSON.stringify(records, null, 2) + '\n', 'utf-8');
      const byScope: Record<string, number> = {};
      for (const r of records) {
        const k = `${r.countryCode}:${r.state}`;
        byScope[k] = (byScope[k] || 0) + 1;
      }
      console.log(`✅ Saved ${records.length} Overture Maps residential addresses in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      console.log('   Scopes:', byScope);
      console.log('   Licenses:', [...new Set(records.map(r => r.license))]);
      console.log('   Release:', [...new Set(records.map(r => r.release))]);
    })
    .catch(err => {
      console.error('❌ Overture Maps sync failed:', err);
      process.exit(1);
    });
}
