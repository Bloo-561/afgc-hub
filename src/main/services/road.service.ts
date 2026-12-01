// src/main/services/road.service.ts
//
// "Road to <event>": who can still qualify depending on one deciding event, and what each needs.
// Built on the same model and searches as the Qualification page (qualification-outlook): for each
// player and each placement at that event, are they in whatever else happens, in only with help,
// or out, with every event left, registrations and entry rules counted. Each player whose spot
// still depends on results gets condition lines in plain words ("WIN → Top 8 on points",
// "3RD OR LOWER → In, unless Striga Ti wins MINDSET"), which you then edit.
import { BaseService } from './base.service';
import { CircuitService } from './circuit.service';
import { getEntryRule, qualificationService } from './qualification.service';
import { qualifiers } from './qualification-sim';
import { canEnter, outlook, Outlook, paidPlacements, tell } from './qualification-outlook';
import { regionLabel, tournamentLogo } from './graphics.service';
import { isLightLogo } from './studio.service';
import { imageDataUrl } from './upcoming.service';
import { db } from '../db/database';

/** Most players listed (closest to the line first). */
const MAX_CONTENDERS = 24;

export interface RoadRow {
  label: string;
  line: string;
  sub: string;
  tone: 'in' | 'maybe' | 'out';
}
export interface RoadContender {
  disc: string;
  name: string;
  prefix: string;
  country: string;
  character: string;
  points: number;
  rank: number;
  /** "8TH · 500 PTS · NA LEADER TODAY". */
  stat: string;
  /** Plays the deciding event (registered, or assumed). */
  attending: boolean;
  rows: RoadRow[];
  /** One line for a small "knock-on" card. */
  line: string;
  sub: string;
}
export interface RoadPlan {
  circuitId: number;
  events: Array<{ eventId: number; name: string; tier: string; region: string; startAt: number; place: string }>;
  eventId: number | null;
  eventName: string;
  tier: string;
  place: string;
  startAt: number;
  /** How attendance was decided. */
  attendance: 'registered' | 'region' | 'none';
  contenders: RoadContender[];
  notes: string[];
  /** The deciding event's entrant list: how many are in, whether it's final, and your own setting if you made one. */
  entry?: { registered: number | null; final: boolean; setting?: 'final' | 'open' };
}


const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;

export class RoadService extends BaseService {
  private circuits = new CircuitService();

  async load(circuitId: number): Promise<any | null> {
    const row = await db.get<{ value: string }>(`SELECT value FROM config WHERE key = ?`, [`road.${circuitId}`]).catch(() => null);
    try {
      return row?.value ? JSON.parse(row.value) : null;
    } catch {
      return null;
    }
  }

  async save(circuitId: number, state: unknown): Promise<void> {
    await db.run(`INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)`, [`road.${circuitId}`, JSON.stringify(state ?? null)]);
  }

  /** The deciding event's logo (Assets\\tournament logos, found by name like every other graphic). */
  eventLogo(name: string): { url: string; light: boolean } | null {
    const f = tournamentLogo(name);
    return f ? { url: imageDataUrl(f, 900), light: isLightLogo(f) } : null;
  }

