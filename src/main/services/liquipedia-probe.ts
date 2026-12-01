// src/main/services/liquipedia-probe.ts
//
// "Check Liquipedia" (Settings): a handful of small sample calls to the
// Liquipedia API (fighters wiki only) with your key, saved to
// liquipedia-probe.json in the app's data folder. It shows which fields each
// part of the API really returns for fighting games, so the tier sync, player
// details and the rest are built on the exact data. Your key is never written
// to the file.
import { app } from 'electron';
import axios from 'axios';
import fs from 'fs';
import path from 'path';

const BASE = 'https://api.liquipedia.net/api/v3';
/** Space between calls (Liquipedia asks API users to go easy). */
const GAP_MS = 2500;

interface Step {
  name: string;
  endpoint: string;
  params: Record<string, string | number>;
  /** Fills params from earlier answers (e.g. a tournament page name). */
  from?: (got: Record<string, any>) => Record<string, string | number> | null;
}

const since = (days: number) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);

const STEPS: Step[] = [
  // Which game codes the fighters wiki uses, and how many tournaments each has (last ~3 years).
  { name: 'games', endpoint: 'tournament', params: { query: 'game', groupby: 'game ASC', conditions: `[[startdate::>${since(1100)}]]`, limit: 500 } },
  // Every field of a few recent top-tier tournaments (do they carry start.gg links?).
  { name: 'tournament_tier1', endpoint: 'tournament', params: { conditions: `[[liquipediatier::1]] AND [[startdate::>${since(400)}]]`, order: 'startdate DESC', limit: 3 } },
  { name: 'tournament_tier3', endpoint: 'tournament', params: { conditions: `[[liquipediatier::3]] AND [[startdate::>${since(200)}]]`, order: 'startdate DESC', limit: 3 } },
  // How weeklies / monthlies are marked.
  { name: 'tournament_tiertypes', endpoint: 'tournament', params: { query: 'liquipediatiertype', groupby: 'liquipediatiertype ASC', limit: 100 } },
  { name: 'tournament_weekly', endpoint: 'tournament', params: { conditions: `[[liquipediatiertype::Weekly]]`, order: 'startdate DESC', limit: 3 } },
  // Upcoming tournaments.
  { name: 'tournament_upcoming', endpoint: 'tournament', params: { conditions: `[[startdate::>${since(0)}]] AND [[liquipediatier::!-1]]`, order: 'startdate ASC', limit: 5 } },
  // Results and matches of the first top-tier tournament found above.
  {
    name: 'placement',
    endpoint: 'placement',
    params: { limit: 8 },
    from: (got) => {
      const t = got.tournament_tier1?.result?.[0];
      return t ? { conditions: `[[parent::${t.pagename}]]`, limit: 8 } : null;
    },
  },
  {
    name: 'match',
    endpoint: 'match',
    params: { limit: 3 },
    from: (got) => {
      const t = got.tournament_tier1?.result?.[0];
      return t ? { conditions: `[[parent::${t.pagename}]]`, limit: 3 } : null;
    },
  },
  { name: 'player', endpoint: 'player', params: { order: 'earnings DESC', limit: 3 } },
  { name: 'series', endpoint: 'series', params: { limit: 3 } },
  { name: 'team', endpoint: 'team', params: { limit: 2 } },
  { name: 'squadplayer', endpoint: 'squadplayer', params: { limit: 2 } },
  { name: 'transfer', endpoint: 'transfer', params: { order: 'date DESC', limit: 3 } },
  { name: 'broadcasters', endpoint: 'broadcasters', params: { limit: 3 } },
  { name: 'company', endpoint: 'company', params: { limit: 2 } },
  { name: 'externalmedialink', endpoint: 'externalmedialink', params: { limit: 3 } },
  { name: 'datapoint', endpoint: 'datapoint', params: { limit: 3 } },
  { name: 'standingstable', endpoint: 'standingstable', params: { limit: 2 } },
  { name: 'standingsentry', endpoint: 'standingsentry', params: { limit: 2 } },
  { name: 'teamtemplate', endpoint: 'teamtemplate', params: { limit: 2 } },
  { name: 'teamtemplatelist', endpoint: 'teamtemplatelist', params: { limit: 2 } },
];

export interface ProbeSummary {
  file: string;
  ok: number;
  failed: number;
  notes: string[];
}

/** Runs the sample calls (about a minute) and writes liquipedia-probe.json. */
export async function probeLiquipedia(apiKey: string): Promise<ProbeSummary> {
  if (!apiKey) throw new Error('Add your Liquipedia API key first (Settings → Liquipedia API key).');
  const got: Record<string, any> = {};
  const notes: string[] = [];
  let ok = 0;
  let failed = 0;
  for (const step of STEPS) {
    const extra = step.from ? step.from(got) : {};
    if (step.from && !extra) {
      got[step.name] = { skipped: 'needed an earlier answer that came back empty' };
      continue;
    }
    const params = { wiki: 'fighters', ...step.params, ...(extra || {}) };
    try {
      const res = await axios.get(`${BASE}/${step.endpoint}`, {
        params,
        headers: { Authorization: `Apikey ${apiKey}`, 'Accept-Encoding': 'gzip', 'User-Agent': 'AFGC-Hub (desktop app)' },
        timeout: 30000,
        validateStatus: () => true,
      });
      const body = res.data;
      const result = Array.isArray(body?.result) ? body.result : null;
      got[step.name] = {
        endpoint: step.endpoint,
        params,
        status: res.status,
        count: result ? result.length : null,
        fields: result && result[0] ? Object.keys(result[0]) : [],
        error: body?.error || (res.status >= 400 ? String(body?.message || res.statusText || 'error') : undefined),
        warning: body?.warning,
        result,
      };
      if (res.status < 400 && !body?.error) ok++;
      else {
        failed++;
        notes.push(`${step.name}: ${got[step.name].error}`);
      }
      if (res.status === 429) {
        notes.push('Liquipedia asked us to slow down; stopped early.');
        break;
      }
    } catch (e) {
      failed++;
      got[step.name] = { endpoint: step.endpoint, params, error: (e as Error).message };
      notes.push(`${step.name}: ${(e as Error).message}`);
    }
    await new Promise((r) => setTimeout(r, GAP_MS));
  }
  const file = path.join(app.getPath('userData'), 'liquipedia-probe.json');
  fs.writeFileSync(file, JSON.stringify({ when: new Date().toISOString(), wiki: 'fighters', steps: got }, null, 2), 'utf8');
  return { file, ok, failed, notes };
}
