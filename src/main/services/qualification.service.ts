// src/main/services/qualification.service.ts
//
// Realistic qualification odds for a circuit: who is registered for the
// remaining tour events (start.gg), how often each player attends events at
// home and abroad (tour history), and how they are likely to place (world
// ratings). Everything is read fresh from the circuit's current event list,
// so adding or removing tour events changes the projection.
import { BaseService } from './base.service';
import { db } from '../db/database';
import { CircuitService } from './circuit.service';
import { getRegionForCountry } from './region-mapping';
import { startgg } from './import.service';
import { rankingsService } from '../rating/rankings.service';
import { RATING_PARAMS } from '../rating/model';
import { lockCheck, Breaker } from './qualification-lock';
import { outlook, paidPlacements, tell } from './qualification-outlook';
import { regionLabel } from './graphics.service';
import { simulate, smoothedRate, qualifiers, scoreResults, PointLines, SimResult, SimEvent, SimPlayer, TierRule, PlayerOdds, SimOptions } from './qualification-sim';
import { Worker } from 'worker_threads';
import fs from 'fs';
import path from 'path';

/* The simulation runs on a worker thread (it takes a few seconds and would freeze the window). */
let simWorker: Worker | null = null;
let simWorkerBroken = false;
let nextJob = 1;
const jobs = new Map<number, { resolve: (v: SimResult) => void; reject: (e: Error) => void }>();

function workerFile(): string {
  // Packaged builds keep these files outside app.asar (electron-builder asarUnpack).
  const f = path.join(__dirname, 'qualification-worker.js');
  const unpacked = f.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
  return fs.existsSync(unpacked) ? unpacked : f;
}

function getWorker(): Worker | null {
  if (simWorkerBroken) return null;
  if (simWorker) return simWorker;
  try {
    const file = workerFile();
    if (!fs.existsSync(file)) throw new Error(`missing ${file}`);
    const w = new Worker(file);
    w.on('message', (m: { id: number; result?: PlayerOdds[]; lines?: PointLines; error?: string }) => {
      const job = jobs.get(m.id);
      if (!job) return;
      jobs.delete(m.id);
      if (m.error) job.reject(new Error(m.error));
      else job.resolve(Object.assign(m.result || [], { lines: m.lines }));
    });
    const fail = (err: Error) => {
      simWorker = null;
      simWorkerBroken = true;
      for (const [, job] of jobs) job.reject(err);
      jobs.clear();
    };
    w.on('error', fail);
    w.on('exit', (code) => { if (code !== 0) fail(new Error(`Simulation thread stopped (${code})`)); else simWorker = null; });
    w.unref();
    simWorker = w;
    return w;
  } catch (err) {
    console.warn('Qualification worker unavailable, simulating on the main thread:', err);
    simWorkerBroken = true;
    return null;
  }
}

async function simulateOffThread(players: SimPlayer[], events: SimEvent[], tiers: Record<string, TierRule>, opts: SimOptions): Promise<SimResult> {
  const w = getWorker();
  if (w) {
    try {
      return await new Promise<SimResult>((resolve, reject) => {
        const id = nextJob++;
        jobs.set(id, { resolve, reject });
        w.postMessage({ id, args: [players, events, tiers, opts] });
      });
    } catch (err) {
      console.warn('Qualification worker failed, simulating on the main thread:', err);
    }
  }
  return simulate(players, events, tiers, opts);
}

const DAY = 86400;
/** An event with no results yet still counts as remaining this long after it starts. */
const IN_PROGRESS_GRACE = 5 * DAY;

interface Registration {
  at: number;
  final: boolean;
  discs: Set<string>;
  size: number;
  tags?: Map<string, string>;
  /** Why the list counts as final (or not): start.gg's state / close date / closed registration, or your setting. */
  why?: string;
  /** start.gg says registration hasn't opened yet (or it's closed with nobody in it). */
  notOpen?: boolean;
  isOnline?: boolean;
}

/** Your settings for a tour event's entry, saved per event (config `qual.entry.<eventId>`). */
export interface EntryRule {
  /** 'final' = nobody else can enter; 'open' = people can still enter; absent = what start.gg says. */
  list?: 'final' | 'open';
  /** Only players from the event's region can enter (e.g. a regional online qualifier); absent = automatic (online + a region). */
  regionOnly?: boolean;
}
export async function getEntryRule(eventId: number): Promise<EntryRule> {
  const row = await db.get<{ value: string }>('SELECT value FROM config WHERE key = ?', [`qual.entry.${eventId}`]).catch(() => null);
  try {
    return row?.value ? JSON.parse(row.value) : {};
  } catch {
    return {};
  }
}
export async function setEntryRule(eventId: number, rule: EntryRule): Promise<void> {
  const clean: EntryRule = {};
  if (rule.list === 'final' || rule.list === 'open') clean.list = rule.list;
  if (typeof rule.regionOnly === 'boolean') clean.regionOnly = rule.regionOnly;
  if (Object.keys(clean).length) await db.run('INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)', [`qual.entry.${eventId}`, JSON.stringify(clean)]);
  else await db.run('DELETE FROM config WHERE key = ?', [`qual.entry.${eventId}`]);
  clearQualificationCache();
}
const regCache = new Map<number, Registration>();
const REG_TTL_MS = 10 * 60_000;

const oddsCache = new Map<string, { at: number; value: QualificationOdds }>();
const ODDS_TTL_MS = 3 * 60_000;

/** Forget cached odds and registrations (after new results come in). */
export function clearQualificationCache() {
  oddsCache.clear();
  regCache.clear();
}

export interface QualificationOdds {
  computedAt: number;
  slots: number;
  runs: number;
  remainingEvents: Array<{
    eventId: number;
    name: string;
    tier: string;
    region: string;
    startAt: number;
    registered: number | null;
    registrationFinal: boolean;
    expectedSize: number;
    /** Why the entrant list is / isn't final. */
    entryNote?: string;
    /** Your setting for the entrant list ('final' / 'open'), if any. */
    listSetting?: 'final' | 'open';
    /** Only players from its region can enter, and whether that's automatic (online + a region) or your setting. */
    regionOnly: boolean;
    regionOnlyAuto: boolean;
    isOnline: boolean;
    /** Contenders (anyone whose status this event could change) who are registered for it. */
    contendersIn?: string[];
  }>;
  /** The state of the race in plain words, for posts (Copy summary). */
  summary?: string;
  /** Where the simulations think the lines end up: points of the last player in on points, and per region spot. */
  lines?: PointLines;
  registrationsUnavailable: boolean;
  /** Regions whose top non-qualified player also qualifies (empty when the rule is off). */
  regionalRegions: string[];
  regionalSlots: number;
  /** Who would qualify, and how, if the tour ended today. */
  players: Record<string, PlayerOdds & { status: string; currentPath: 'auto' | 'points' | 'regional' | null; route?: string; statusNote?: string }>;
}

