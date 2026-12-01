// src/renderer/studio/pack.ts
//
// Draws and saves a Top 8 graphic without its screen open (Graphics → Whole event): the same
// players, characters, look and hashtags the Top 8 tab would use for that event.
import type { StudioArt, StudioAssetRequest, StudioContext, StudioLook, StudioPrefs, StudioThemeId, StudioTop8, StudioTop8Player } from '../../shared/studio';
import { defaultPhase, type PhaseOption } from '../legacy/PhasePicker';
import { fetchFlags, resultsPost, top8Announcement } from '../legacy/posts';
import { fontsFor, studioCall, themeArtFor } from './GraphicStudio';
import { cropSizes, setArtTweaks, THEMES, themed, type Backdrop } from './kit';
import { buildMatchups } from './matchups';
import { buildChampion, buildResults } from './results';
import { backgroundPalette, themeFromPalette } from './palette';
import { grayGraphic } from './grayart';
import { svgToPng } from './png';

export type PackKind = 'matchups' | 'results' | 'champion';
export interface PackTournament {
  tournament_id: number;
  name: string;
  start_at?: number;
  timezone?: string | null;
}
export interface PackEvent {
  event_id: number;
  name: string;
  game_id: number | null;
  game_name?: string | null;
}

const inv = <T,>(channel: string, ...args: unknown[]) => window.afgc.invoke<T>(channel, ...args);

/** The bracket picked for this event in the Top 8 tab, else the last one (the finals). */
async function phaseOf(eventId: number): Promise<[string, string]> {
  let mine: string | null = null;
  try {
    mine = localStorage.getItem(`afgc.top8.phase.${eventId}`);
  } catch {
    /* not remembered */
  }
  const list = (await inv<PhaseOption[]>('top8:getPhases', eventId).catch(() => [])) || [];
  const ok = mine != null && (mine === '' || list.some((p) => `${p.phase_name}|${p.phase_group}` === mine));
  const [a, b] = ((ok ? mine : defaultPhase(list)) || '|').split('|');
  return [a || '', b || ''];
}

export interface PackData {
  top8: StudioTop8;
  players: StudioTop8Player[];
  /** What would stop this from being a finished graphic. */
  problems: string[];
  ready: boolean;
}

/** The eight players as the Top 8 tab would show them (your saved edits first). */
export async function packData(eventId: number, kind: PackKind): Promise<PackData> {
  const dm = kind === 'matchups' ? 'matchups' : 'results';
  const [phaseName, phaseGroup] = await phaseOf(eventId);
  const top8 = await studioCall<StudioTop8>('top8', eventId, dm, phaseName, phaseGroup, false);
  const table = top8.pointsTable;
  const players = top8.players.map((p) => (table && p.placement ? { ...p, points: table[p.placement.toLowerCase()] ?? p.points ?? 0 } : p));
  const problems: string[] = [];
  if (players.length !== 8) problems.push(top8.message || 'No Top 8 yet');
  else {
    const empty = players.filter((p) => !p.name).length;
    if (empty) problems.push(`${empty} empty spot${empty === 1 ? '' : 's'}`);
    const noChar = players.filter((p) => p.name && !p.characters.length).length;
    if (noChar) problems.push(`${noChar} without a character`);
  }
  return { top8, players, problems, ready: players.length === 8 && !players.some((p) => !p.name) };
}

