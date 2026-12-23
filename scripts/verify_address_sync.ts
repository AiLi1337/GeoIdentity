import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AREAS, syncOsmApartments, syncOsmApartmentsIfAvailable, assertOsmSnapshotContinuity, type OsmSyncArea } from './osmAddressSync';
import {
  OVERTURE_AREAS,
  ALLOWED_OVERTURE_LICENSES,
  DEFAULT_OVERTURE_RELEASE,
  OvertureQueryUnavailableError,
  compareOvertureReleases,
  syncOvertureResidential,
  syncOvertureResidentialIfAvailable,
  assertOvertureSnapshotContinuity,
  type OvertureSyncArea
} from './overtureAddressSync';
import { buildRefreshedMetadata, computeAddressMetadataStats, writeJsonFilesAtomically } from './dailySyncAddresses';
import currentSnapshot from '../src/data/addresses/osmApartments.json';
import currentOvertureSnapshot from '../src/data/addresses/overtureResidential.json';
import currentMetadata from '../src/data/addresses/metadata.json';

const valid = (id: number, tags: Record<string, string> = {}, lat = 39.7448, lon = -75.5477) => ({
  type: 'way', id, center: { lat, lon },
  tags: {
    building: 'apartments', 'addr:housenumber': '902',
    'addr:street': 'North Market Street', 'addr:city': 'Wilmington',
    'addr:state': 'DE', 'addr:postcode': '19801', ...tags
  }
});

const testAreas: OsmSyncArea[] = [
  { countryCode: 'US', city: 'Wilmington', state: 'DE', bbox: '39.73,-75.57,39.76,-75.53', buildings: 'apartments', requireCityTag: true, postcodeFormat: 'us5' },
  { countryCode: 'US', city: 'Portland', state: 'OR', bbox: '45.515,-122.69,45.53,-122.675', buildings: 'apartments', requireCityTag: true, postcodeFormat: 'us5' },
  { countryCode: 'US', city: 'Portland', state: 'OR', bbox: '45.512,-122.694,45.514,-122.692', buildings: 'apartments|residential|house|detached|semidetached_house|terrace', requireCityTag: true, postcodeFormat: 'us5' },
  { countryCode: 'HK', city: '中西區 (Central & Western)', state: 'CW', bbox: '22.280,114.136,22.288,114.152', buildings: 'apartments|residential|house', requireCityTag: false, postcodeFormat: 'none' },
  { countryCode: 'TW', city: "大安區 (Da'an Dist)", state: 'TPE', bbox: '25.024,121.531,25.031,121.539', buildings: 'apartments|residential|house', requireCityTag: false, postcodeFormat: 'tw3to6' }
];

const fetchOk = async (url: string) => ({
  ok: true,
  json: async () => ({ elements: url.includes('45.512')
    ? [valid(7, { building: 'detached', 'addr:housenumber': '1441', 'addr:street': 'Southwest College Street', 'addr:city': 'Portland', 'addr:state': '', 'addr:postcode': '97201' }, 45.513, -122.693),
      valid(8, { building: 'retail', 'addr:city': 'Portland', 'addr:postcode': '97201' }, 45.513, -122.693),
      valid(9, { building: 'house', 'addr:city': 'Portland', 'addr:state': 'WA', 'addr:postcode': '97201' }, 45.513, -122.693),
      { ...valid(10, { building: 'house', 'addr:city': 'Portland', 'addr:state': 'OR', 'addr:postcode': '97201' }, 45.513, -122.693), type: 'node' }]
    : url.includes('45.515')
    ? [valid(6, { 'addr:city': 'Portland', 'addr:state': 'OR', 'addr:postcode': '97205' }, 45.522, -122.685)]
    : url.includes('22.280')
    ? [valid(11, { building: 'apartments', 'addr:housenumber': '88', 'addr:street': '般咸道 Bonham Road', 'addr:city': '', 'addr:state': '', 'addr:postcode': '' }, 22.284, 114.140)]
    : url.includes('25.024')
    ? [valid(12, { building: 'house', 'addr:housenumber': '4', 'addr:street': '和平東路二段76巷', 'addr:city': '臺北市', 'addr:state': '', 'addr:postcode': '106' }, 25.025, 121.535)]
    : [valid(2), valid(2), valid(3, { 'addr:postcode': '' }),
      valid(4, { building: 'retail' }), valid(5, { 'addr:city': 'Elsewhere' })] })
});

const result = await syncOsmApartments(fetchOk, testAreas);
assert.throws(() => assertOsmSnapshotContinuity(currentSnapshot as any, result),
  /Incomplete OpenStreetMap snapshot/, 'a partial but valid Overpass response cannot replace the current snapshot');