function participantKey(p: any): string {
  return (p?.user?.discriminator || p?.gamerTag || '').trim();
}

function percentile(sorted: number[], f: number, fallback: number): number {
  if (!sorted.length) return fallback;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(f * sorted.length)))];
}

/** How sure a spot on the global list (top N on points, or auto-qualifying) is. The regional spot is shown separately. */
export function statusFor(o: PlayerOdds): string {
  if (o.clinched) return 'clinched';
  if (o.eliminated) return 'out';
  if (o.odds >= 0.99) return 'safe';
  if (o.odds >= 0.7) return 'likely';
  if (o.odds >= 0.2) return 'bubble';
  if (o.odds >= 0.005) return 'longshot';
  return 'out';
}

export class QualificationService extends BaseService {
  private circuits = new CircuitService();

  /** Who's registered for an event on start.gg (null when it can't be read). */
  async registeredFor(eventId: number): Promise<{ final: boolean; discs: Set<string>; tags: Map<string, string> } | null> {
    const r = eventId > 0 ? await this.registrations(eventId) : null;
    return r ? { final: r.final, discs: r.discs, tags: r.tags || new Map() } : null;
  }

  private async registrations(eventId: number): Promise<Registration | null> {
    const hit = regCache.get(eventId);
    if (hit && Date.now() - hit.at < REG_TTL_MS) return hit;
    try {
      const client = await startgg();
      const { event, entrants } = await client.eventRegistrations(eventId);
      if (!event) return null;
      const now = Date.now() / 1000;
      const closes = Number(event.tournament?.registrationClosesAt || 0);
      const open = event.tournament?.isRegistrationOpen;
      let final = event.state === 'ACTIVE' || event.state === 'COMPLETED' || (closes > 0 && closes < now);
      let why = event.state === 'ACTIVE' ? 'under way' : event.state === 'COMPLETED' ? 'finished' : final ? 'registration closed' : '';
      let notOpen = false;
      // Registration shut with people in it = closed; shut with nobody in it = not open yet.
      if (!final && open === false) {
        if ((event.entrants?.pageInfo?.total ?? entrants.length) > 0 || entrants.length > 0) {
          final = true;
          why = 'registration closed';
        } else notOpen = true;
      }
      const discs = new Set<string>();
      const tags = new Map<string, string>();
      for (const e of entrants) for (const p of e.participants || []) {
        const d = participantKey(p);
        if (d) {
          discs.add(d);
          if (p?.gamerTag) tags.set(d, String(p.gamerTag));
        }
      }
      const rule = await getEntryRule(eventId);
      if (rule.list === 'final') {
        final = true;
        why = 'set by you';
      } else if (rule.list === 'open') {
        final = false;
        why = 'set by you';
      }
      const reg: Registration = { at: Date.now(), final, discs, size: entrants.length, tags, why: why || (notOpen ? 'registration not open yet' : 'registration open'), notOpen, isOnline: !!event.tournament?.isOnline };
      regCache.set(eventId, reg);
      return reg;
    } catch {
      return null;
    }
  }

  private async ratings(gameId: number): Promise<Map<string, { rating: number; rd: number }>> {
    const out = new Map<string, { rating: number; rd: number }>();
    try {
      for (let page = 1; page < 200; page++) {
        const res = await rankingsService.list({ gameId, includeUnranked: true, pageSize: 500, page } as any);
        for (const r of res.rows) out.set(r.discriminator, { rating: r.rating, rd: r.rd });
        if (page * 500 >= res.total) break;
      }
    } catch {
      /* no ratings for this game: everyone is treated as average */
    }
    return out;
  }

