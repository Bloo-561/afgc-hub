// src/main/services/top8.service.ts
import { BaseService } from './base.service';
import { startgg } from './import.service';
import { csvCell, characterImageFile, MATCHUP_FRAME, RESULTS_ROW_FRAME } from './circuit.service';

interface LivePhase {
  phase_name: string;
  phase_group: string;
  label: string;
  group_id: number | null;
  phase_order: number;
  state: string | null;
}

/** start.gg phases per event, kept for a minute so switching brackets is instant. */
const liveCache = new Map<number, { at: number; phases: LivePhase[] }>();

function participantKey(p: any): string {
  return (p?.user?.discriminator || p?.gamerTag || '').trim();
}

export class Top8Service extends BaseService {
  private async importedPhases(eventId: number): Promise<{ phase_name: string; phase_group: string; label: string }[]> {
    const results = await this.query(
      `SELECT DISTINCT phase_name, phase_group 
       FROM sets 
       WHERE event_id = ? 
       ORDER BY phase_name, phase_group`,
      [eventId]
    );
    return results.map((r: any) => ({
      phase_name: r.phase_name || 'Unknown Phase',
      phase_group: r.phase_group || '1',
      label: r.phase_name ? `${r.phase_name}${r.phase_group && r.phase_group !== '1' ? ` (${r.phase_group})` : ''}` : 'Unknown Phase',
    }));
  }

  /**
   * Every phase and bracket of the event, straight from start.gg (so Top 48,
   * Top 24 and Top 8 show up even before they are played), falling back to
   * what has been imported when start.gg can't be reached.
   */
  private async livePhases(eventId: number): Promise<LivePhase[]> {
    const hit = liveCache.get(eventId);
    if (hit && Date.now() - hit.at < 60_000) return hit.phases;
    const client = await startgg();
    const phases = await client.eventPhases(eventId);
    const out: LivePhase[] = [];
    for (const ph of phases) {
      const groups = ph.phaseGroups?.nodes || [];
      for (const g of groups) {
        out.push({
          phase_name: ph.name,
          phase_group: g.displayIdentifier || '1',
          label: groups.length > 1 ? `${ph.name}: ${g.displayIdentifier}` : ph.name,
          group_id: Number(g.id),
          phase_order: ph.phaseOrder ?? 0,
          state: g.state || ph.state || null,
        });
      }
    }
    liveCache.set(eventId, { at: Date.now(), phases: out });
    return out;
  }

  async getPhases(eventId: number): Promise<{ phase_name: string; phase_group: string; label: string; phase_order?: number; live?: boolean }[]> {
    const imported = await this.importedPhases(eventId);
    if (eventId <= 0) return imported;
    try {
      const live = await this.livePhases(eventId);
      if (!live.length) return imported;
      const seen = new Set(live.map((p) => `${p.phase_name}|${p.phase_group}`));
      // Keep any imported bracket start.gg no longer lists.
      const extra = imported.filter((p) => !seen.has(`${p.phase_name}|${p.phase_group}`));
      return [...live.map((p) => ({ ...p, live: true })), ...extra];
    } catch {
      return imported;
    }
  }

  private async liveGroupId(eventId: number, phaseName: string, phaseGroup: string): Promise<number | null> {
    if (eventId <= 0) return null;
    try {
      const live = await this.livePhases(eventId);
      return live.find((p) => p.phase_name === phaseName && p.phase_group === phaseGroup)?.group_id ?? null;
    } catch {
      return null;
    }
  }

  /** Saves players seen in a live bracket so names and countries are available everywhere. */
  private async rememberPlayers(entrants: any[]): Promise<Array<{ discriminator: string; gamertag: string }>> {
    const out: Array<{ discriminator: string; gamertag: string }> = [];
    for (const e of entrants) {
      const part = e?.participants?.[0];
      const d = participantKey(part);
      if (!d) continue;
      await this.run(
        `INSERT INTO players (discriminator, gamertag, prefix, country) VALUES (?, ?, ?, ?)
         ON CONFLICT(discriminator) DO UPDATE SET
           gamertag = COALESCE(NULLIF(players.gamertag, ''), excluded.gamertag),
           prefix = COALESCE(players.prefix, excluded.prefix),
           country = COALESCE(NULLIF(players.country, ''), excluded.country)`,
        [d, part.gamerTag || d, part.prefix || '', part.user?.location?.country || '']
      );
      const row = await this.queryOne(`SELECT COALESCE(NULLIF(custom_gamertag, ''), gamertag, discriminator) AS tag FROM players WHERE discriminator = ?`, [d]);
      out.push({ discriminator: d, gamertag: row?.tag || part.gamerTag || d });
    }
    return out;
  }