const oregonSnapshot = currentSnapshot.filter((address: any) => (address.countryCode || 'US') === 'US' && address.state === 'OR');
const oregonWithOneRetired = currentSnapshot.filter((address: any) => address.id !== oregonSnapshot[0].id);
assert.doesNotThrow(() => assertOsmSnapshotContinuity(currentSnapshot as any, oregonWithOneRetired as any),
  'a large scope may tolerate one retired OSM object');

// Country+state continuity isolation: dropping HK:CW > 10% fails even if US is intact
const hkCwSnapshot = currentSnapshot.filter((a: any) => a.countryCode === 'HK' && a.state === 'CW');
assert(hkCwSnapshot.length >= 2, 'HK:CW exists in current snapshot');
const withoutHkCw = currentSnapshot.filter((a: any) => !(a.countryCode === 'HK' && a.state === 'CW'));
assert.throws(() => assertOsmSnapshotContinuity(currentSnapshot as any, withoutHkCw as any),
  /Incomplete OpenStreetMap snapshot for HK:CW/, 'continuity guard isolates country+state for non-US regions');

const hszSnapshot = currentSnapshot.filter((address: any) => address.countryCode === 'TW' && address.state === 'HSZ');
const withoutOneHsz = currentSnapshot.filter((address: any) => address.id !== hszSnapshot[0].id);
assert.throws(() => assertOsmSnapshotContinuity(currentSnapshot as any, withoutOneHsz as any),
  /Incomplete OpenStreetMap snapshot for TW:HSZ/, 'a small scope cannot silently lose half its records');

const excessiveLoss = Math.floor(oregonSnapshot.length * 0.1) + 1;
const snapshotWithLoss = currentSnapshot.filter((address: any) => !((address.countryCode || 'US') === 'US' && address.state === 'OR')).concat(
  oregonSnapshot.slice(excessiveLoss)
);
assert.throws(() => assertOsmSnapshotContinuity(currentSnapshot as any, snapshotWithLoss as any),
  /Incomplete OpenStreetMap snapshot for US:OR/, 'a drop above ten percent in one country+state requires review');

// Moving more than the allowed loss into another scope must still fail. A global retained-ID set would miss this.
const migratedIds = new Set(oregonSnapshot.slice(0, excessiveLoss).map((address: any) => address.id));
const crossScopeMigration = currentSnapshot.map((address: any) =>
  migratedIds.has(address.id) ? { ...address, state: 'WA' } : address
);
assert.throws(() => assertOsmSnapshotContinuity(currentSnapshot as any, crossScopeMigration as any),
  /moved from US:OR to US:WA/, 'continuity rejects objects migrating between country+state scopes');

assert.equal(result.length, 5);
assert.equal(result[0].id, 'way/11');
assert.equal(result[0].countryCode, 'HK');
assert.equal(result[0].postcode, '');
assert.equal(result[1].id, 'way/12');
assert.equal(result[1].countryCode, 'TW');
assert.equal(result[1].street, '和平東路二段76巷4號');
assert.equal(result[2].id, 'way/2');
assert.equal(result[2].street, '902 North Market Street');
assert.equal(result[3].state, 'OR');
assert.equal(result[4].building, 'detached');
assert.equal(result[4].state, 'OR');
assert.equal(result[4].street, '1441 Southwest College Street');

// Overpass bbox filtering selects ways that intersect an area; a building center can remain just outside it.
const outsideCenterArea: OsmSyncArea[] = [
  { countryCode: 'US', city: 'Wilmington', state: 'DE', bbox: '39.73,-75.57,39.76,-75.53', buildings: 'apartments', requireCityTag: true, postcodeFormat: 'us5' }
];
const outsideCenterResult = await syncOsmApartments(
  async () => ({ ok: true, json: async () => ({ elements: [valid(21, {}, 39.729, -75.571)] }) }),
  outsideCenterArea
);
assert.equal(outsideCenterResult.length, 1, 'a way chosen by bbox may have an outside center and must not be discarded');
const invalidCoordinateResult = await syncOsmApartments(
  async () => ({ ok: true, json: async () => ({ elements: [valid(22), valid(23, {}, 91, 200)] }) }),
  outsideCenterArea
);
assert.equal(invalidCoordinateResult.length, 1, 'global coordinates outside latitude/longitude bounds are rejected');
assert.equal(invalidCoordinateResult[0].id, 'way/22');