  /**
   * The tour as the maths sees it: rules, everyone's counted results, the events left and who can
   * enter them. Odds, Clinched / Safe, Road to… and Player paths all start from this one model.
   */
  async tourModel(circuitId: number, slots: number) {
    const now = Math.floor(Date.now() / 1000);
    // Direct spots nobody could take that joined the points spots (tours with transfer rules).
    if (slots > 0) slots += (await this.circuits.getTransfers(circuitId).catch(() => null))?.extraPointSlots || 0;

    // ── Tour events, straight from the circuit's current list ──
    const events = await this.query<any>(
      `SELECT ct.event_id, ct.tier_name, COALESCE(ct.region, 'Unknown') AS region,
              e.name AS event_name, t.name AS tournament_name, e.game_id,
              COALESCE(t.start_at, e.start_at, 0) AS start_at,
              (SELECT COUNT(*) FROM player_results pr WHERE pr.event_id = ct.event_id) AS result_count
       FROM circuit_tournaments ct
       JOIN events e ON e.event_id = ct.event_id
       JOIN tournaments t ON t.tournament_id = e.tournament_id
       WHERE ct.circuit_id = ?`,
      [circuitId]
    );
    const past = events.filter((e) => e.result_count > 0);
    const remaining = events.filter(
      (e) => e.result_count === 0 && (e.start_at > now || e.start_at > now - IN_PROGRESS_GRACE)
    );

    // ── Rules ──
    const circuit: any = await this.circuits.getById(circuitId);
    const usesRegions = Number(circuit?.uses_regions) > 0;
    const regionalSlots = usesRegions ? Math.max(0, Number(circuit?.regional_leaders || 0)) : 0;
    const regionalRegions = regionalSlots
      ? [...new Set(events.map((e) => e.region).filter((r: string) => r && r !== 'Unknown'))].sort()
      : [];
    const configs = await this.circuits.getPointsConfig(circuitId);
    const regionRules = usesRegions
      ? await this.query<{ max_events: number; tier_group: string }>('SELECT max_events, tier_group FROM circuit_region_rules WHERE circuit_id = ?', [circuitId])
      : [];
    const autoRules = await this.query<{ tier_group: string; max_placement: number; cascade_to_placement: number | null }>(
      'SELECT tier_group, max_placement, cascade_to_placement FROM circuit_auto_qualify WHERE circuit_id = ?',
      [circuitId]
    );
    const tiers: Record<string, TierRule> = {};
    for (const c of configs as any[]) {
      const t = (tiers[c.tier_name] ||= { bestLimit: c.best_limit || 1, points: [], regionMax: null, autoQual: null });
      t.points.push({ placement: c.placement, points: c.points });
    }
    for (const r of regionRules) {
      if (tiers[r.tier_group]) tiers[r.tier_group].regionMax = Math.max(tiers[r.tier_group].regionMax ?? 0, r.max_events);
    }
    for (const r of autoRules) {
      if (!tiers[r.tier_group]) continue;
      const cascade = r.cascade_to_placement && r.cascade_to_placement > 0 ? r.cascade_to_placement : r.max_placement;
      const cur = tiers[r.tier_group].autoQual;
      tiers[r.tier_group].autoQual = cur
        ? { slots: Math.max(cur.slots, r.max_placement), cascadeTo: Math.max(cur.cascadeTo, cascade) }
        : { slots: r.max_placement, cascadeTo: cascade };
    }

    // ── Current standings (same rules as the leaderboard) ──
    const standings = await this.circuits.getLeaderboard(circuitId);

    // ── Registrations for remaining events ──
    const regs = new Map<number, Registration | null>();
    // Placeholders (custom events, no start.gg page) have no registrations: anyone can still enter.
    await Promise.all(remaining.map(async (e) => regs.set(e.event_id, e.event_id > 0 ? await this.registrations(e.event_id) : null)));
    const registrationsUnavailable = remaining.some((e) => e.event_id > 0) && remaining.filter((e) => e.event_id > 0).every((e) => !regs.get(e.event_id));
    // Who can enter: your settings, else online events with a tour region are taken as that region's.
    const rules = new Map<number, EntryRule>();
    for (const e of remaining) rules.set(e.event_id, await getEntryRule(e.event_id));
    const onlineOf = new Map<number, boolean>();
    if (remaining.length) {
      const rows = await this.query<{ event_id: number; online: number }>(
        `SELECT e.event_id, COALESCE(t.is_online, e.is_online, 0) AS online FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id WHERE e.event_id IN (${remaining.map(() => '?').join(',')})`,
        remaining.map((e) => e.event_id)
      ).catch(() => []);
      for (const r of rows) onlineOf.set(r.event_id, !!r.online);
    }
    const isOnline = (e: any) => !!(regs.get(e.event_id)?.isOnline || onlineOf.get(e.event_id));
    const tourRegionSet = new Set(events.map((x: any) => x.region).filter((r: string) => r && r !== 'Unknown'));
    const regionOnlyAuto = (e: any) => isOnline(e) && tourRegionSet.has(e.region) && tourRegionSet.size > 1;
    const regionOnlyOf = (e: any) => rules.get(e.event_id)?.regionOnly ?? regionOnlyAuto(e);

    // ── Attendance history at past tour events ──
    const attendance = new Map<number, Set<string>>();
    if (past.length) {
      const rows = await this.query<{ event_id: number; discriminator: string }>(
        `SELECT DISTINCT event_id, discriminator FROM player_results WHERE event_id IN (${past.map(() => '?').join(',')})`,
        past.map((e) => e.event_id)
      );
      for (const r of rows) {
        if (!attendance.has(r.event_id)) attendance.set(r.event_id, new Set());
        attendance.get(r.event_id)!.add(r.discriminator);
      }
    }

    // ── Ratings ──
    const gameIds = [...new Set(events.map((e) => e.game_id).filter(Boolean))] as number[];
    const ratingMaps = new Map<number, Map<string, { rating: number; rd: number }>>();
    for (const g of gameIds) ratingMaps.set(g, await this.ratings(g));
    const ratingOf = (d: string) => {
      for (const g of gameIds) {
        const r = ratingMaps.get(g)!.get(d);
        if (r) return r;
      }
      return null;
    };

    // Field-filling pools: the ratings of players who entered past tour events in each region.
    const poolByRegion = new Map<string, number[]>();
    const globalPool: number[] = [];
    for (const e of past) {
      for (const d of attendance.get(e.event_id) || []) {
        const r = ratingOf(d);
        if (!r) continue;
        (poolByRegion.get(e.region) || poolByRegion.set(e.region, []).get(e.region)!).push(r.rating);
        globalPool.push(r.rating);
      }
    }
    globalPool.sort((a, b) => a - b);
    const unratedRating = percentile(globalPool, 0.3, RATING_PARAMS.base);

    // ── Expected field sizes from past tour events ──
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
    const sizeOf = (tier: string, region: string) => {
      const same = avg(past.filter((e) => e.tier_name === tier && e.region === region).map((e) => e.result_count));
      if (same) return same;
      const regionAvg = avg(past.filter((e) => e.region === region).map((e) => e.result_count));
      const tierAvg = avg(past.filter((e) => e.tier_name === tier).map((e) => e.result_count));
      const all = avg(past.map((e) => e.result_count));
      if (regionAvg && tierAvg && all) return regionAvg * (tierAvg / all);
      return tierAvg || regionAvg || 32;
    };

    const simEvents: SimEvent[] = remaining.map((e) => {
      const reg = regs.get(e.event_id) || null;
      const hist = sizeOf(e.tier_name, e.region);
      const expectedSize = reg ? (reg.final ? reg.size : Math.max(reg.size, hist)) : hist;
      const pool = poolByRegion.get(e.region);
      return {
        eventId: e.event_id,
        name: e.tournament_name || e.event_name,
        tier: e.tier_name,
        region: e.region,
        startAt: e.start_at,
        registered: reg ? reg.discs : null,
        registrationFinal: !!reg?.final,
        regionOnly: regionOnlyOf(e) ? e.region : undefined,
        expectedSize,
        fillerPool: pool && pool.length >= 10 ? pool : globalPool,
      };
    });

    // ── Players: everyone with points, plus anyone registered for a remaining event ──
    const players = new Map<string, SimPlayer>();
    for (const s of standings as any[]) {
      if (players.has(s.discriminator)) continue;
      const r = ratingOf(s.discriminator);
      players.set(s.discriminator, {
        discriminator: s.discriminator,
        mainRegion: s.mainRegion || s.region || 'Unknown',
        results: (s.events || []).filter((x: any) => x.points > 0).map((x: any) => ({ tier: x.tier, region: x.region || 'Unknown', points: x.points })),
        totalPoints: s.totalPoints || 0,
        autoQualified: !!s.autoQualified,
        rating: r?.rating ?? unratedRating,
        rd: r?.rd ?? 120,
        attendChance: new Map(),
      });
    }
    const newcomers = [...new Set(simEvents.flatMap((e) => [...(e.registered || [])]))].filter((d) => !players.has(d));
    if (newcomers.length) {
      const rows = await this.query<{ discriminator: string; country: string; custom_region: string | null }>(
        `SELECT discriminator, COALESCE(NULLIF(custom_country, ''), country, '') AS country, custom_region FROM players
         WHERE discriminator IN (${newcomers.map(() => '?').join(',')})`,
        newcomers
      );
      const country = new Map(rows.map((r) => [r.discriminator, r.country]));
      const regionOverride = new Map(rows.map((r) => [r.discriminator, r.custom_region]));
      for (const d of newcomers) {
        const r = ratingOf(d);
        const firstEvent = simEvents.find((e) => e.registered?.has(d));
        players.set(d, {
          discriminator: d,
          mainRegion:
            regionOverride.get(d) ||
            ((r0) => (r0 === 'Middle East' || r0 === 'Africa' ? 'Europe' : r0))(getRegionForCountry(country.get(d))) || // EMEA
            firstEvent?.region ||
            'Unknown',
          results: [],
          totalPoints: 0,
          autoQualified: false,
          rating: r?.rating ?? unratedRating,
          rd: r?.rd ?? 120,
          attendChance: new Map(),
        });
      }
    }

    // ── Chance of showing up unregistered, from each player's tour history ──
    // Home and away rates are smoothed toward tour-wide priors, then toward
    // the player's own overall rate for the same kind of event (tier).
    for (const p of players.values()) {
      const tally = (pred: (e: any) => boolean) => {
        const list = past.filter(pred);
        return { hits: list.filter((e) => attendance.get(e.event_id)?.has(p.discriminator)).length, tries: list.length };
      };
      const isHome = (e: any) => e.region === p.mainRegion;
      const home = tally(isHome);
      const away = tally((e) => !isHome(e));
      const homeRate = smoothedRate(home.hits, home.tries, 0.3, 3);
      const awayRate = smoothedRate(away.hits, away.tries, 0.03, 4);
      for (const e of simEvents) {
        const atHome = e.region === p.mainRegion;
        const t = tally((x) => x.tier_name === e.tier && isHome(x) === atHome);
        p.attendChance.set(e.eventId, smoothedRate(t.hits, t.tries, atHome ? homeRate : awayRate, 3));
      }
    }

    const list = [...players.values()];
    const tagOf = new Map<string, string>();
    for (const s0 of standings as any[]) tagOf.set(String(s0.discriminator), [s0.prefix, s0.gamertag].filter(Boolean).join(' ') || String(s0.discriminator));
    for (const r of regs.values()) for (const [d, tag] of r?.tags || []) if (!tagOf.has(d)) tagOf.set(d, tag);
    return { now, slots, events, past, remaining, circuit, usesRegions, regionalSlots, regionalRegions, tiers, standings, regs, registrationsUnavailable, rules, isOnline, simEvents, list, tagOf };
  }

