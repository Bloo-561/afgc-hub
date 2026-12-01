// src/main/services/liquipedia.service.ts
import axios from 'axios';
import { BaseService } from './base.service';

export interface LiquipediaEvent {
  pageid: number;
  pagename: string;
  name: string;
  game: string;
  type: string;
  startdate: string;
  enddate: string;
  liquipediatier: string;
  liquipediatiertype: string;
  publishertier?: string;
  prizepool: number;
  participantsnumber: number;
  status: string;
  seriespage?: string;
  serieslist?: any;
  locations?: any;
  format?: string;
  sponsors?: string;
  extradata?: any;
}

export interface LiquipediaPlayer {
  pageid: number;
  pagename: string;
  id: string;
  alternateid?: string;
  name: string;
  localizedname?: string;
  type: string;
  nationality: string;
  region?: string;
  birthdate?: string;
  teampagename?: string;
  teamtemplate?: string;
  links?: {
    twitter?: string;
    twitch?: string;
    youtube?: string;
    instagram?: string;
  };
  earnings: number;
  earningsbyyear?: any;
  extradata?: any;
}

export interface LiquipediaPlacement {
  pageid: number;
  pagename: string;
  tournament: string;
  series: string;
  placement: string;
  prizemoney: number;
  individualprizemoney: number;
  weight: number;
  liquipediatier: string;
  game: string;
  opponentname: string;
  opponentplayers: any[];
  date: string;
  extradata?: any;
}

export interface MatchResult {
  found: boolean;
  confidence: 'high' | 'medium' | 'low';
  liquipediaId: string;
  startggId: string;
  name: string;
  date: string;
  tier: string;
  tierWeight: number;
}

const TIER_WEIGHTS: Record<string, number> = {
  '1': 1.5,
  '2': 1.3,
  '3': 1.1,
  '4': 0.9,
  '5': 0.7,
  'S-Tier': 1.5,
  'A-Tier': 1.3,
  'B-Tier': 1.1,
  'C-Tier': 0.9,
  'D-Tier': 0.7,
  'Premier': 1.4,
  'Major': 1.2,
  'Minor': 1.0,
  'Qualifier': 0.8,
  'Weekly': 0.6,
};

export class LiquipediaService extends BaseService {
  private baseUrl = 'https://api.liquipedia.net/api/v3';
  private apiKey: string;
  private wiki: string = 'fighters';

  constructor(apiKey: string) {
    super();
    this.apiKey = apiKey;
  }

  // ── Generic request handler ──
  private async request<T>(
    endpoint: string,
    params: Record<string, any> = {}
  ): Promise<T[]> {
    if (!this.apiKey) {
      console.warn('⚠️ No Liquipedia API key set');
      return [];
    }

    try {
      const response = await axios.get(`${this.baseUrl}/${endpoint}`, {
        params: {
          wiki: this.wiki,
          ...params,
        },
        headers: {
          'Authorization': `Apikey ${this.apiKey}`,
          'Accept-Encoding': 'gzip',
        },
        timeout: 30000,
      });

      if (response.data.error) {
        console.error('Liquipedia API error:', response.data.error);
        return [];
      }

      return response.data.result || [];
    } catch (error) {
      console.error(`Liquipedia API error (${endpoint}):`, error);
      return [];
    }
  }

  // ── Get event by name ──
  async getEvent(name: string, gameName?: string): Promise<LiquipediaEvent | null> {
    let conditions = `[[name::${name}]]`;
    if (gameName) {
      conditions += ` AND [[game::${gameName}]]`;
    }
    const results = await this.request<LiquipediaEvent>('event', {
      conditions,
      limit: 1,
    });
    if (results.length > 0) return results[0];

    // Try fuzzy match (remove common suffixes)
    const cleaned = name
      .replace(/\s*\(.*\)$/, '')
      .replace(/\s*202[0-9]$/, '')
      .trim();
    
    if (cleaned !== name) {
      const fuzzyResults = await this.request<LiquipediaEvent>('event', {
        conditions: `[[name::${cleaned}]]`,
        limit: 1,
      });
      if (fuzzyResults.length > 0) return fuzzyResults[0];
    }

    return null;
  }

  // ── Get events by date range ──
  async getEventsByDate(
    startDate: string,
    endDate: string,
    limit: number = 100
  ): Promise<LiquipediaEvent[]> {
    return this.request<LiquipediaEvent>('event', {
      conditions: `[[startdate::>${startDate}]] AND [[startdate::<${endDate}]]`,
      query: 'pageid,pagename,name,startdate,enddate,liquipediatier,prizepool,game,status',
      order: 'startdate DESC',
      limit,
    });
  }