const sourceUseResult = await syncOsmApartments(
  async () => ({ ok: true, json: async () => ({ elements: [
    valid(30, { 'addr:housenumber': '930' }),
    valid(31, { 'addr:housenumber': '931', tourism: 'hotel' }),
    valid(32, { 'addr:housenumber': '932', amenity: 'bank' }),
    valid(33, { 'addr:housenumber': '933', 'addr:country': 'CA' }),
    valid(34, { 'addr:housenumber': '934', 'addr:country': ' us ' })
  ] }) }),
  outsideCenterArea
);
assert.deepEqual(sourceUseResult.map(address => address.id), ['way/30', 'way/34'],
  'residential building tags do not override hotel/bank use or an explicit foreign country');

assert.deepEqual(await syncOsmApartments(fetchOk, testAreas), result);
assert.deepEqual(await syncOsmApartments(async (url, opts) => {
  if (url.startsWith('https://overpass-api.de/')) return { ok: false, status: 504, json: async () => ({}) };
  return fetchOk(url);
}, testAreas), result, 'a transient 504 should use the second Overpass endpoint');

// A stale published log is reconciled instead of preserving contradictory metadata.
const prevMeta = {
  version: 'v2026.09.26.22',
  lastUpdated: '2026-09-26T02:44:08.191Z',
  lastUpdatedFormattedZh: '2026-09-26 02:44:08 (UTC)',
  lastUpdatedFormattedEn: '2026-09-26 02:44:08 UTC',
  syncLogs: [{ timestamp: '2026-09-26T02:44:08.191Z', action: 'DAILY_AUTOMATED_SYNC', status: 'SUCCESS', message: 'kept' }]
};
const offlineRefreshed = buildRefreshedMetadata(currentSnapshot as any, prevMeta, false, new Date('2026-11-20T00:00:00Z'));
assert.equal(offlineRefreshed.lastUpdated, prevMeta.lastUpdated, 'statistics reconciliation must preserve the actual OSM fetch timestamp');
assert.equal(offlineRefreshed.metadataUpdatedAt, '2026-11-20T00:00:00.000Z', 'metadata reconciliation has its own timestamp');
assert.equal(offlineRefreshed.stats.totalOsmBuildings, currentSnapshot.length);
assert.equal(offlineRefreshed.syncLogs.at(-1)?.action, 'SNAPSHOT_STATISTICS_RECONCILED');
assert.match(offlineRefreshed.syncLogs.at(-1)?.message || '', /OpenStreetMap 快照/);

const alreadyReconciled = buildRefreshedMetadata(currentSnapshot as any, offlineRefreshed, false, new Date('2026-11-21T00:00:00Z'));
assert.equal(alreadyReconciled.lastUpdated, offlineRefreshed.lastUpdated, 'consistent metadata keeps its last publication timestamp');
assert.equal(alreadyReconciled.metadataUpdatedAt, offlineRefreshed.metadataUpdatedAt, 'consistent metadata keeps its reconciliation timestamp');
assert.equal(alreadyReconciled.syncLogs.length, offlineRefreshed.syncLogs.length, 'consistent metadata does not append duplicate logs');

const staleCountryMetadata = structuredClone(offlineRefreshed);
staleCountryMetadata.countryBreakdown.HK.landmarkCount--;
staleCountryMetadata.countryBreakdown.TW.landmarkCount++;
const correctedCountryMetadata = buildRefreshedMetadata(
  currentSnapshot as any, staleCountryMetadata, false, new Date('2026-11-21T00:00:00Z')
);
assert.deepEqual(correctedCountryMetadata.stats, staleCountryMetadata.stats,
  'country distribution can change without changing the global totals');
assert.equal(correctedCountryMetadata.metadataUpdatedAt, '2026-11-21T00:00:00.000Z',
  'corrected country distribution gets a new publication timestamp');
assert.notEqual(correctedCountryMetadata.version, staleCountryMetadata.version);
assert.equal(correctedCountryMetadata.lastUpdated, staleCountryMetadata.lastUpdated,
  'country statistics refresh does not invent an OSM fetch');
assert.equal(correctedCountryMetadata.syncLogs.length, staleCountryMetadata.syncLogs.length + 1);
const sameDayCorrection = buildRefreshedMetadata(
  currentSnapshot as any, staleCountryMetadata, false, new Date('2026-11-20T01:00:00Z')
);
assert.notEqual(sameDayCorrection.version, staleCountryMetadata.version,
  'a second statistics publication on the same day receives a new version');

const currentReconciled = buildRefreshedMetadata(currentSnapshot as any, currentMetadata as any, false, new Date('2026-11-20T03:00:00Z'));
assert.equal(currentReconciled.stats.totalOsmBuildings, currentSnapshot.length);
assert.equal(currentReconciled.lastUpdated, currentMetadata.lastUpdated, 'published metadata preserves the OSM fetch timestamp');
assert.equal(currentReconciled.metadataUpdatedAt, currentMetadata.metadataUpdatedAt, 'published metadata preserves its reconciliation timestamp');
assert.match(currentReconciled.syncLogs.at(-1)?.message || '',
  new RegExp(`OpenStreetMap[^。]*${currentSnapshot.length} 处`));