  /**
   * The 8 players of a Top 8 bracket in slot order: winners semi 1 (two
   * players), winners semi 2, losers round 1 match A, match B. Works before
   * the bracket starts, from start.gg's seeding. Null when it can't tell.
   */
  async getBracketSlots(eventId: number, phaseName: string, phaseGroup: string) {
    const groupId = await this.liveGroupId(eventId, phaseName, phaseGroup);
    if (!groupId) return null;
    const client = await startgg();
    let fromSets: Array<{ discriminator: string; gamertag: string } | null> | null = null;
    try {
      fromSets = await this.slotsFromSets(client, groupId);
    } catch {
      /* fall through to seeding */
    }
    if (fromSets && fromSets.length === 8 && fromSets.every(Boolean)) return fromSets;
    return this.slotsFromSeeds(client, groupId);
  }

  /**
   * start.gg's own Top 8 layout by group seed: 1v4 and 2v3 in winners,
   * 8v5 and 7v6 in losers round 1 (matches the bracket page).
   */
  private async slotsFromSeeds(client: any, groupId: number) {
    const seeds = (await client.phaseGroupSeeds(groupId)).filter((x: any) => x?.entrant);
    if (seeds.length !== 8) return null;
    const num = (x: any) => Number(x.groupSeedNum ?? x.seedNum ?? 999);
    seeds.sort((a: any, b: any) => num(a) - num(b));
    const layout = [1, 4, 2, 3, 8, 5, 7, 6];
    const entrants = layout.map((n) => seeds[n - 1].entrant);
    const known = await this.rememberPlayers(entrants);
    const byKey = new Map(known.map((k) => [k.discriminator, k]));
    const out = entrants.map((e: any) => {
      const d = participantKey(e.participants?.[0]);
      return d ? byKey.get(d) || { discriminator: d, gamertag: d } : null;
    });
    return out.every(Boolean) ? out : null;
  }

  private async slotsFromSets(client: any, groupId: number) {
    const sets = await client.phaseGroupSets(groupId);
    const byRound = new Map<number, any[]>();
    for (const st of sets) {
      const r = Number(st.round);
      if (!Number.isFinite(r) || r === 0) continue;
      byRound.set(r, [...(byRound.get(r) || []), st]);
    }
    const order = (a: any, b: any) => {
      const x = String(a.identifier || '');
      const y = String(b.identifier || '');
      return x.length - y.length || x.localeCompare(y);
    };
    // Winners semis: the last winners round with two sets.
    const winners = [...byRound.keys()].filter((r) => r > 0 && byRound.get(r)!.length === 2).sort((a, b) => b - a)[0];
    // Losers round 1 of the Top 8: the earlier of the last two losers rounds with two sets.
    const losers = [...byRound.keys()].filter((r) => r < 0 && byRound.get(r)!.length === 2).sort((a, b) => a - b).slice(0, 2).pop();
    if (winners === undefined || losers === undefined) return null;
    const matches = [...byRound.get(winners)!.sort(order), ...byRound.get(losers)!.sort(order)];
    const entrants = matches.flatMap((st) => [st.slots?.[0]?.entrant, st.slots?.[1]?.entrant]);
    const known = await this.rememberPlayers(entrants.filter(Boolean));
    const byKey = new Map(known.map((k) => [k.discriminator, k]));
    return entrants.map((e) => {
      const d = e ? participantKey(e.participants?.[0]) : '';
      return d ? byKey.get(d) || { discriminator: d, gamertag: d } : null;
    });
  }

  async getPlayersForPhase(eventId: number, phaseName: string, phaseGroup: string): Promise<{ discriminator: string; gamertag: string }[]> {
    const groupId = await this.liveGroupId(eventId, phaseName, phaseGroup);
    if (groupId) {
      try {
        const client = await startgg();
        const seeds = await client.phaseGroupSeeds(groupId);
        const live = await this.rememberPlayers(seeds.map((x: any) => x.entrant).filter(Boolean));
        if (live.length) return live.sort((a, b) => a.gamertag.localeCompare(b.gamertag));
      } catch {
        /* fall back to imported sets */
      }
    }
    const results = await this.query(
      `SELECT DISTINCT 
         s.user1_discriminator as discriminator,
         COALESCE(NULLIF(p.custom_gamertag, ''), p.gamertag, s.user1_discriminator) as gamertag
       FROM sets s
       LEFT JOIN players p ON s.user1_discriminator = p.discriminator
       WHERE s.event_id = ? AND s.phase_name = ? AND s.phase_group = ?
       UNION
       SELECT DISTINCT 
         s.user2_discriminator as discriminator,
         COALESCE(NULLIF(p.custom_gamertag, ''), p.gamertag, s.user2_discriminator) as gamertag
       FROM sets s
       LEFT JOIN players p ON s.user2_discriminator = p.discriminator
       WHERE s.event_id = ? AND s.phase_name = ? AND s.phase_group = ?`,
      [eventId, phaseName, phaseGroup, eventId, phaseName, phaseGroup]
    );
    return results;
  }

