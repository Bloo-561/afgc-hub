// src/main/startgg/client.ts
//
// One start.gg GraphQL client for the whole app.
// - A shared rate limiter keeps every caller under start.gg's 80 req/min.
// - Rate-limit and network errors are retried with backoff.
// - "Too complex" responses surface as ComplexityError so pagers can shrink.
// - Every request accepts an AbortSignal so long jobs can be cancelled.
import axios from 'axios';
import * as Q from './queries';

// AFGC_STARTGG_URL lets tests point the app at a local mock server.
const API_URL = process.env.AFGC_STARTGG_URL || 'https://api.start.gg/gql/alpha';
const MAX_PER_MINUTE = 70;
const MIN_SPACING_MS = 760;

export class StartggError extends Error {
  constructor(message: string, public kind: 'auth' | 'rate' | 'complexity' | 'notfound' | 'network' | 'graphql' | 'cancelled' | 'notoken') {
    super(message);
  }
}

/* ───────────── shared limiter ───────────── */

const recent: number[] = [];
let chain: Promise<void> = Promise.resolve();

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new StartggError('Cancelled', 'cancelled'));
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new StartggError('Cancelled', 'cancelled'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Resolves when this caller may send a request. Callers are served in order. */
function acquireSlot(signal?: AbortSignal): Promise<void> {
  const next = chain.then(async () => {
    for (;;) {
      if (signal?.aborted) throw new StartggError('Cancelled', 'cancelled');
      const now = Date.now();
      while (recent.length && now - recent[0] > 60_000) recent.shift();
      const last = recent[recent.length - 1] ?? 0;
      const waitSpacing = Math.max(0, last + MIN_SPACING_MS - now);
      const waitWindow = recent.length >= MAX_PER_MINUTE ? recent[0] + 60_000 - now + 50 : 0;
      const wait = Math.max(waitSpacing, waitWindow);
      if (wait <= 0) {
        recent.push(now);
        return;
      }
      await sleep(wait, signal);
    }
  });
  chain = next.catch(() => undefined);
  return next;
}

/** Called when start.gg says we are over the limit: pause everyone. */
function penalize(ms: number) {
  const until = Date.now() + ms;
  // Fill the window so the limiter waits until `until`.
  for (let i = 0; i < MAX_PER_MINUTE; i++) recent.push(until - 60_000 + 1);
  recent.sort((a, b) => a - b);
}

/* ───────────── client ───────────── */

export interface RequestOptions {
  signal?: AbortSignal;
}

export class StartggClient {
  constructor(private readonly token: string | null) {}

  get hasToken() {
    return !!this.token;
  }

  async request<T>(query: string, variables: Record<string, unknown> = {}, opts: RequestOptions = {}): Promise<T> {
    if (!this.token) throw new StartggError('Add your start.gg API token in Settings first.', 'notoken');
    let attempt = 0;
    for (;;) {
      attempt++;
      await acquireSlot(opts.signal);
      try {
        const res = await axios.post(
          API_URL,
          { query, variables },
          {
            headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
            timeout: 45_000,
            signal: opts.signal,
            validateStatus: () => true,
          }
        );
        if (res.status === 401 || res.status === 403) {
          throw new StartggError('start.gg rejected the API token. Check it in Settings.', 'auth');
        }
        if (res.status === 429) throw new StartggError('Rate limit exceeded', 'rate');
        if (res.status >= 500) throw new StartggError(`start.gg server error (${res.status})`, 'network');
        const body = res.data || {};
        if (body.errors?.length) {
          const msg: string = body.errors.map((e: any) => e.message).join('; ');
          if (/rate limit/i.test(msg)) throw new StartggError(msg, 'rate');
          if (/complexity|1000 objects/i.test(msg)) throw new StartggError(msg, 'complexity');
          if (!body.data) throw new StartggError(msg, 'graphql');
        }
        if (!body.data) throw new StartggError('start.gg returned no data', 'graphql');
        return body.data as T;
      } catch (err: any) {
        if (axios.isCancel?.(err) || err?.name === 'CanceledError' || opts.signal?.aborted) throw new StartggError('Cancelled', 'cancelled');
        const e: StartggError =
          err instanceof StartggError ? err : new StartggError(err?.message || 'Network error talking to start.gg', 'network');
        if (e.kind === 'rate' && attempt <= 6) {
          const backoff = Math.min(90_000, 8_000 * Math.pow(1.8, attempt - 1));
          penalize(backoff);
          continue;
        }
        if (e.kind === 'network' && attempt <= 3) {
          await sleep(2_000 * attempt, opts.signal);
          continue;
        }
        throw e;
      }
    }
  }

  /**
   * Fetches every page of a paginated connection. Shrinks the page size when
   * start.gg reports the query is too complex.
   */
  async paginate<N>(
    fetchPage: (page: number, perPage: number) => Promise<{ nodes: N[] | null; totalPages: number }>,
    opts: { perPage: number; minPerPage?: number; onPage?: (page: number, totalPages: number) => void; signal?: AbortSignal }
  ): Promise<N[]> {
    const out: N[] = [];
    let perPage = opts.perPage;
    let page = 1;
    let totalPages = 1;
    // When the page size changes, restart counting from the item offset.
    let offset = 0;
    while (page <= totalPages) {
      if (opts.signal?.aborted) throw new StartggError('Cancelled', 'cancelled');
      try {
        const res = await fetchPage(page, perPage);
        totalPages = res.totalPages || 1;
        const nodes = res.nodes || [];
        out.push(...nodes);
        offset += nodes.length;
        opts.onPage?.(page, totalPages);
        if (!nodes.length) break;
        page++;
      } catch (err) {
        if (err instanceof StartggError && err.kind === 'complexity' && perPage > (opts.minPerPage ?? 8)) {
          perPage = Math.max(opts.minPerPage ?? 8, Math.floor(perPage / 2));
          // Re-align to the same item offset with the smaller page size.
          page = Math.floor(offset / perPage) + 1;
          out.length = (page - 1) * perPage;
          offset = out.length;
          continue;
        }
        throw err;
      }
    }
    return out;
  }

  /* ───────────── typed helpers ───────────── */

  async tournament(slug: string, opts?: RequestOptions) {
    try {
      return (await this.request<{ tournament: any }>(Q.TOURNAMENT, { slug }, opts)).tournament;
    } catch (err) {
      // If start.gg ever rejects the optional hashtag field, import without it.
      if (err instanceof StartggError && err.kind === 'graphql' && /hashtag/i.test(err.message)) {
        const query = Q.TOURNAMENT.replace(/^\s*hashtag\s*$/m, '');
        return (await this.request<{ tournament: any }>(query, { slug }, opts)).tournament;
      }
      throw err;
    }
  }

  eventStandings(eventId: number, onPage?: (p: number, t: number) => void, signal?: AbortSignal) {
    return this.paginate<any>(
      async (page, perPage) => {
        const d = await this.request<any>(Q.EVENT_STANDINGS, { eventId: String(eventId), page, perPage }, { signal });
        const s = d.event?.standings;
        return { nodes: s?.nodes || [], totalPages: s?.pageInfo?.totalPages || 0 };
      },
      { perPage: 64, onPage, signal }
    );
  }

  eventSets(eventId: number, onPage?: (p: number, t: number) => void, signal?: AbortSignal) {
    return this.paginate<any>(
      async (page, perPage) => {
        const d = await this.request<any>(Q.EVENT_SETS, { eventId: String(eventId), page, perPage }, { signal });
        const s = d.event?.sets;
        return { nodes: s?.nodes || [], totalPages: s?.pageInfo?.totalPages || 0 };
      },
      { perPage: 40, onPage, signal }
    );
  }

  async eventPhases(eventId: number, signal?: AbortSignal) {
    const d = await this.request<any>(Q.EVENT_PHASES, { eventId: String(eventId) }, { signal });
    return (d.event?.phases || []) as Array<{ id: number; name: string; phaseOrder: number | null; state: string | null; phaseGroups: { nodes: Array<{ id: number; displayIdentifier: string; state: string | null }> | null } | null }>;
  }

  phaseGroupSeeds(groupId: number, signal?: AbortSignal) {
    return this.paginate<any>(
      async (page, perPage) => {
        const d = await this.request<any>(Q.PHASE_GROUP_SEEDS, { groupId: String(groupId), page, perPage }, { signal });
        const s = d.phaseGroup?.seeds;
        return { nodes: s?.nodes || [], totalPages: s?.pageInfo?.totalPages || 0 };
      },
      { perPage: 64, signal }
    );
  }

  phaseGroupSets(groupId: number, signal?: AbortSignal) {
    return this.paginate<any>(
      async (page, perPage) => {
        const d = await this.request<any>(Q.PHASE_GROUP_SETS, { groupId: String(groupId), page, perPage }, { signal });
        const s = d.phaseGroup?.sets;
        return { nodes: s?.nodes || [], totalPages: s?.pageInfo?.totalPages || 0 };
      },
      { perPage: 20, signal }
    );
  }

  videogame(id: number, opts?: RequestOptions) {
    return this.request<{ videogame: any }>(Q.VIDEOGAME, { id: String(id) }, opts).then((d) => d.videogame);
  }

  searchVideogames(name: string, opts?: RequestOptions) {
    return this.request<{ videogames: { nodes: Array<{ id: number; name: string }> } }>(Q.SEARCH_VIDEOGAMES, { name }, opts).then(
      (d) => d.videogames?.nodes || []
    );
  }

  async user(discriminator: string, opts?: RequestOptions) {
    const d = await this.request<{ user: any }>(Q.USER, { slug: discriminator }, opts);
    if (d.user) return d.user;
    const d2 = await this.request<{ user: any }>(Q.USER, { slug: `user/${discriminator}` }, opts);
    return d2.user;
  }

  currentUser(opts?: RequestOptions) {
    return this.request<{ currentUser: { id: number; slug: string; player: { gamerTag: string } | null } | null }>(Q.CURRENT_USER, {}, opts).then(
      (d) => d.currentUser
    );
  }

  discover(filter: { afterDate: number; beforeDate: number; videogameIds: number[] }, onPage?: (p: number) => void, signal?: AbortSignal) {
    // start.gg's tournament search reports no reliable page count, so walk
    // until an empty page (capped).
    return (async () => {
      const out: any[] = [];
      for (let page = 1; page <= 40; page++) {
        const d = await this.request<any>(
          Q.DISCOVER_TOURNAMENTS,
          { page, perPage: 40, videogameIds: filter.videogameIds, afterDate: filter.afterDate, beforeDate: filter.beforeDate },
          { signal }
        );
        const nodes = d.tournaments?.nodes || [];
        onPage?.(page);
        out.push(...nodes);
        if (nodes.length < 40) break;
      }
      return out;
    })();
  }

  /** Who runs a tournament: start.gg's owner account. */
  async tournamentOwner(slug: string, opts?: RequestOptions) {
    return (await this.request<{ tournament: any }>(Q.TOURNAMENT_OWNER, { slug }, opts)).tournament;
  }

  /** Every tournament an organizer has run (or has coming up) with events in these games, newest first. */
  ownerTournaments(ownerId: number, videogameIds: number[], signal?: AbortSignal) {
    return (async () => {
      const out: any[] = [];
      for (let page = 1; page <= 40; page++) {
        const d = await this.request<any>(Q.OWNER_TOURNAMENTS, { ownerId: String(ownerId), page, perPage: 40, videogameIds }, { signal });
        const nodes = d.tournaments?.nodes || [];
        out.push(...nodes);
        if (nodes.length < 40) break;
      }
      return out;
    })();
  }

  eventRegistrations(eventId: number, signal?: AbortSignal) {
    return (async () => {
      let meta: any = null;
      let query = Q.EVENT_REGISTRATIONS;
      const run = () =>
        this.paginate<any>(
          async (page, perPage) => {
            const d = await this.request<any>(query, { eventId: String(eventId), page, perPage }, { signal });
            if (!d.event) throw new StartggError('Event not found on start.gg', 'notfound');
            meta = d.event;
            return { nodes: d.event.entrants?.nodes || [], totalPages: d.event.entrants?.pageInfo?.totalPages || 0 };
          },
          { perPage: 100, signal }
        );
      let nodes: any[];
      try {
        nodes = await run();
      } catch (err) {
        // Older API versions may reject these tournament fields; retry with fewer.
        if (!(err instanceof StartggError && err.kind === 'graphql' && /registrationClosesAt|isRegistrationOpen|isOnline/i.test(err.message))) throw err;
        query = query.replace(/tournament \{[^}]*\}/, 'tournament { registrationClosesAt }');
        try {
          nodes = await run();
        } catch (err2) {
          if (!(err2 instanceof StartggError && err2.kind === 'graphql')) throw err2;
          query = query.replace(/tournament \{[^}]*\}/, '');
          nodes = await run();
        }
      }
      return { event: meta, entrants: nodes };
    })();
  }

  eventEntrants(eventSlug: string, signal?: AbortSignal) {
    return (async () => {
      let meta: any = null;
      const nodes = await this.paginate<any>(
        async (page, perPage) => {
          const d = await this.request<any>(Q.EVENT_ENTRANTS, { slug: eventSlug, page, perPage }, { signal });
          if (!d.event) throw new StartggError('Event not found on start.gg', 'notfound');
          meta = d.event;
          return { nodes: d.event.entrants?.nodes || [], totalPages: d.event.entrants?.pageInfo?.totalPages || 0 };
        },
        { perPage: 100, signal }
      );
      return { event: meta, entrants: nodes };
    })();
  }
}

/** Turns a start.gg URL or slug into "tournament/<slug>". */
export function tournamentSlugFrom(input: string): string | null {
  const s = input.trim();
  const m = /tournament\/([^/?#\s]+)/i.exec(s);
  if (m) return m[1].toLowerCase();
  if (/^[a-z0-9-]+$/i.test(s)) return s.toLowerCase();
  return null;
}

/** Turns an event URL into "tournament/<t>/event/<e>". */
export function eventSlugFrom(input: string): string | null {
  const m = /tournament\/([^/?#\s]+)\/events?\/([^/?#\s]+)/i.exec(input.trim());
  return m ? `tournament/${m[1].toLowerCase()}/event/${m[2].toLowerCase()}` : null;
}