const invalidHkSnapshot = [
  ...(currentSnapshot as any[]),
  { ...(currentSnapshot as any[]).find(address => address.countryCode === 'HK'), id: 'way/900000001', postcode: '123456' }
];
assert.equal(computeAddressMetadataStats(invalidHkSnapshot as any).coordinateErrors, 1,
  'Hong Kong must keep an empty postcode rather than exempting any non-empty value');
assert.throws(
  () => buildRefreshedMetadata(invalidHkSnapshot as any, currentMetadata as any, false, new Date('2026-11-20T03:00:00Z')),
  /invalid address records/,
  'metadata publication refuses a Hong Kong fake postcode'
);

const scopes = new Set(AREAS.map(area => `${area.countryCode}:${area.state}`));
for (const address of currentSnapshot as any[]) {
  const scope = `${address.countryCode || 'US'}:${address.state}`;
  assert(scopes.has(scope), `snapshot scope ${scope} has an AREA configuration`);
  const matchingArea = AREAS.find(area =>
    `${area.countryCode}:${area.state}` === scope &&
    area.buildings.split('|').includes(address.building)
  );
  assert(matchingArea,
    `snapshot building type ${address.building} remains accepted for ${scope}`);
}

// A two-file publication must roll both files back if the second rename fails.
const atomicDir = fs.mkdtempSync(path.join(os.tmpdir(), 'geo-address-atomic-'));
const firstPath = path.join(atomicDir, 'first.json');
const secondPath = path.join(atomicDir, 'second.json');
const atomicFileOps = {
  existsSync: fs.existsSync,
  writeFileSync: (filePath: string, contents: string) => fs.writeFileSync(filePath, contents, 'utf-8'),
  copyFileSync: fs.copyFileSync,
  renameSync: fs.renameSync,
  unlinkSync: fs.unlinkSync
};
try {
  fs.writeFileSync(firstPath, '{"old":1}\n');
  fs.writeFileSync(secondPath, '{"old":2}\n');
  writeJsonFilesAtomically([
    { path: firstPath, contents: '{"new":1}\n' },
    { path: secondPath, contents: '{"new":2}\n' }
  ]);
  assert.equal(fs.readFileSync(firstPath, 'utf-8'), '{"new":1}\n');
  assert.equal(fs.readFileSync(secondPath, 'utf-8'), '{"new":2}\n');

  fs.writeFileSync(firstPath, '{"stable":1}\n');
  fs.writeFileSync(secondPath, '{"stable":2}\n');
  let renameCalls = 0;
  assert.throws(() => writeJsonFilesAtomically([
    { path: firstPath, contents: '{"changed":1}\n' },
    { path: secondPath, contents: '{"changed":2}\n' }
  ], {
    ...atomicFileOps,
    renameSync: (sourcePath, targetPath) => {
      renameCalls++;
      if (renameCalls === 2) throw new Error('simulated second-file failure');
      fs.renameSync(sourcePath, targetPath);
    }
  }), /simulated second-file failure/);
  assert.equal(fs.readFileSync(firstPath, 'utf-8'), '{"stable":1}\n', 'failed pair publication restores the first file');
  assert.equal(fs.readFileSync(secondPath, 'utf-8'), '{"stable":2}\n', 'failed pair publication leaves the second file unchanged');
  assert.equal(fs.readdirSync(atomicDir).filter(name => /\.(tmp|bak)-/.test(name)).length, 0);

  let failedRestoreBackup = '';
  assert.throws(() => writeJsonFilesAtomically([
    { path: firstPath, contents: '{"changed":1}\n' },
    { path: secondPath, contents: '{"changed":2}\n' }
  ], {
    ...atomicFileOps,
    renameSync: (sourcePath, targetPath) => {
      if (sourcePath.startsWith(`${secondPath}.tmp-`)) throw new Error('publication denied');
      if (sourcePath.startsWith(`${firstPath}.bak-`)) {
        failedRestoreBackup = sourcePath;
        throw new Error('backup temporarily locked');
      }
      fs.renameSync(sourcePath, targetPath);
    }
  }), (error: unknown) => {
    assert(error instanceof AggregateError, 'publish and restore errors are both observable');
    assert.match(error.errors[0].message, /publication denied/);
    assert.match(error.errors[1].cause.message, /backup temporarily locked/);
    return true;
  });
  assert.equal(fs.readFileSync(firstPath, 'utf-8'), '{"changed":1}\n',
    'failed restore does not delete the currently published file');
  assert.equal(fs.readFileSync(failedRestoreBackup, 'utf-8'), '{"stable":1}\n',
    'failed restore keeps the original snapshot in its backup');
  assert.equal(fs.readFileSync(secondPath, 'utf-8'), '{"stable":2}\n');

  assert.throws(() => writeJsonFilesAtomically([
    { path: firstPath, contents: '{"next":1}\n' },
    { path: secondPath, contents: '{"next":2}\n' }
  ], {
    ...atomicFileOps,
    copyFileSync: () => { throw new Error('backup write denied'); },
    unlinkSync: filePath => {
      if (filePath.startsWith(`${secondPath}.tmp-`)) throw new Error('staging file locked');
      fs.unlinkSync(filePath);
    }
  }), (error: unknown) => {
    assert(error instanceof AggregateError, 'cleanup failure does not mask the publication error');
    assert.match(error.errors[0].message, /backup write denied/);
    assert.match(error.errors[1].cause.message, /staging file locked/);
    return true;
  });
} finally {
  const resolvedAtomicDir = fs.realpathSync(atomicDir);
  assert.equal(path.dirname(resolvedAtomicDir), fs.realpathSync(os.tmpdir()));
  assert(path.basename(resolvedAtomicDir).startsWith('geo-address-atomic-'));
  fs.rmSync(resolvedAtomicDir, { recursive: true, force: true });
}