  async getCharacters(gameId: number): Promise<{ id: number; name: string; image_url?: string; full_image_path?: string }[]> {
    return this.query(
      `SELECT id, name, image_url, full_image_path FROM characters WHERE game_id = ? ORDER BY name`,
      [gameId]
    );
  }

  async getPlayerCharacterForEvent(discriminator: string, eventId: number, gameId: number): Promise<{ id: number; name: string } | null> {
    const result = await this.queryOne(
      `SELECT c.id, c.name
       FROM player_characters pc
       JOIN characters c ON pc.character_id = c.id
       WHERE pc.discriminator = ? AND pc.game_id = ?
       LIMIT 1`,
      [discriminator, gameId]
    );
    return result || null;
  }

  async getEventStandings(eventId: number): Promise<{ discriminator: string; gamertag: string; country: string; social: string; placement: number }[]> {
    const results = await this.query(
      `SELECT 
         pr.discriminator,
         COALESCE(NULLIF(p.custom_gamertag, ''), p.gamertag, pr.discriminator) as gamertag,
         COALESCE(NULLIF(p.custom_country, ''), p.country, '') as country,
         COALESCE(NULLIF(p.custom_twitter, ''), p.twitter, '') as social,
         pr.placement
       FROM player_results pr
       LEFT JOIN players p ON pr.discriminator = p.discriminator
       WHERE pr.event_id = ?
       ORDER BY pr.placement ASC
       LIMIT 8`,
      [eventId]
    );
    return results;
  }

  async getPointsForEvent(circuitId: number, eventId: number): Promise<{ placement: string; points: number; auto_qualify: number }[]> {
    const circuitTournament = await this.queryOne(
      'SELECT tier_name FROM circuit_tournaments WHERE circuit_id = ? AND event_id = ?',
      [circuitId, eventId]
    );
    if (!circuitTournament) return [];

    const results = await this.query(
      `SELECT placement, points, COALESCE(auto_qualify, 0) AS auto_qualify
       FROM circuit_points_config 
       WHERE circuit_id = ? AND tier_name = ?
       ORDER BY placement_order`,
      [circuitId, circuitTournament.tier_name]
    );
    return results;
  }

