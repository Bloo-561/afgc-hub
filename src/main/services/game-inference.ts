// src/main/services/game-inference.ts
//
// Works out which game an event is for from its name. Used when start.gg
// gives no videogame, or a placeholder one (e.g. a "game" literally named
// "x" that organisers pick for custom brackets).

export interface GameRule {
  /** Matched against the event name (and tournament name as a fallback). */
  event: RegExp;
  /** Matched against `games.name` to find the tracked game. */
  game: RegExp;
}

// Order matters: more specific patterns first.
export const GAME_RULES: GameRule[] = [
  { event: /guilty\s*gear\W*strive|\bggst\b|\bstrive\b/i, game: /guilty gear\W*strive/i },
  { event: /xrd|\brev\s?2\b/i, game: /guilty gear xrd/i },
  { event: /\+\s?r\b|\bplus\s?r\b|acpr|accent core \+r/i, game: /accent core \+r|accent core plus r/i },
  { event: /\bgbvsr\b|versus\W*rising|gbvs\W*rising/i, game: /granblue fantasy versus\W*rising/i },
  { event: /\bgbvs\b|granblue fantasy\W*versus/i, game: /^granblue fantasy\W*versus$/i },
  { event: /\buni\s?2\b|in-birth\s*ii|sys\W*celes/i, game: /under night in-birth ii/i },
  { event: /\buniclr\b|\bcl-?r\b/i, game: /late\[cl-r\]/i },
  { event: /\bunist\b|late\[st\]/i, game: /late\[st\]/i },
  { event: /\bmbtl\b|type\s*lumina/i, game: /melty blood\W*type lumina/i },
  { event: /\bmbaacc\b|actress\s*again/i, game: /melty blood actress again/i },
  { event: /\bbbcf\b|central\s*fiction|centralfiction/i, game: /blazblue\W*central fiction/i },
  { event: /\bbbtag\b|cross\s*tag/i, game: /blazblue\W*cross tag/i },
  { event: /\bdbfz\b|fighter\s?z\b/i, game: /dragon ball fighterz/i },
  { event: /\bdfci\b|fighting\s*climax/i, game: /fighting climax ignition/i },
  { event: /\bp4au\b|ultimax/i, game: /persona 4 arena ultimax/i },
  { event: /\bp4a\b/i, game: /^persona 4 arena$/i },
  { event: /skullgirls|\bsg2e\b/i, game: /skullgirls/i },
  { event: /hisoutensoku|\bsoku\b/i, game: /hisoutensoku/i },
  { event: /\bdnf\b/i, game: /dnf duel/i },
  { event: /\bhxh\b|nen\s*x\s*impact|hunter\s*x\s*hunter/i, game: /hunter x hunter/i },
  { event: /idol\s*showdown/i, game: /idol showdown/i },
  { event: /\btokon\b/i, game: /tokon/i },
  { event: /avatar\s*legends/i, game: /avatar legends/i },
  { event: /rebirth\s*of\s*souls|\bbleach\b/i, game: /bleach/i },
  { event: /\befz\b|eternal\s*fighter\s*zero/i, game: /eternal fighter zero/i },
  { event: /akatsuki/i, game: /akatsuki/i },
  { event: /\bah3\b|arcana\s*heart/i, game: /arcana heart/i },
  { event: /\basbr\b|all-?star\s*battle/i, game: /all-star battle/i },
  { event: /\bhftf\b|heritage\s*for\s*the\s*future/i, game: /heritage for the future/i },
  { event: /umamusume/i, game: /umamusume/i },
  { event: /yatagarasu/i, game: /yatagarasu/i },
  { event: /chaos\s*code/i, game: /chaos code/i },
  { event: /blade\s*strangers/i, game: /blade strangers/i },
  { event: /arcana\s*blood|million\s*arthur/i, game: /million arthur/i },
  { event: /blasterz|nitroplus/i, game: /nitroplus/i },
  { event: /kill\s*la\s*kill/i, game: /kill la kill/i },
  { event: /koihime/i, game: /koihime/i },
  { event: /umineko/i, game: /umineko/i },
  { event: /phantom\s*breaker/i, game: /phantom breaker/i },
  { event: /aquapazza/i, game: /aquapazza/i },
  { event: /catherine/i, game: /catherine/i },
  { event: /\bmbon\b|maxi\s*boost/i, game: /maxi\s*boost/i },
  { event: /kamen\s*rider/i, game: /kamen rider/i },
  { event: /\bklk|kill\s*la\s*kill/i, game: /kill la kill/i },
  { event: /\bsms\b|sailor\s*moon/i, game: /sailor moon/i },
  { event: /\bfuc\b|unlimited\s*codes/i, game: /unlimited codes/i },
  { event: /hyouibana|touhou\s*15\.5/i, game: /hyouibana/i },
];

/** Names start.gg organisers use as a stand-in game. */
export function isPlaceholderGameName(name: string | null | undefined): boolean {
  const n = (name || '').trim().toLowerCase();
  if (n.length <= 2) return true;
  return ['custom game', 'other', 'tbd', 'placeholder', 'unknown', 'n/a', 'none', 'misc'].includes(n);
}

export interface KnownGame {
  startgg_id: number;
  name: string;
  status: string;
  event_count?: number;
}

/**
 * Returns the tracked game an event most likely belongs to, or null when the
 * name is ambiguous (two different games match) or nothing matches.
 */
export function inferGame(eventName: string, tournamentName: string, games: KnownGame[]): KnownGame | null {
  const tracked = games.filter((g) => g.status === 'active');
  const tryText = (text: string): KnownGame | null => {
    if (!text) return null;
    const hits = new Map<number, KnownGame>();
    for (const rule of GAME_RULES) {
      if (!rule.event.test(text)) continue;
      const candidates = tracked
        .filter((g) => rule.game.test(g.name))
        .sort((a, b) => (b.event_count || 0) - (a.event_count || 0));
      if (candidates[0]) {
        hits.set(candidates[0].startgg_id, candidates[0]);
        break; // first (most specific) rule wins
      }
    }
    return hits.size === 1 ? [...hits.values()][0] : null;
  };
  return tryText(eventName) || tryText(tournamentName);
}