await assert.rejects(
  syncOsmApartments(async () => { throw new Error('network unavailable'); }, testAreas),
  /OpenStreetMap query for Wilmington failed/
);
assert.equal(await syncOsmApartmentsIfAvailable(async () => { throw new Error('network unavailable'); }, testAreas), null,
  'an upstream outage skips this run without publishing a new snapshot');
assert.equal(await syncOsmApartmentsIfAvailable(async () => ({ ok: false, status: 406, json: async () => ({}) }), testAreas), null,
  'HTTP 406 from both endpoints preserves the existing snapshot');
assert.equal(await syncOsmApartmentsIfAvailable(async () => ({
  ok: true,
  headers: { get: (name: string) => name.toLowerCase() === 'content-type' ? 'application/osm3s+xml; charset=utf-8' : null },
  json: async () => { throw new SyntaxError('Unexpected token \'<\', "<?xml vers"... is not valid JSON'); }
}), testAreas), null, 'HTTP 200 XML/HTML Overpass error page from both endpoints preserves the existing snapshot');
assert.equal(await syncOsmApartmentsIfAvailable(async () => ({
  ok: true,
  json: async () => { throw new SyntaxError('Unexpected token \'<\', "<?xml vers"... is not valid JSON'); }
}), testAreas), null, 'HTTP 200 XML error page without content-type header still degrades gracefully');
assert.deepEqual(await syncOsmApartments(async (url) => {
  if (url.startsWith('https://overpass-api.de/')) {
    return { ok: true, json: async () => ({ elements: [], remark: 'runtime error: Query timed out in "query" at line 1 after 25 seconds.' }) };
  }
  return fetchOk(url);
}, testAreas), result, 'Overpass runtime timeout remark falls back to the second endpoint');
await assert.rejects(syncOsmApartmentsIfAvailable(async () => ({ ok: true, json: async () => ({ elements: 'invalid' }) }), testAreas),
  /Invalid OpenStreetMap response/, 'malformed data must still fail the run');
await assert.rejects(syncOsmApartmentsIfAvailable(async () => ({ ok: true, json: async () => { throw new SyntaxError('invalid JSON'); } }), testAreas),
  /invalid JSON/, 'an HTTP 200 with malformed JSON must fail the run');
await assert.rejects(syncOsmApartmentsIfAvailable(async () => ({ ok: false, status: 400, json: async () => ({}) }), testAreas),
  /HTTP 400/, 'a malformed query must fail rather than silently skip');
await assert.rejects(syncOsmApartments(async () => ({ ok: true, json: async () => ({ elements: [] }) }), testAreas),
  /no valid residential building addresses for Wilmington/);