async function postContext(eventId: number, withQualifiers: boolean): Promise<{ hashtags: string[]; notes: Record<string, string> }> {
  const tidy = (v: string) => {
    const s = (v || '').trim().replace(/^#+/, '').replace(/\s+/g, '');
    return s ? `#${s}` : '';
  };
  const ctx: any = await inv<any>('top8:getPostContext', eventId).catch(() => null);
  const c = ctx?.circuits?.[0] || null;
  return {
    hashtags: [tidy(ctx?.tournamentHashtag || ''), c ? tidy(c.hashtag || '') : ''].filter(Boolean),
    notes: withQualifiers && c ? Object.fromEntries(((c.qualifyingPlacements || []) as string[]).map((p) => [p, c.qualifyNote || ''])) : {},
  };
}

/** The look saved for the event; one you never styled takes your default look for this graphic. */
async function prefsFor(kind: PackKind, prefs: StudioPrefs): Promise<StudioPrefs> {
  if (!prefs.fresh) return prefs;
  const looks = await studioCall<StudioLook[]>('looks', kind).catch(() => [] as StudioLook[]);
  const def = looks.find((l) => l.default);
  return def ? { ...prefs, theme: '', accent: '', background: '', backgroundOpacity: 0.35, matchBackground: false, bwArt: false, title: '', layout: '', art: {}, championStyle: '', resultsStyle: '', ...def.prefs } : prefs;
}

/** Draws one graphic and saves its PNG in the event's folder. Returns the file. */
export async function packSave(t: PackTournament, ev: PackEvent, kind: PackKind, data?: PackData): Promise<{ folder: string; file: string }> {
  const d = data || (await packData(ev.event_id, kind));
  if (d.players.length !== 8) throw new Error(d.top8.message || 'There is no Top 8 for this event yet.');
  const players = d.players;
  const gameName = d.top8.gameName || ev.game_name || '';
  const ctx = await studioCall<StudioContext>('context', ev.event_id, t.name, gameName);
  const dm = kind === 'matchups' ? 'matchups' : 'results';

  const reqs: StudioAssetRequest[] = [];
  players.forEach((p, i) => {
    const crops = cropSizes(dm, p.characters.length);
    p.characters.forEach((c, k) => reqs.push({ key: `c${i}.${k}`, kind: 'character', game: gameName, character: c, crops }));
    if (p.country) reqs.push({ key: `f${i}`, kind: 'flag', country: p.country });
  });
  const assets = reqs.length ? await studioCall<Record<string, StudioArt>>('assets', reqs) : {};
  const art: Record<number, StudioArt[]> = {};
  const flags: Record<number, string> = {};
  players.forEach((p, i) => {
    art[i] = p.characters.map((_, k) => assets[`c${i}.${k}`]).filter((x): x is StudioArt => !!x?.url);
    if (assets[`f${i}`]?.url) flags[i] = assets[`f${i}`].url;
  });

  const prefs = await prefsFor(kind, ctx.prefs);
  const themeId = (prefs.theme && THEMES[prefs.theme as StudioThemeId] ? prefs.theme : ctx.suggestedTheme || 'afgc') as StudioThemeId;
  const [fonts, themeArt, post] = await Promise.all([fontsFor(themeId), themeArtFor(themeId), postContext(ev.event_id, dm === 'results')]);
  let bg = '';
  if (prefs.background) bg = (await studioCall<Record<string, StudioArt>>('assets', [{ key: 'bg', kind: 'file', path: prefs.background }]).catch(() => ({}) as Record<string, StudioArt>)).bg?.url || '';
  let theme = themed(themeId, prefs.accent);
  if (prefs.matchBackground && bg) {
    const pal = await backgroundPalette(bg).catch(() => null);
    if (pal) theme = themeFromPalette(theme, pal, prefs.accent);
  }
  const backdrop: Backdrop = { texture: ctx.texture, art: themeArt, image: bg, imageOpacity: prefs.backgroundOpacity };
  const common = {
    theme,
    tournament: ctx.tournament,
    game: ctx.game || gameName,
    gameShort: ctx.gameShort,
    date: prefs.hideDate ? '' : ctx.date,
    entrants: prefs.hideEntrants ? 0 : ctx.entrants,
    title: prefs.title,
    hashtags: post.hashtags,
    logos: { tournament: ctx.tournamentLogo, game: ctx.gameLogo, tour: ctx.tourLogo, afgc: ctx.afgcLogo, light: ctx.logoLight },
    backdrop,
    fontsCss: fonts.css,
  };
  let svg: string;
  setArtTweaks(prefs.art);
  try {
    svg =
      kind === 'matchups'
        ? buildMatchups({ ...common, players, art, flags })
        : kind === 'champion'
          ? buildChampion({ ...common, players, art, flags, notes: post.notes, showPoints: true, championStyle: prefs.championStyle || '' })
          : buildResults({ ...common, players, art, flags, notes: post.notes, showPoints: true, resultsStyle: prefs.resultsStyle || '' });
  } finally {
    setArtTweaks(null);
  }
  if (prefs.bwArt) svg = await grayGraphic(svg);
  const name = `${ctx.tournament} ${ctx.gameShort || gameName}`.trim();
  const res = await studioCall<{ folder: string; files: string[] }>('export', kind, name, [{ name, png: await svgToPng(svg), svg: '' }], {
    event: t.name || ctx.tournament,
    startAt: t.start_at ?? null,
    timezone: t.timezone ?? null,
    game: ctx.gameShort || gameName,
  });
  return { folder: res.folder, file: res.files[0] || '' };
}

/** The post that goes with the graphic (Top 8 announcement, or the results). */
export async function packPost(t: PackTournament, ev: PackEvent, kind: PackKind): Promise<string> {
  const d = await packData(ev.event_id, kind);
  const gameName = d.top8.gameName || ev.game_name || '';
  const post = await postContext(ev.event_id, kind !== 'matchups');
  const fl = await fetchFlags(d.players.map((p) => p.country || ''));
  const ps = d.players.map((p, i) => ({ ...p, flagEmoji: fl[i]?.emoji || '' }));
  if (kind === 'matchups') return top8Announcement({ game: gameName, tournament: t.name, hashtags: post.hashtags, players: ps });
  const first = ps.find((p) => p.placement === '1st') || ps[0];
  return resultsPost({
    game: gameName,
    tournament: t.name,
    hashtags: post.hashtags,
    winner: { name: first?.name || '', social: first?.social },
    players: ps.map((p) => ({ ...p, placement: p.placement || '' })),
    notes: post.notes,
    showPoints: d.players.some((p) => (p.points || 0) > 0),
  });
}