  // ── Get player by name ──
  async getPlayer(name: string): Promise<LiquipediaPlayer | null> {
    const results = await this.request<LiquipediaPlayer>('player', {
      conditions: `[[name::${name}]]`,
      limit: 1,
    });
    if (results.length > 0) return results[0];

    const cleaned = name.replace(/[^a-zA-Z0-9]/g, '');
    if (cleaned !== name) {
      const fuzzyResults = await this.request<LiquipediaPlayer>('player', {
        conditions: `[[name::${cleaned}]]`,
        limit: 1,
      });
      if (fuzzyResults.length > 0) return fuzzyResults[0];
    }

    return null;
  }

  // ── Get placements for an event ──
  async getPlacements(eventName: string): Promise<LiquipediaPlacement[]> {
    return this.request<LiquipediaPlacement>('placement', {
      conditions: `[[tournament::${eventName}]]`,
      query: 'tournament,placement,prizemoney,opponentname,opponentplayers,date,liquipediatier,game',
      order: 'placement ASC',
      limit: 100,
    });
  }

  // ── Get tier weight ──
  getTierWeight(tier: string): number {
    return TIER_WEIGHTS[tier] || 1.0;
  }

  // ── Match start.gg event to Liquipedia event ──
  async matchEvent(
    startggName: string,
    startggDate?: number,
    startggGame?: string
  ): Promise<MatchResult | null> {
    // Try exact match first
    let lpEvent = await this.getEvent(startggName, startggGame);
    if (lpEvent) {
      return {
        found: true,
        confidence: 'high',
        liquipediaId: String(lpEvent.pageid),
        startggId: '',
        name: lpEvent.name,
        date: lpEvent.startdate,
        tier: lpEvent.liquipediatier,
        tierWeight: this.getTierWeight(lpEvent.liquipediatier),
      };
    }

    // Try by date range
    if (startggDate) {
      const date = new Date(startggDate * 1000);
      const start = new Date(date);
      start.setDate(start.getDate() - 14);
      const end = new Date(date);
      end.setDate(end.getDate() + 14);
      
      const events = await this.getEventsByDate(
        start.toISOString().split('T')[0],
        end.toISOString().split('T')[0]
      );
      
      let filtered = events;
      if (startggGame) {
        filtered = events.filter(t => 
          t.game?.toLowerCase().includes(startggGame.toLowerCase()) ||
          startggGame.toLowerCase().includes(t.game?.toLowerCase() || '')
        );
      }
      
      const cleaned = startggName
        .replace(/\s*\(.*\)$/, '')
        .replace(/\s*202[0-9]$/, '')
        .trim()
        .toLowerCase();
      
      for (const t of filtered) {
        const tName = t.name.toLowerCase();
        if (tName.includes(cleaned) || cleaned.includes(tName)) {
          return {
            found: true,
            confidence: 'medium',
            liquipediaId: String(t.pageid),
            startggId: '',
            name: t.name,
            date: t.startdate,
            tier: t.liquipediatier,
            tierWeight: this.getTierWeight(t.liquipediatier),
          };
        }
      }
      
      if (filtered.length > 0) {
        const t = filtered[0];
        return {
          found: true,
          confidence: 'low',
          liquipediaId: String(t.pageid),
          startggId: '',
          name: t.name,
          date: t.startdate,
          tier: t.liquipediatier,
          tierWeight: this.getTierWeight(t.liquipediatier),
        };
      }
    }

    return null;
  }

  // ── Match start.gg player to Liquipedia ──
  async matchPlayer(
    startggName: string,
    startggCountry?: string
  ): Promise<{ found: boolean; player: LiquipediaPlayer | null; confidence: 'high' | 'medium' | 'low' }> {
    let lpPlayer = await this.getPlayer(startggName);
    if (lpPlayer) {
      return { found: true, player: lpPlayer, confidence: 'high' };
    }

    const cleaned = startggName
      .replace(/^\[.*?\]\s*/, '')
      .replace(/\s*\(.*\)$/, '')
      .trim();
    
    if (cleaned !== startggName) {
      lpPlayer = await this.getPlayer(cleaned);
      if (lpPlayer) {
        return { found: true, player: lpPlayer, confidence: 'medium' };
      }
    }

    if (startggCountry) {
      const players = await this.request<LiquipediaPlayer>('player', {
        conditions: `[[nationality::${startggCountry}]]`,
        limit: 50,
      });
      
      for (const p of players) {
        if (p.name.toLowerCase().includes(cleaned.toLowerCase()) ||
            cleaned.toLowerCase().includes(p.name.toLowerCase())) {
          return { found: true, player: p, confidence: 'medium' };
        }
      }
    }

    return { found: false, player: null, confidence: 'low' };
  }