// New-country postcode validation, optional missing-tag retention, and addr:city preservation
const europeSyncAreas: OsmSyncArea[] = [
  { countryCode: 'BE', city: 'Antwerpen', state: 'VAN', bbox: '51.192,4.427,51.200,4.435', buildings: 'apartments|residential|house', requireCityTag: false, postcodeFormat: 'country', allowMissingPostcode: true },
  { countryCode: 'SE', city: 'Goteborg', state: 'O', bbox: '57.690,11.918,57.698,11.926', buildings: 'apartments|residential|house', requireCityTag: false, postcodeFormat: 'country', allowMissingPostcode: true },
  { countryCode: 'PL', city: 'Warszawa', state: '14', bbox: '52.220,21.011,52.228,21.019', buildings: 'apartments|residential|house', requireCityTag: false, postcodeFormat: 'country', allowMissingPostcode: false }
];
const europeSynced = await syncOsmApartments(async (url: string) => ({
  ok: true,
  json: async () => ({
    elements: url.includes('51.192')
      ? [
          valid(51, { building: 'house', 'addr:housenumber': '54', 'addr:street': 'Arthur Sterckstraat', 'addr:city': 'Berchem', 'addr:postcode': '' }, 51.197, 4.429),
          valid(52, { building: 'house', 'addr:housenumber': '55', 'addr:street': 'Conflict Bank Street', 'addr:city': 'Berchem', 'addr:postcode': '', amenity: 'bank' }, 51.197, 4.429),
          valid(53, { building: 'house', 'addr:housenumber': '56', 'addr:street': 'Foreign Street', 'addr:city': 'Berchem', 'addr:postcode': '', 'addr:country': 'NL' }, 51.197, 4.429)
        ]
      : url.includes('57.690')
        ? [
            valid(54, { building: 'apartments', 'addr:housenumber': '12', 'addr:street': 'Kabelgatan', 'addr:city': 'Göteborg', 'addr:postcode': '414 57' }, 57.691, 11.925),
            valid(55, { building: 'apartments', 'addr:housenumber': '14', 'addr:street': 'Bad Post Street', 'addr:city': 'Göteborg', 'addr:postcode': '999' }, 57.691, 11.925)
          ]
        : [
            valid(56, { building: 'apartments', 'addr:housenumber': '3', 'addr:street': 'Poznańska', 'addr:city': 'Warszawa', 'addr:postcode': '00-680' }, 52.223, 21.012),
            valid(57, { building: 'apartments', 'addr:housenumber': '5', 'addr:street': 'Missing Required Zip', 'addr:city': 'Warszawa', 'addr:postcode': '' }, 52.223, 21.012)
          ]
  })
}), europeSyncAreas);
assert.equal(europeSynced.length, 3);
assert.equal(europeSynced.find(a => a.id === 'way/51')?.city, 'Berchem', 'preserves original addr:city instead of overwriting with query scope');
assert.equal(europeSynced.find(a => a.id === 'way/51')?.postcodeStatus, 'missing-original-tag');
assert.equal(europeSynced.find(a => a.id === 'way/54')?.postcode, '414 57', 'preserves Swedish space-separated postcode');
assert.equal(europeSynced.find(a => a.id === 'way/56')?.postcode, '00-680', 'preserves Polish leading-zero hyphenated postcode');

const unverifiedEmptySnapshot = [
  ...(currentSnapshot as any[]).map(a => a.id === 'way/331595545' ? { ...a, postcodeStatus: undefined } : a)
];
assert.equal(computeAddressMetadataStats(unverifiedEmptySnapshot as any).coordinateErrors, 1,
  'empty non-HK postcode without missing-original-tag evidence fails metadata validation');