  async exportTop8(data: {
    players: any[];
    tournamentName: string;
    gameName: string;
    logoPath: string;
    slots: string[];
  }): Promise<{ success: boolean; data: string; fileName: string }> {
    try {
      const headers = ['Match', 'Player Name', 'Country', 'Country Flag', 'Character', 'Character Image', 'Tournament Name', 'Tournament Logo', 'Game Name'];
      const rows = data.players.map((p, i) => [
        data.slots[i] || `Slot ${i + 1}`,
        p.name || '',
        p.country || '',
        p.flag || '',
        p.character || '',
        (characterImageFile(data.gameName, p.character || '', MATCHUP_FRAME) || p.character_image || ''),
        data.tournamentName || '',
        data.logoPath || '',
        data.gameName || '',
      ]);

      const csvContent = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');

      const csvData = '\uFEFF' + csvContent;
      const fileName = `top8_${data.tournamentName.replace(/[^a-zA-Z0-9]/g, '_')}_${data.gameName.replace(/[^a-zA-Z0-9]/g, '_')}.csv`;

      return { success: true, data: csvData, fileName };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, data: '', fileName: '' };
    }
  }

  async exportResults(data: {
    players: any[];
    tournamentName: string;
    gameName: string;
    logoPath: string;
    gameLogoPath: string;
  }): Promise<{ success: boolean; data: string; fileName: string }> {
    try {
      const headers = ['Placement', 'Player Name', 'Player Social', 'Country', 'Character', 'Character Image', 'Points', 'Tournament Logo', 'Game Logo', 'Country Flag'];
      const rows = data.players.map((p) => [
        p.placement || '',
        p.name || '',
        p.social || '',
        p.country || '',
        p.character || '',
        (characterImageFile(data.gameName, p.character || '', p.placement === '1st' ? undefined : RESULTS_ROW_FRAME) || p.character_image || ''),
        `${p.points || 0} pts`,
        data.logoPath || '',
        data.gameLogoPath || '',
        p.flag || '',
      ]);

      const csvContent = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');

      const csvData = '\uFEFF' + csvContent;
      const fileName = `top8_results_${data.tournamentName.replace(/[^a-zA-Z0-9]/g, '_')}_${data.gameName.replace(/[^a-zA-Z0-9]/g, '_')}.csv`;

      return { success: true, data: csvData, fileName };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, data: '', fileName: '' };
    }
  }

  async getGameLogo(gameAbbr: string): Promise<string | null> {
    // This would search the filesystem for a logo
    // For now, return null
    return null;
  }

  /**
   * What a post about this event needs: the tournament's hashtag and the
   * circuits (pro tours) the event counts for, with their hashtags and
   * which placements qualify.
   */
  async getPostContext(eventId: number) {
    const t = await this.queryOne(
      `SELECT t.tournament_id, t.name, COALESCE(t.hashtag, '') AS hashtag
       FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id WHERE e.event_id = ?`,
      [eventId]
    );
    const circuits = await this.query(
      `SELECT c.id, c.name, COALESCE(c.hashtag, '') AS hashtag, COALESCE(c.qualify_note, '') AS qualify_note, ct.tier_name
       FROM circuit_tournaments ct JOIN circuits c ON c.id = ct.circuit_id
       WHERE ct.event_id = ? ORDER BY c.archived, c.display_order, c.id`,
      [eventId]
    );
    const out = [];
    for (const c of circuits) {
      // Places that qualify: marked in the points table, or covered by the
      // circuit's auto-qualify rule for this tier's group.
      const rows = await this.query(
        `SELECT placement FROM circuit_points_config WHERE circuit_id = ? AND tier_name = ? AND COALESCE(auto_qualify, 0) = 1`,
        [c.id, c.tier_name]
      );
      const rule = await this.queryOne(
        `SELECT MAX(aq.max_placement) AS max_placement FROM circuit_auto_qualify aq
         WHERE aq.circuit_id = ? AND aq.tier_group IN (
           SELECT COALESCE(NULLIF(tier_group, ''), tier_name) FROM circuit_points_config WHERE circuit_id = ? AND tier_name = ?
           UNION SELECT ?)`,
        [c.id, c.id, c.tier_name, c.tier_name]
      );
      const byRule = ['1st', '2nd', '3rd', '4th', '5th', '7th'].filter((p) => parseInt(p, 10) <= (rule?.max_placement || 0));
      const qualifying = [...new Set([...rows.map((r: any) => String(r.placement)), ...byRule])];
      out.push({
        id: c.id,
        name: c.name,
        hashtag: c.hashtag,
        qualifyNote: c.qualify_note || defaultQualifyNote(c.name),
        qualifyingPlacements: qualifying,
      });
    }
    return { tournamentId: t?.tournament_id ?? null, tournamentName: t?.name ?? '', tournamentHashtag: t?.hashtag ?? '', circuits: out };
  }

  async saveHashtags(data: { tournamentId?: number | null; tournamentHashtag?: string; circuitId?: number | null; circuitHashtag?: string; qualifyNote?: string }) {
    const tag = (v?: string) => {
      const s = String(v ?? '').trim().replace(/^#+/, '').replace(/\s+/g, '');
      return s ? `#${s}` : '';
    };
    if (data.tournamentId != null && data.tournamentHashtag !== undefined) {
      await this.run(`UPDATE tournaments SET hashtag = ? WHERE tournament_id = ?`, [tag(data.tournamentHashtag), data.tournamentId]);
    }
    if (data.circuitId != null) {
      if (data.circuitHashtag !== undefined) await this.run(`UPDATE circuits SET hashtag = ? WHERE id = ?`, [tag(data.circuitHashtag), data.circuitId]);
      if (data.qualifyNote !== undefined) await this.run(`UPDATE circuits SET qualify_note = ? WHERE id = ?`, [data.qualifyNote.trim(), data.circuitId]);
    }
    return { success: true };
  }
}

/** "Arc World Tour 2026/2027" → "Qualifies for AWT Finals". */
export function defaultQualifyNote(circuitName: string): string {
  const words = circuitName.replace(/\d[\d/\-–]*/g, ' ').split(/\s+/).filter(Boolean);
  const initials = words.map((w) => w[0].toUpperCase()).join('');
  return `Qualifies for ${initials || circuitName} Finals`;
}