  async getOdds(circuitId: number, slots: number, force = false): Promise<QualificationOdds> {
    const key = `${circuitId}|${slots}`;
    const hit = oddsCache.get(key);
    if (!force && hit && Date.now() - hit.at < ODDS_TTL_MS) return hit.value;
    const model = await this.tourModel(circuitId, slots);
    const { now, remaining, circuit, regionalSlots, regionalRegions, tiers, regs, registrationsUnavailable, rules, isOnline, simEvents, list, tagOf } = model;
    slots = model.slots;
    const runs = 4000;
    const odds = await simulateOffThread(list, simEvents, tiers, {
      slots, runs, ratingScale: RATING_PARAMS.scale, now, regions: regionalRegions, regionalSlots,
    });

    // If the tour ended today.
    const today = qualifiers(
      list.map((p) => p.totalPoints),
      list.map((p) => (p.autoQualified ? 1 : 0)),
      list.map((p) => p.mainRegion),
      slots,
      regionalRegions,
      regionalSlots
    );
    const pathOf = (i: number): 'auto' | 'points' | 'regional' | null =>
      list[i].autoQualified ? 'auto' : today.regional[i] > 0 ? 'regional' : today.credit[i] > 0 ? 'points' : null;

    // ── Locked spots, checked outcome by outcome (not by odds) ──
    // Clinched = in Finals however the events left go, even with late entries; Safe = locked
    // unless someone not registered enters, or out in under 1% of the simulations.
    const lockOpts = { slots, regions: regionalRegions, regionalSlots };
    const worth = list.map((_, i) => i).filter((i) => pathOf(i) || odds[i].overallOdds > 0.3);
    const sure = lockCheck(list, simEvents, tiers, lockOpts, 'anyone', worth);
    const sureIfRegistered = lockCheck(list, simEvents, tiers, lockOpts, 'registered', worth.filter((i) => !sure.get(i)?.any));
    const openEvents = simEvents.filter((e) => e.registered && !e.registrationFinal).map((e) => e.name);
    // Best case: everything they can still enter, won; everyone else stays put. Not in even then = out for good.
    const canEnter = (i: number, e: SimEvent) =>
      !!e.registered?.has(list[i].discriminator) || (!e.registrationFinal && (!e.regionOnly || list[i].mainRegion === e.regionOnly));
    const bestCase = (i: number) => {
      const wins = simEvents.filter((e) => canEnter(i, e)).map((e) => ({ tier: e.tier, region: e.region, points: Math.max(0, ...(tiers[e.tier]?.points || []).map((c) => c.points)) }));
      return wins.length ? scoreResults([...list[i].results, ...wins], tiers) : list[i].totalPoints;
    };
    const aliveIf = (i: number) => {
      const totals = list.map((p, j) => (j === i ? bestCase(i) : p.totalPoints));
      const auto = list.map((p, j) => (p.autoQualified || (j === i && simEvents.some((e) => tiers[e.tier]?.autoQual && canEnter(i, e))) ? 1 : 0));
      const q = qualifiers(totals, auto, list.map((p) => p.mainRegion), slots, regionalRegions, regionalSlots);
      return q.credit[i] > 0;
    };
    const nth = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] || 'th'}`;
    const story = (b: Breaker | undefined) =>
      (b || [])
        .map((places, j) => (places.length ? `${simEvents[j].name}: ${places.map((x) => `${nth(x.placement)} ${x.player < 0 ? 'someone new' : tagOf.get(list[x.player].discriminator) || list[x.player].discriminator}`).join(', ')}` : ''))
        .filter(Boolean)
        .join('; ');
    const routeOf = (i: number, top: boolean) => {
      const reg = regionLabel(list[i].mainRegion);
      if (list[i].autoQualified) return 'Auto-qualified';
      if (top) return `Top ${slots}`;
      return regionalSlots ? `Top ${slots} or ${reg} spot` : `Top ${slots}`;
    };
    const judge = (o: PlayerOdds, i: number): QualificationOdds['players'][string] => {
      const base = { ...o, currentPath: pathOf(i) };
      const L = sure.get(i);
      if (o.clinched || list[i].autoQualified || L?.top) return { ...base, odds: 1, status: 'clinched', route: routeOf(i, true), statusNote: 'In Finals whatever happens at the events left.' };
      if (L?.any) {
        const how = story(L.breaker);
        return { ...base, status: 'clinched', route: routeOf(i, false), statusNote: `In Finals whatever happens at the events left: top ${slots} on points, or the ${regionLabel(list[i].mainRegion)} spot if they drop out of it${how ? ` (e.g. ${how})` : ''}.` };
      }
      const R = sureIfRegistered.get(i);
      if (R?.any)
        return {
          ...base,
          status: 'safe',
          route: routeOf(i, R.top),
          statusNote: `Locked unless someone not registered${openEvents.length ? ` for ${openEvents.join(' / ')}` : ''} enters and does well${story(L?.breaker) ? `. It would take: ${story(L?.breaker)}` : ''}.`,
        };
      const could = story(R?.breaker);
      const miss = could ? `Could miss out if ${could}.` : undefined;
      // Holding a regional spot today: marked as that (the Top N odds are for the global list).
      if (pathOf(i) === 'regional') return { ...base, status: 'region', statusNote: miss };
      if (!o.eliminated && o.overallOdds >= 0.99)
        return { ...base, status: 'safe', statusNote: `Not locked, but misses out in under 1% of the simulations.${could ? ` ${miss}` : ''}` };
      const st = statusFor(o);
      if (st === 'out' || st === 'longshot') {
        if (!aliveIf(i))
          return { ...base, odds: 0, overallOdds: 0, status: 'out', statusNote: simEvents.length ? "Can't make Finals any more, even winning every event they can still enter." : 'Out.' };
        return { ...base, status: st, statusNote: `Still possible: ${bestCase(i)} pts if they win every event they can still enter, and results elsewhere help.` };
      }
      return { ...base, status: st, statusNote: miss };
    };

    const judged = odds.map((o, i) => judge(o, i));
    const name = (i: number) => tagOf.get(list[i].discriminator) || list[i].discriminator;
    const regNames = new Map(remaining.map((e: any) => [e.event_id, regs.get(e.event_id)]));
    const contendersIn = (e: SimEvent) =>
      e.registered ? worth.filter((i) => e.registered!.has(list[i].discriminator) && judged[i].status !== 'clinched').map(name) : [];
    const day = (t: number) => (t ? new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'date TBD');

    // ── The race in plain words (Copy summary) ──
    const circuitName = String(circuit?.name || 'The tour');
    const lines: string[] = [];
    const by = (st: string) => list.map((_, i) => i).filter((i) => judged[i].status === st).sort((a, b) => list[b].totalPoints - list[a].totalPoints);
    const autoList = list.map((_, i) => i).filter((i) => list[i].autoQualified);
    const lockedTop = by('clinched').filter((i) => !list[i].autoQualified && judged[i].route === `Top ${slots}`);
    const lockedEither = by('clinched').filter((i) => !list[i].autoQualified && judged[i].route !== `Top ${slots}`);
    lines.push(`${circuitName}: the race for Finals (${day(now)})`);
    lines.push(
      `Ways in: ${autoList.length ? 'direct spots, ' : ''}the top ${slots} on points${regionalSlots ? `, then the best remaining player of each region (${regionalRegions.map(regionLabel).join(', ')})` : ''}.`
    );
    if (autoList.length) lines.push(`\nQualified directly (${autoList.length}): ${autoList.map(name).join(', ')}`);
    if (lockedTop.length) lines.push(`\nLocked into the top ${slots} (${lockedTop.length}): ${lockedTop.map((i) => `${name(i)} ${list[i].totalPoints}`).join(', ')}`);
    if (lockedEither.length) lines.push(`Locked in one way or another: ${lockedEither.map((i) => `${name(i)} (${judged[i].route})`).join(', ')}`);
    const safe = by('safe');
    if (safe.length) {
      lines.push(`\nSafe barring a surprise entry (${safe.length}):`);
      for (const i of safe) lines.push(`- ${name(i)} ${list[i].totalPoints}${judged[i].route ? ` (${judged[i].route})` : ''}`);
    }
    const region = by('region');
    if (region.length) {
      lines.push(`\nHolding a region spot today:`);
      for (const i of region) lines.push(`- ${name(i)} ${list[i].totalPoints}, ${regionLabel(list[i].mainRegion)}${judged[i].statusNote ? `. ${judged[i].statusNote}` : ''}`);
    }
    const chasing = [...by('likely'), ...by('bubble'), ...by('longshot')].sort((a, b) => list[b].totalPoints - list[a].totalPoints);
    if (chasing.length) {
      lines.push(`\nStill in it:`);
      for (const i of chasing.slice(0, 12)) lines.push(`- ${name(i)} ${list[i].totalPoints} (${Math.round(judged[i].overallOdds * 100)}% to make it)${judged[i].statusNote ? `. ${judged[i].statusNote}` : ''}`);
    }
    if (simEvents.length) {
      lines.push(`\nEvents left:`);
      for (const e of simEvents) {
        const r = regNames.get(e.eventId);
        const entry = e.registered == null ? 'no registration list' : e.registrationFinal ? `${e.registered.size} entrants, final` : r?.notOpen ? 'registration not open yet' : `${e.registered.size} registered so far`;
        const who = contendersIn(e);
        lines.push(`- ${e.name} (${e.tier}, ${day(e.startAt)}${e.regionOnly ? `, ${regionLabel(e.regionOnly)} players only` : ''}): ${entry}${who.length ? `. In it with something to play for: ${who.join(', ')}` : ''}`);
      }
    }
    const L = odds.lines;
    const range = (x: { p10: number; p90: number }) => (x.p10 === x.p90 ? `${x.p10}` : `${x.p10}–${x.p90}`);
    if (L?.top && simEvents.length) {
      const sure = L.top.enough.find((e) => e.share >= 0.95);
      lines.push(
        `\nThe points line (${runs.toLocaleString('en-US')} simulated finishes): today the ${nth(slots)} spot is on ${L.top.today}. Expected at the end: ${L.top.median} (likely ${range(L.top)}).${sure ? ` ${sure.points}+ got in ${Math.round(sure.share * 100)}% of the time.` : ''}`
      );
      const regs2 = Object.entries(L.regions).filter(([, st]) => st.runs >= runs * 0.5);
      if (regs2.length) lines.push(`Region spots: ${regs2.map(([r, st]) => `${regionLabel(r)} ${st.median} (likely ${range(st)})`).join(', ')}`);
    }
    lines.push(`\nTies at the line are treated as shared. Registrations from start.gg.`);

    const result: QualificationOdds = {
      computedAt: now,
      slots,
      runs,
      registrationsUnavailable,
      regionalRegions,
      regionalSlots,
      remainingEvents: simEvents.map((e) => ({
        eventId: e.eventId,
        name: e.name,
        tier: e.tier,
        region: e.region,
        startAt: e.startAt,
        registered: e.registered ? e.registered.size : null,
        registrationFinal: e.registrationFinal,
        expectedSize: Math.round(e.expectedSize),
        entryNote: e.eventId > 0 ? regNames.get(e.eventId)?.why || "couldn't read start.gg" : 'placeholder, no start.gg page yet',
        listSetting: rules.get(e.eventId)?.list,
        regionOnly: !!e.regionOnly,
        regionOnlyAuto: rules.get(e.eventId)?.regionOnly === undefined,
        isOnline: isOnline(remaining.find((x: any) => x.event_id === e.eventId)),
        contendersIn: contendersIn(e),
      })),
      summary: lines.join('\n'),
      lines: odds.lines,
      players: Object.fromEntries(odds.map((o, i) => [o.discriminator, judged[i]])),
    };
    oddsCache.set(key, { at: Date.now(), value: result });
    return result;
  }

  /**
   * "Check the maths": runs the tour's real data through every engine and looks for disagreements.
   * The points model against the leaderboard, the exact searches against each other, and the
   * searches against the 4,000 simulated finishes (two independent ways to the same answer).
   */
  async mathCheck(circuitId: number, slots: number): Promise<{ ok: boolean; passed: number; problems: string[]; report: string }> {
    const m = await this.tourModel(circuitId, slots);
    const odds = await this.getOdds(circuitId, slots, true);
    const P = m.list;
    const name = (i: number) => m.tagOf.get(P[i].discriminator) || P[i].discriminator;
    const o2 = { slots, regions: m.regionalRegions, regionalSlots: m.regionalSlots };
    const problems: string[] = [];
    let passed = 0;
    const check = (ok: boolean, msg: () => string) => {
      if (ok) passed++;
      else if (problems.length < 60) problems.push(msg());
    };

    // 1. The model's counted points = the leaderboard's.
    for (const s of m.standings as any[]) {
      const i = P.findIndex((p) => p.discriminator === String(s.discriminator));
      if (i < 0) continue;
      check(P[i].totalPoints === (Number(s.totalPoints) || 0), () => `Points: ${name(i)} is ${s.totalPoints} on the leaderboard but ${P[i].totalPoints} in the model`);
      check(scoreResults(P[i].results, m.tiers) === P[i].totalPoints, () => `Points: ${name(i)}'s results add up to ${scoreResults(P[i].results, m.tiers)}, not ${P[i].totalPoints}`);
      check(!!P[i].autoQualified === !!s.autoQualified, () => `Direct spot: ${name(i)} differs between the leaderboard and the model`);
    }

    // 2. Today's spots add up.
    const today = qualifiers(P.map((p) => p.totalPoints), P.map((p) => (p.autoQualified ? 1 : 0)), P.map((p) => p.mainRegion), slots, o2.regions, o2.regionalSlots);
    const withPoints = P.filter((p) => !p.autoQualified && p.totalPoints > 0).length;
    const onPoints = P.reduce((a, _, i) => a + (P[i].autoQualified ? 0 : today.credit[i] - today.regional[i]), 0);
    check(Math.abs(onPoints - Math.min(slots, withPoints)) < 1e-6, () => `Today: ${onPoints} players hold a top-${slots} spot, expected ${Math.min(slots, withPoints)}`);

    // 3. The exact searches against each other and against the simulations, for everyone near the race.
    const near = P.map((_, i) => i).filter((i) => !P[i].autoQualified && P[i].totalPoints > 0).sort((a, b) => P[b].totalPoints - P[a].totalPoints).slice(0, 40);
    for (const i of near) {
      const anyone = outlook(P, m.simEvents, m.tiers, o2, 'anyone', i);
      const reg = outlook(P, m.simEvents, m.tiers, o2, 'registered', i);
      const sim = odds.players[P[i].discriminator];
      check(!anyone.sure.any || anyone.standstill, () => `${name(i)}: locked in, yet out as things stand today`);
      check(!anyone.standstill || anyone.possible, () => `${name(i)}: in today, yet "can't make it"`);
      check(!anyone.sure.any || reg.sure.any, () => `${name(i)}: locked with late entries allowed but not with registered players only`);
      check(!anyone.sure.top || anyone.sure.any, () => `${name(i)}: locked into the top ${slots} but not into Finals`);
      if (sim && m.simEvents.length) {
        check(!anyone.sure.any || sim.overallOdds > 0.999, () => `${name(i)}: the search says locked in, the simulations had them out ${(100 - sim.overallOdds * 100).toFixed(2)}% of the time`);
        check(!anyone.sure.top || sim.odds > 0.999, () => `${name(i)}: the search says locked into the top ${slots}, the simulations say ${(sim.odds * 100).toFixed(1)}%`);
        check(anyone.possible || sim.overallOdds < 0.0005, () => `${name(i)}: the search says they can't make it, the simulations had them in ${(sim.overallOdds * 100).toFixed(2)}% of the time`);
      }
      // What-ifs: a better placement is never worse.
      m.simEvents.forEach((e, j) => {
        let prev: { sure: boolean; possible: boolean } | null = null;
        for (const pl of paidPlacements(e, m.tiers)) {
          const w = outlook(P, m.simEvents, m.tiers, o2, 'registered', i, { event: j, placement: pl.placement });
          check(!w.sure.any || w.possible, () => `${name(i)}, ${pl.placement} at ${e.name}: locked yet not possible`);
          if (prev) {
            check(!w.sure.any || prev.sure, () => `${name(i)} at ${e.name}: locked with ${pl.placement} but not with a better placement`);
            check(!w.possible || prev.possible, () => `${name(i)} at ${e.name}: possible with ${pl.placement} but not with a better placement`);
          }
          prev = { sure: w.sure.any || w.direct, possible: w.possible };
        }
      });
    }
    const report = [
      `${String(m.circuit?.name || 'Tour')}: maths check, ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
      `${P.length} players, ${m.simEvents.length} event${m.simEvents.length === 1 ? '' : 's'} left (${m.simEvents.map((e) => `${e.name}: ${e.registered ? `${e.registered.size}${e.registrationFinal ? ' final' : ' so far'}` : 'no list'}`).join('; ') || 'none'})`,
      `${passed} checks passed, ${problems.length} problem${problems.length === 1 ? '' : 's'}${problems.length >= 60 ? ' (first 60 shown)' : ''}`,
      ...problems.map((p) => `- ${p}`),
    ].join('\n');
    return { ok: !problems.length, passed, problems, report };
  }

  /* ───────────── one player's ways to Finals ───────────── */

  /** The tour's remaining events and rules, plus everyone's standing today. */
  private async pathData(circuitId: number) {
    const now = Math.floor(Date.now() / 1000);
    const events = await this.query<any>(
      `SELECT ct.event_id, ct.tier_name, COALESCE(ct.region, 'Unknown') AS region,
              e.name AS event_name, t.name AS tournament_name,
              COALESCE(t.start_at, e.start_at, 0) AS start_at,
              (SELECT COUNT(*) FROM player_results pr WHERE pr.event_id = ct.event_id) AS result_count
       FROM circuit_tournaments ct
       JOIN events e ON e.event_id = ct.event_id
       JOIN tournaments t ON t.tournament_id = e.tournament_id
       WHERE ct.circuit_id = ?
       ORDER BY start_at ASC`,
      [circuitId]
    );
    const remaining = events.filter((e) => e.result_count === 0 && e.start_at > now - IN_PROGRESS_GRACE);
    const circuit: any = await this.circuits.getById(circuitId);
    const configs = (await this.circuits.getPointsConfig(circuitId)) as any[];
    const autoRules = await this.query<{ tier_group: string; max_placement: number; cascade_to_placement: number | null }>(
      'SELECT tier_group, max_placement, cascade_to_placement FROM circuit_auto_qualify WHERE circuit_id = ?',
      [circuitId]
    );
    const points: Record<string, { best: number; rows: Array<{ placement: string; points: number; order: number }> }> = {};
    for (const c of configs) {
      const t = (points[c.tier_name] ||= { best: c.best_limit || 0, rows: [] });
      if (c.points > 0) t.rows.push({ placement: c.placement, points: c.points, order: c.placement_order ?? 0 });
    }
    for (const t of Object.values(points)) t.rows.sort((a, b) => a.order - b.order);
    const direct: Record<string, { slots: number; cascadeTo: number | null }> = {};
    for (const r of autoRules) {
      const cur = direct[r.tier_group];
      const cascade = r.cascade_to_placement && r.cascade_to_placement > 0 ? r.cascade_to_placement : null;
      direct[r.tier_group] = cur
        ? { slots: Math.max(cur.slots, r.max_placement || 1), cascadeTo: Math.max(cur.cascadeTo || 0, cascade || 0) || null }
        : { slots: r.max_placement || 1, cascadeTo: cascade };
    }
    const standings = (await this.circuits.getLeaderboard(circuitId)) as any[];
    const regs = new Map<number, Registration | null>();
    await Promise.all(remaining.filter((e) => e.event_id > 0).map(async (e) => regs.set(e.event_id, await this.registrations(e.event_id))));
    return { circuit, remaining, points, direct, standings, regs };
  }

  /** Everyone you can pick: players with tour results, then players registered for a remaining event. */
  async pathPlayers(circuitId: number): Promise<Array<{ disc: string; name: string; points: number; qualified: boolean; registeredOnly?: boolean }>> {
    const d = await this.pathData(circuitId);
    const out: Array<{ disc: string; name: string; points: number; qualified: boolean; registeredOnly?: boolean }> = d.standings.map((p) => ({ disc: String(p.discriminator), name: [p.prefix, p.gamertag].filter(Boolean).join(' '), points: p.totalPoints || 0, qualified: !!p.autoQualified }));
    const have = new Set(out.map((p) => p.disc));
    for (const [, r] of d.regs) {
      if (!r) continue;
      for (const disc of r.discs) {
        if (have.has(disc)) continue;
        have.add(disc);
        out.push({ disc, name: r.tags?.get(disc) || disc, points: 0, qualified: false, registeredOnly: true });
      }
    }
    return out;
  }

  /**
   * Every way one player can still reach Finals: direct spots at the events left, points
   * (each placement's counted gain under the best-of limits, and where that puts them today),
   * pairs of results when one isn't enough, the regional point leader spot and the Last
   * Chance Qualifier. "Today" = everyone else's points as they are now.
   */
  async playerPaths(circuitId: number, slots: number, disc: string) {
    const d = await this.pathData(circuitId);
    const c = d.circuit || {};
    const hasPoints = !!c.has_points;
    const topN = hasPoints ? slots || Number(c.qualification_limit) || 0 : 0;
    const usesRegions = Number(c.uses_regions) > 0;
    const regionalSlots = usesRegions ? Math.max(0, Number(c.regional_leaders || 0)) : 0;
    const list = d.standings;
    const me = list.find((p) => p.discriminator === disc);
    let name = me ? [me.prefix, me.gamertag].filter(Boolean).join(' ') : '';
    if (!name) for (const [, r] of d.regs) if (r?.tags?.get(disc)) name = r.tags.get(disc)!;
    const total = me?.totalPoints || 0;
    const tourRegions = [...new Set(list.map((p) => p.mainRegion).filter((r: string) => r && r !== 'Unknown'))] as string[];
    const myRegion: string = me?.mainRegion || '';

    // Where a points total would put this player if the tour ended today.
    const others = list.filter((p) => p.discriminator !== disc);
    const standingWith = (pts: number) => {
      const totals = [...others.map((p) => p.totalPoints || 0), pts];
      const auto = [...others.map((p) => (p.autoQualified ? 1 : 0)), 0];
      const regions = [...others.map((p) => p.mainRegion || ''), myRegion];
      const q = qualifiers(totals, auto, regions, topN, tourRegions, regionalSlots);
      const k = totals.length - 1;
      const rank = 1 + others.filter((p) => !p.autoQualified && (p.totalPoints || 0) > pts).length;
      const global = q.credit[k] - q.regional[k];
      return { rank, global: global >= 0.999 ? 'in' : global > 0 ? 'tie' : 'out', regional: q.regional[k] >= 0.999 ? 'in' : q.regional[k] > 0 ? 'tie' : 'out' } as const;
    };
    const today = standingWith(total);
    const pool = others.filter((p) => !p.autoQualified).map((p) => p.totalPoints || 0).sort((a, b) => b - a);
    const cutoff = topN ? pool[topN - 1] ?? 0 : 0; // the Nth best of everyone else (to pass)
    const regionLeader = regionalSlots && myRegion
      ? others.filter((p) => !p.autoQualified && p.mainRegion === myRegion && p.regionalLeader)[0] || null
      : null;

    // Counted points in a tier with one more result (best-of limit).
    const tierEvents = (tier: string) => (me?.events || []).filter((e: any) => e.tier === tier).map((e: any) => e.points || 0);
    const counted = (vals: number[], best: number) => [...vals].sort((a, b) => b - a).slice(0, best > 0 ? best : vals.length).reduce((a, b) => a + b, 0);
    const gainIn = (tier: string, pts: number, extra: number[] = []) => {
      const t = d.points[tier];
      if (!t) return 0;
      const base = [...tierEvents(tier), ...extra];
      return counted([...base, pts], t.best) - counted(base, t.best);
    };

    const events = d.remaining.map((e) => {
      const reg = e.event_id > 0 ? d.regs.get(e.event_id) : null;
      const registered: boolean | null = reg ? reg.discs.has(disc) : null;
      const dir = d.direct[e.tier_name] || null;
      const options = (d.points[e.tier_name]?.rows || []).map((r) => {
        const gain = gainIn(e.tier_name, r.points);
        const s = standingWith(total + gain);
        return { placement: r.placement, points: r.points, gain, newTotal: total + gain, rankToday: s.rank, global: s.global, regional: s.regional };
      });
      return {
        eventId: e.event_id,
        name: e.tournament_name || e.event_name,
        tier: e.tier_name,
        startAt: e.start_at,
        registered,
        registrationFinal: !!reg?.final,
        registeredCount: reg ? reg.size : null,
        direct: dir ? { slots: dir.slots, cascadeTo: dir.cascadeTo } : null,
        options,
        bestTier: d.points[e.tier_name]?.best || 0,
      };
    });

    // The worst case too: with everyone else at these events (and the others left) doing whatever hurts most.
    // Same searches as the Qualification page and Road to….
    const m = topN ? await this.tourModel(circuitId, topN).catch(() => null) : null;
    const ti = m ? m.list.findIndex((p) => p.discriminator === disc) : -1;
    if (m && ti >= 0) {
      const o2 = { slots: topN, regions: m.regionalRegions, regionalSlots: m.regionalSlots };
      const evName = (j: number) => m.simEvents[j].name.replace(/\s+20\d\d$/, '');
      const pName = (i: number) => m.tagOf.get(m.list[i].discriminator) || m.list[i].discriminator;
      for (const ev of events) {
        const j = m.simEvents.findIndex((e) => e.eventId === ev.eventId);
        if (j < 0) continue;
        const paid = paidPlacements(m.simEvents[j], m.tiers);
        for (const opt of ev.options as any[]) {
          const place = paid.find((p) => p.points === opt.points && !p.direct) || paid.find((p) => p.points === opt.points);
          if (!place) continue;
          const o = outlook(m.list, m.simEvents, m.tiers, o2, 'registered', ti, { event: j, placement: place.placement });
          if (o.direct || o.sure.any) {
            opt.verdict = 'locks';
            opt.note = o.direct ? 'A direct spot.' : o.sure.top ? `Locks a top ${topN} spot whatever anyone else does.` : `Locks a Finals spot whatever anyone else does (top ${topN}, or the region spot).`;
          } else if (o.standstill) {
            const how = tell(o.sure.breaker, evName, pName);
            opt.verdict = 'in';
            opt.note = `In as things stand, not safe${how ? `: out if ${how}` : ''}.`;
          } else if (o.possible) {
            const how = tell(o.help, evName, pName, ti);
            opt.verdict = 'help';
            opt.note = how ? `Only enough if ${how}.` : 'Only enough with results elsewhere going their way.';
          } else {
            opt.verdict = 'no';
            opt.note = 'Not enough, whatever else happens.';
          }
        }
      }
    }

    // When no single result does it: the easiest pairs of results that would (today).
    const combos: Array<{ parts: Array<{ event: string; placement: string }>; newTotal: number; rankToday: number }> = [];
    if (topN && !me?.autoQualified && today.global !== 'in') {
      const singleOk = events.some((e) => e.options.some((o) => o.global === 'in'));
      if (!singleOk) {
        const cands = events.filter((e) => e.registered !== false && e.options.length);
        for (let a = 0; a < cands.length; a++)
          for (let b = a + 1; b < cands.length; b++) {
            const A = cands[a];
            const B = cands[b];
            let best: { cost: number; parts: Array<{ event: string; placement: string }>; total: number; rank: number } | null = null;
            A.options.forEach((oa, ia) => {
              B.options.forEach((ob, ib) => {
                const ga = gainIn(A.tier, oa.points);
                const gb = A.tier === B.tier ? gainIn(B.tier, ob.points, [oa.points]) : gainIn(B.tier, ob.points);
                const s = standingWith(total + ga + gb);
                if (s.global !== 'in') return;
                const cost = ia + ib;
                if (!best || cost < best.cost)
                  best = { cost, parts: [{ event: A.name, placement: oa.placement }, { event: B.name, placement: ob.placement }], total: total + ga + gb, rank: s.rank };
              });
            });
            if (best) combos.push({ parts: (best as any).parts, newTotal: (best as any).total, rankToday: (best as any).rank, cost: (best as any).cost } as any);
          }
        combos.sort((x: any, y: any) => x.cost - y.cost);
        combos.splice(4);
      }
    }

    const odds = await this.getOdds(circuitId, topN || slots || 8).catch(() => null);
    const o = odds?.players?.[disc] || null;
    return {
      name: name || disc,
      disc,
      hasPoints,
      topN,
      total,
      region: myRegion,
      qualified: !!me?.autoQualified,
      qualifiedAt: (me?.events || []).filter((e: any) => e.auto_qualified).map((e: any) => `${e.tournament_name || e.event_name} (${e.placement})`),
      today,
      cutoff,
      counted: Object.entries(me?.tierBreakdown || {}).map(([tier, b]: [string, any]) => ({ tier, total: b.total, best: b.bestLimit, results: (b.events || []).map((e: any) => `${e.tournament_name || e.event_name}: ${e.placement} (${e.points})`) })),
      regionLeader: regionLeader ? { name: [regionLeader.prefix, regionLeader.gamertag].filter(Boolean).join(' '), points: regionLeader.totalPoints || 0 } : null,
      regionalSlots,
      events,
      combos,
      lcq: String(c.graphic_pad_label || '').trim() ? { label: String(c.graphic_pad_label).trim(), event: String(c.graphic_pad_event || '').trim() } : null,
      odds: o ? { odds: o.odds, overall: (o as any).overallOdds ?? null, regional: (o as any).regionalOdds ?? null, status: (o as any).status } : null,
      registrationsUnavailable: d.remaining.some((e) => e.event_id > 0) && [...d.regs.values()].every((r) => !r),
    };
  }
}

export const qualificationService = new QualificationService();