// Dual house-number and new 8 European country validation
const expansionSyncAreas: OsmSyncArea[] = [
  { countryCode: 'CZ', city: 'Praha', state: '10', bbox: '50.046,14.523,50.049,14.528', buildings: 'apartments|residential|house', requireCityTag: false, postcodeFormat: 'country', allowMissingPostcode: false },
  { countryCode: 'SK', city: 'Košice', state: 'KI', bbox: '48.726,21.246,48.731,21.254', buildings: 'apartments|residential|house', requireCityTag: false, postcodeFormat: 'country', allowMissingPostcode: false },
  { countryCode: 'LV', city: 'Rīga', state: 'RIX', bbox: '56.957,24.122,56.962,24.130', buildings: 'apartments|residential|house', requireCityTag: false, postcodeFormat: 'country', allowMissingPostcode: false },
  { countryCode: 'TR', city: 'Ankara', state: '06', bbox: '39.8505,32.6395,39.8630,32.6480', buildings: 'apartments|residential|house', requireCityTag: false, postcodeFormat: 'country', allowMissingPostcode: false }
];
const expansionSynced = await syncOsmApartments(async (url: string) => ({
  ok: true,
  json: async () => ({
    elements: url.includes('50.046')
      ? [valid(61, { building: 'residential', 'addr:housenumber': '1247/26', 'addr:street': 'Dobropolská', 'addr:city': '', 'addr:postcode': '10200' }, 50.047, 14.526)]
      : url.includes('48.726')
        ? [valid(62, { building: 'apartments', 'addr:housenumber': '61/4A', 'addr:street': 'Hviezdoslavova', 'addr:city': 'Košice', 'addr:postcode': '04001' }, 48.728, 21.250)]
        : url.includes('39.8505')
          ? [
              valid(65, { building: 'apartments', 'addr:housenumber': '1/B', 'addr:street': 'Mehmet Rifat Börekçi Cd.', 'addr:city': 'Ankara', 'addr:postcode': '06810' }, 39.855, 32.643),
              valid(66, { building: 'apartments', 'addr:housenumber': '3-5', 'addr:street': 'Zincirli Köşk Sokağı', 'addr:city': 'İstanbul', 'addr:postcode': '34728' }, 40.967, 29.073),
              valid(67, { building: 'apartments', 'addr:housenumber': '9', 'addr:street': 'Bad TR Post', 'addr:city': 'Ankara', 'addr:postcode': '068' }, 39.855, 32.643)
            ]
        : [
            valid(63, { building: 'apartments', 'addr:housenumber': '9', 'addr:street': 'Miera iela', 'addr:city': 'Rīga', 'addr:postcode': 'LV-1001' }, 56.959, 24.125),
            valid(64, { building: 'apartments', 'addr:housenumber': '10', 'addr:street': 'Bad LV Post', 'addr:city': 'Rīga', 'addr:postcode': '1001' }, 56.959, 24.125)
          ]
  })
}), expansionSyncAreas);
assert.equal(expansionSynced.length, 5);
assert.equal(expansionSynced.find(a => a.id === 'way/61')?.street, 'Dobropolská 1247/26');
assert.equal(expansionSynced.find(a => a.id === 'way/61')?.city, 'Praha');
assert.equal(expansionSynced.find(a => a.id === 'way/62')?.street, 'Hviezdoslavova 61/4A');
assert.equal(expansionSynced.find(a => a.id === 'way/63')?.postcode, 'LV-1001');
assert.equal(expansionSynced.find(a => a.id === 'way/65')?.postcode, '06810');
assert.equal(expansionSynced.find(a => a.id === 'way/66')?.street, 'Zincirli Köşk Sokağı 3-5');

// Overture Maps first-party sync: license filter, residential cross-check, postcode normalization, continuity, and outage fallback
const mockOvertureAreas: OvertureSyncArea[] = [
  { countryCode: 'FR', city: 'Paris', state: 'IDF', bbox: { xmin: 2.33, ymin: 48.83, xmax: 2.34, ymax: 48.84 }, maxEntries: 5 },
  { countryCode: 'NL', city: 'Amsterdam', state: 'NH', bbox: { xmin: 4.86, ymin: 52.35, xmax: 4.88, ymax: 52.36 }, maxEntries: 5 }
];
const mockOvertureData = await syncOvertureResidential(async (area) => {
  if (area.countryCode === 'FR') {
    return {
      release: DEFAULT_OVERTURE_RELEASE,
      buildings: [
        { subtype: 'residential', class: 'apartments', bbox: { xmin: 2.3340, ymin: 48.8340, xmax: 2.3345, ymax: 48.8345 } },
        { subtype: 'commercial', class: 'hotel', bbox: { xmin: 2.3360, ymin: 48.8360, xmax: 2.3365, ymax: 48.8365 } },
        { subtype: 'residential', class: 'dormitory', bbox: { xmin: 2.3370, ymin: 48.8370, xmax: 2.3375, ymax: 48.8375 } }
      ],
      addresses: [
        // Valid open-license apartment
        { id: 'ov-fr-1', country: 'FR', number: '12A', street: 'Rue Froidevaux', postcode: '75014', sources: [{ dataset: 'fr/75/statewide', license: 'etalab-2.0' }], bbox: { xmin: 2.3342, ymin: 48.8342, xmax: 2.3342, ymax: 48.8342 } },
        // Rejected: proprietary license
        { id: 'ov-fr-2', country: 'FR', number: '14', street: 'Rue Froidevaux', postcode: '75014', sources: [{ dataset: 'fr/private', license: 'LicenseRef-Proprietary' }], bbox: { xmin: 2.3342, ymin: 48.8342, xmax: 2.3342, ymax: 48.8342 } },
        // Rejected: hotel building
        { id: 'ov-fr-3', country: 'FR', number: '16', street: 'Rue Hotel', postcode: '75014', sources: [{ dataset: 'fr/75/statewide', license: 'etalab-2.0' }], bbox: { xmin: 2.3362, ymin: 48.8362, xmax: 2.3362, ymax: 48.8362 } },
        // Rejected: dormitory
        { id: 'ov-fr-4', country: 'FR', number: '18', street: 'Rue Dorm', postcode: '75014', sources: [{ dataset: 'fr/75/statewide', license: 'etalab-2.0' }], bbox: { xmin: 2.3372, ymin: 48.8372, xmax: 2.3372, ymax: 48.8372 } },
        // Rejected: invalid postcode
        { id: 'ov-fr-5', country: 'FR', number: '20', street: 'Rue BadZip', postcode: '750', sources: [{ dataset: 'fr/75/statewide', license: 'etalab-2.0' }], bbox: { xmin: 2.3342, ymin: 48.8342, xmax: 2.3342, ymax: 48.8342 } }
      ]
    };
  }
  return {
    release: DEFAULT_OVERTURE_RELEASE,
    buildings: [
      { subtype: 'residential', class: 'house', bbox: { xmin: 4.8700, ymin: 52.3540, xmax: 4.8705, ymax: 52.3545 } }
    ],
    addresses: [
      { id: 'ov-nl-1', country: 'NL', number: '63', street: 'De Lairessestraat', postcode: '1071NT', sources: [{ dataset: 'BAG Light', license: 'CC0-1.0' }], bbox: { xmin: 4.8702, ymin: 52.3542, xmax: 4.8702, ymax: 52.3542 } },
      // Rejected: excluded street keyword ("station")
      { id: 'ov-nl-2', country: 'NL', number: '65', street: 'Stationssingel', postcode: '3033HA', sources: [{ dataset: 'BAG Light', license: 'CC0-1.0' }], bbox: { xmin: 4.8702, ymin: 52.3542, xmax: 4.8702, ymax: 52.3542 } }
    ]
  };
}, mockOvertureAreas);