  // ── Enrich event with Liquipedia tier ──
  async enrichEvent(eventId: number, eventName: string, startAt?: number, gameName?: string): Promise<void> {
    const match = await this.matchEvent(eventName, startAt, gameName);
    if (!match) {
      console.log(`⚠️ No Liquipedia match found for event: ${eventName}`);
      return;
    }

    await this.run(
      `UPDATE events 
       SET liquipedia_tier = ?,
           liquipedia_tier_weight = ?,
           liquipedia_id = ?
       WHERE event_id = ?`,
      [
        match.tier,
        match.tierWeight,
        match.liquipediaId,
        eventId
      ]
    );

    console.log(`✅ Updated event ${eventId} with Liquipedia tier: ${match.tier} (weight: ${match.tierWeight})`);
  }

  // ── Enrich player with Liquipedia data ──
  async enrichPlayer(discriminator: string, gamertag: string, country?: string): Promise<void> {
    const result = await this.matchPlayer(gamertag, country);
    if (!result.found || !result.player) {
      console.log(`⚠️ No Liquipedia match found for player: ${gamertag}`);
      return;
    }

    const player = result.player;
    await this.run(
      `UPDATE players 
       SET real_name = ?,
           team = ?,
           liquipedia_id = ?,
           country = COALESCE(custom_country, ?, country),
           twitter = COALESCE(custom_twitter, ?, twitter),
           bluesky = COALESCE(custom_bluesky, ?, bluesky)
       WHERE discriminator = ?`,
      [
        player.name || null,
        player.teampagename || null,
        String(player.pageid),
        player.nationality || null,
        player.links?.twitter || null,
        player.links?.instagram || null,
        discriminator
      ]
    );

    console.log(`✅ Updated player ${gamertag} with Liquipedia data (confidence: ${result.confidence})`);
  }

  // ── Cross-reference all events ──
  async crossReferenceAllEvents(): Promise<{ total: number; matched: number; failed: number }> {
    const events = await this.query<{ event_id: number; name: string; start_at?: number; game_name?: string }>(
      `SELECT e.event_id, e.name, e.start_at, g.name as game_name
       FROM events e
       LEFT JOIN games g ON e.game_id = g.startgg_id`
    );
    
    let matched = 0;
    let failed = 0;

    for (const ev of events) {
      try {
        const match = await this.matchEvent(ev.name, ev.start_at, ev.game_name);
        if (match) {
          await this.run(
            `UPDATE events 
             SET liquipedia_tier = ?,
                 liquipedia_tier_weight = ?,
                 liquipedia_id = ?
             WHERE event_id = ?`,
            [match.tier, match.tierWeight, match.liquipediaId, ev.event_id]
          );
          matched++;
        } else {
          failed++;
        }
      } catch (err) {
        failed++;
        console.error(`Failed to match event ${ev.name}:`, err);
      }
    }

    return { total: events.length, matched, failed };
  }

  // ── Cross-reference all players ──
  async crossReferenceAllPlayers(): Promise<{ total: number; matched: number; failed: number }> {
    const players = await this.query<{ discriminator: string; gamertag: string; country?: string }>(
      'SELECT discriminator, gamertag, country FROM players'
    );
    
    let matched = 0;
    let failed = 0;

    for (const p of players) {
      try {
        const result = await this.matchPlayer(p.gamertag, p.country);
        if (result.found && result.player) {
          await this.enrichPlayer(p.discriminator, p.gamertag, p.country);
          matched++;
        } else {
          failed++;
        }
      } catch (err) {
        failed++;
        console.error(`Failed to match player ${p.gamertag}:`, err);
      }
    }

    return { total: players.length, matched, failed };
  }

  // ── Enrich all events for a tournament ──
  async enrichTournamentEvents(tournamentId: number): Promise<{ total: number; matched: number; failed: number }> {
    const tournament = await this.queryOne<{ name: string; start_at?: number }>(
      'SELECT name, start_at FROM tournaments WHERE tournament_id = ?',
      [tournamentId]
    );
    if (!tournament) {
      return { total: 0, matched: 0, failed: 0 };
    }

    const events = await this.query<{ event_id: number; name: string; game_name?: string }>(
      `SELECT e.event_id, e.name, g.name as game_name
       FROM events e
       LEFT JOIN games g ON e.game_id = g.startgg_id
       WHERE e.tournament_id = ?`,
      [tournamentId]
    );

    let matched = 0;
    let failed = 0;

    for (const ev of events) {
      try {
        const match = await this.matchEvent(ev.name, tournament.start_at, ev.game_name);
        if (match) {
          await this.run(
            `UPDATE events 
             SET liquipedia_tier = ?,
                 liquipedia_tier_weight = ?,
                 liquipedia_id = ?
             WHERE event_id = ?`,
            [match.tier, match.tierWeight, match.liquipediaId, ev.event_id]
          );
          matched++;
        } else {
          failed++;
        }
      } catch (err) {
        failed++;
        console.error(`Failed to match event ${ev.name}:`, err);
      }
    }

    return { total: events.length, matched, failed };
  }
}