  async plan(circuitId: number, eventId?: number | null): Promise<RoadPlan> {
    const circuit: any = (await this.circuits.getById(circuitId)) || {};
    const m = await qualificationService.tourModel(circuitId, circuit.has_points ? Number(circuit.qualification_limit) || 0 : 0);
    const slots = m.slots;
    const where = new Map<number, string>();
    for (const r of await this.query<any>(
      `SELECT ct.event_id, t.city, t.country_code FROM circuit_tournaments ct JOIN events e ON e.event_id = ct.event_id JOIN tournaments t ON t.tournament_id = e.tournament_id WHERE ct.circuit_id = ?`,
      [circuitId]
    ).catch(() => []))
      where.set(r.event_id, [r.city, r.country_code].filter(Boolean).join(', '));
    const evs = m.simEvents;
    const list = evs.map((e) => ({ eventId: e.eventId, name: e.name, tier: e.tier, region: e.region, startAt: e.startAt, place: where.get(e.eventId) || '' }));
    // Default: the event with the most at stake = the highest-points tier left, the latest of those.
    const tierTop = (tier: string) => Math.max(0, ...(m.tiers[tier]?.points || []).map((p) => p.points || 0)) + (m.tiers[tier]?.autoQual ? 1e6 : 0);
    const decider = list.find((e) => e.eventId === eventId) || [...list].sort((a, b) => tierTop(b.tier) - tierTop(a.tier) || b.startAt - a.startAt)[0] || null;
    const empty: RoadPlan = { circuitId, events: list, eventId: null, eventName: '', tier: '', place: '', startAt: 0, attendance: 'none', contenders: [], notes: [] };
    if (!decider) return { ...empty, notes: ['No events left on this tour.'] };
    const ei = evs.findIndex((e) => e.eventId === decider.eventId);
    const E = evs[ei];
    const short = (name: string) => name.replace(/\s+20\d\d$/, '').trim();
    const evName = (j: number) => short(evs[j].name);
    const P = m.list;
    const name = (i: number) => m.tagOf.get(P[i].discriminator) || P[i].discriminator;
    const opts = { slots, regions: m.regionalRegions, regionalSlots: m.regionalSlots };
    const mode = 'registered' as const;
    const reg = (r: string) => regionLabel(r) || r;

    // ── Today ──
    const today = qualifiers(P.map((p) => p.totalPoints), P.map((p) => (p.autoQualified ? 1 : 0)), P.map((p) => p.mainRegion), slots, opts.regions, opts.regionalSlots);
    const ranked = P.map((_, i) => i).filter((i) => !P[i].autoQualified).sort((a, b) => P[b].totalPoints - P[a].totalPoints);
    const rankOf = (i: number) => 1 + ranked.filter((j) => P[j].totalPoints > P[i].totalPoints).length;
    const tied = (i: number) => ranked.filter((j) => P[j].totalPoints === P[i].totalPoints).length > 1;
    const attending = (i: number) => canEnter(P[i], E, mode) && (!!E.registered || P[i].mainRegion === E.region || P[i].totalPoints > 0);

    // ── Who still depends on results ──
    const places = paidPlacements(E, m.tiers);
    const best = places[0];
    const base = new Map<number, Outlook>();
    const cands: number[] = [];
    for (const i of ranked) {
      if (cands.length >= MAX_CONTENDERS * 3) break;
      const here = attending(i);
      if (P[i].totalPoints <= 0 && !here) continue;
      const o = outlook(P, evs, m.tiers, opts, mode, i);
      base.set(i, o);
      if (o.sure.top) continue; // locked into the top N: nothing left to tell
      if (o.sure.any && !o.possibleTop) continue; // locked into their region's spot and can't reach the top N: the same
      if (!o.possible) {
        // Out as things stand; a result at this event could still change that.
        if (!here || !best) continue;
        if (!outlook(P, evs, m.tiers, opts, mode, i, { event: ei, placement: best.placement }).possible) continue;
      }
      cands.push(i);
    }
    const shown = cands.slice(0, MAX_CONTENDERS);

    const line = (o: Outlook, i: number, self: boolean): { line: string; sub: string; tone: RoadRow['tone'] } => {
      const r = reg(P[i].mainRegion);
      const pts = `${o.total} pts`;
      if (o.direct) return { line: 'Qualifies directly', sub: '', tone: 'in' };
      if (o.sure.top) return { line: `Top ${slots} on points`, sub: pts, tone: 'in' };
      if (o.sure.any)
        return o.possibleTop
          ? { line: `In: top ${slots}, or the ${r} spot`, sub: pts, tone: 'in' }
          : { line: `Locks the ${r} spot`, sub: pts, tone: 'in' };
      if (o.standstill) {
        const how = tell(o.sure.breaker, evName, name);
        return { line: how ? `In, unless ${how}` : 'In as things stand, not locked', sub: `${pts} · ${o.standstillTop ? `top ${slots}` : `${r} spot`} today`, tone: 'maybe' };
      }
      if (o.possible) {
        const how = tell(o.help, evName, name, self ? i : -2);
        return { line: how ? `Only if ${how}` : 'Needs results elsewhere', sub: pts, tone: 'maybe' };
      }
      return { line: 'Not enough', sub: pts, tone: 'out' };
    };
    const label = (p: number) => (p === 1 ? 'WIN' : `${ord(p).toUpperCase()}`);

    const contenders: RoadContender[] = shown.map((i) => {
      const here = attending(i);
      const b = base.get(i)!;
      const path = today.regional[i] > 0 ? `${reg(P[i].mainRegion)} LEADER TODAY` : today.credit[i] > 0 ? `IN THE TOP ${slots} TODAY` : '';
      const stat = [P[i].totalPoints > 0 ? `${tied(i) ? 'T-' : ''}${ord(rankOf(i)).toUpperCase()}` : '', `${P[i].totalPoints} PTS`, path].filter(Boolean).join(' · ');
      let rows: RoadRow[] = [];
      if (here) {
        const raw = [...places.map((pl) => ({ p: pl.placement, o: outlook(P, evs, m.tiers, opts, mode, i, { event: ei, placement: pl.placement }) })), { p: 0, o: outlook(P, evs, m.tiers, opts, mode, i, { event: ei, placement: null }) }].map((x) => ({
          p: x.p,
          ...line(x.o, i, true),
        }));
        // Neighbours that read the same become one row ("3RD OR LOWER", "ANY RESULT").
        const groups: Array<{ from: number; to: number; line: string; sub: string; tone: RoadRow['tone'] }> = [];
        for (const r of raw) {
          const last = groups[groups.length - 1];
          if (last && last.line === r.line && last.tone === r.tone) last.to = r.p;
          else groups.push({ from: r.p, to: r.p, line: r.line, sub: r.sub, tone: r.tone });
        }
        // Four rows at most: the lowest ones fold together (the better result's line, marked as "at best").
        while (groups.length > 4) {
          const b2 = groups.pop()!;
          const a2 = groups[groups.length - 1];
          a2.to = b2.to;
          if (a2.tone !== b2.tone) a2.tone = 'maybe';
        }
        rows = groups.map((g, n) => ({
          label: groups.length === 1 ? 'ANY RESULT' : g.from === 0 ? `BELOW ${ord(places[places.length - 1]?.placement || 8).toUpperCase()}` : g.to === 0 ? (n === 0 ? 'ANY RESULT' : `${label(g.from)} OR LOWER`) : g.from === g.to ? label(g.from) : `${label(g.from)} TO ${ord(g.to).toUpperCase()}`,
          line: g.line,
          sub: g.sub,
          tone: g.tone,
        }));
      } else {
        const l = line(b, i, false);
        rows = [{ label: 'NOT THERE', line: l.line, sub: l.sub, tone: l.tone }];
      }
      const first = rows[0];
      const std = (m.standings as any[]).find((s) => String(s.discriminator) === P[i].discriminator);
      return {
        disc: P[i].discriminator,
        name: String(std?.gamertag || name(i)),
        prefix: String(std?.prefix || ''),
        country: String(std?.customCountry || std?.country || ''),
        character: '',
        points: P[i].totalPoints,
        rank: rankOf(i),
        stat,
        attending: here,
        rows,
        line: here ? '' : first?.line || '',
        sub: here ? '' : first?.sub || '',
      };
    });
    // Players with the most riding on it first: at the event, then by points.
    contenders.sort((a, b) => Number(b.attending) - Number(a.attending) || b.points - a.points);

    // Country (for players with no tour results yet) and character (their main for the tour's game).
    const game = await this.queryOne<{ game_id: number }>(`SELECT game_id FROM circuit_games WHERE circuit_id = ? ORDER BY display_order LIMIT 1`, [circuitId]).catch(() => null);
    for (const c of contenders) {
      if (!c.country) {
        const r = await this.queryOne<{ c: string }>(`SELECT COALESCE(NULLIF(custom_country, ''), country, '') AS c FROM players WHERE discriminator = ?`, [c.disc]).catch(() => null);
        c.country = r?.c || '';
      }
      if (game?.game_id) {
        const r = await this.queryOne<{ name: string }>(
          `SELECT ch.name FROM player_characters pc JOIN characters ch ON ch.id = pc.character_id WHERE pc.discriminator = ? AND pc.game_id = ? LIMIT 1`,
          [c.disc, game.game_id]
        ).catch(() => null);
        c.character = r?.name || '';
      }
    }

    const notes: string[] = [];
    const attendance: RoadPlan['attendance'] = E.registered ? 'registered' : 'region';
    if (!E.registered) notes.push(`No entrant list for ${short(E.name)} yet, so anyone who could enter is counted as playing it.`);
    else if (!E.registrationFinal) notes.push(`start.gg still shows ${short(E.name)} registration as open (${E.registered.size} in). Only registered players are counted as playing it.`);
    if (evs.length > 1) notes.push(`The other event${evs.length === 2 ? '' : 's'} left (${evs.map((_, j) => j).filter((j) => j !== ei).map(evName).join(', ')}) ${evs.length === 2 ? 'is' : 'are'} counted too: "in" means in whatever happens there.`);
    if (cands.length > shown.length) notes.push(`${cands.length - shown.length} more players could still get in; the ${MAX_CONTENDERS} closest are listed.`);
    return {
      circuitId,
      events: list,
      eventId: decider.eventId,
      eventName: decider.name,
      tier: decider.tier,
      place: decider.place,
      startAt: decider.startAt,
      attendance,
      contenders,
      notes,
      entry: { registered: E.registered ? E.registered.size : null, final: !!E.registrationFinal, setting: (await getEntryRule(E.eventId)).list },
    };
  }
}

export const roadService = new RoadService();