assert.equal(mockOvertureData.length, 2, 'Overture filter keeps only open-license residential buildings with valid postcodes');
assert.equal(mockOvertureData.find(a => a.id === 'ov-fr-1')?.street, '12A Rue Froidevaux');
assert.equal(mockOvertureData.find(a => a.id === 'ov-nl-1')?.street, 'De Lairessestraat 63');
assert.equal(mockOvertureData.find(a => a.id === 'ov-nl-1')?.postcode, '1071 NT', 'Dutch postcode is normalized with space');
assert.equal(
  await syncOvertureResidentialIfAvailable(async () => { throw new OvertureQueryUnavailableError('FR:Paris', new Error('timeout')); }, mockOvertureAreas),
  null,
  'Overture upstream outage skips cleanly without replacing snapshot'
);
assert.throws(
  () => assertOvertureSnapshotContinuity(currentOvertureSnapshot as any, mockOvertureData),
  /Incomplete Overture Maps snapshot/,
  'partial Overture response cannot replace current snapshot'
);
assert(compareOvertureReleases('2026-11-18.0', '2026-12-16.0') < 0, 'older Overture release sorts before newer release');
assert(compareOvertureReleases('2026-12-16.2', '2026-12-16.10') < 0, 'Overture release patch numbers compare numerically');
const downgradedOverture = (currentOvertureSnapshot as any[]).map(addr => ({ ...addr, release: '2026-11-18.0' }));
assert.throws(
  () => assertOvertureSnapshotContinuity(currentOvertureSnapshot as any, downgradedOverture),
  /release downgraded/,
  'Overture continuity refuses to downgrade to an older release'
);
assert.doesNotThrow(
  () => assertOvertureSnapshotContinuity(currentOvertureSnapshot as any, currentOvertureSnapshot as any),
  'same-release Overture snapshot passes continuity check'
);
let transientAttempts = 0;
assert.deepEqual(
  await syncOsmApartments(async (url) => {
    transientAttempts++;
    if (transientAttempts <= 2) return { ok: false, status: 502, json: async () => ({}) };
    return fetchOk(url);
  }, outsideCenterArea, { maxAttempts: 2, retryDelayMs: 0, areaDelayMs: 0 }),
  await syncOsmApartments(fetchOk, outsideCenterArea),
  'transient 502 across both Overpass mirrors succeeds on retry round'
);
const ovScopes = new Set(OVERTURE_AREAS.map(a => `${a.countryCode}:${a.state}`));
for (const addr of currentOvertureSnapshot as any[]) {
  assert(ovScopes.has(`${addr.countryCode}:${addr.state}`), `Overture snapshot scope ${addr.countryCode}:${addr.state} has an area config`);
  assert(ALLOWED_OVERTURE_LICENSES.has(addr.license), `Overture snapshot ${addr.id} uses approved open license`);
}

console.log('Address sync validation (OSM + Overture Maps), continuity, offline metadata refresh, and failure handling passed');
