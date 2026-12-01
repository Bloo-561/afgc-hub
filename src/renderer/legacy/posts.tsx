// src/renderer/legacy/posts.tsx
//
// The social posts the Top 8 screens copy to the clipboard, the hashtags that
// go in them, and the country flags (emoji in posts, PNG files in exports).
import { useEffect, useState } from 'react';
import { Chip, Group, Switch, Text, TextInput, Tooltip } from '@mantine/core';
import { colors, spacing, borderRadius, fontSize } from './styles';

export interface FlagInfo {
  country: string;
  code: string | null;
  file: string;
  path: string | null;
  emoji: string;
  image: string | null;
}

const api = () => (window as any).electronAPI;

/** Flags for each country, in the same order. Never throws (posts just go without flags). */
export async function fetchFlags(countries: string[]): Promise<FlagInfo[]> {
  try {
    return await api().top8.flags(countries);
  } catch {
    return countries.map((country) => ({ country, code: null, file: '', path: null, emoji: '', image: null }));
  }
}

/** Adds flag fields to loaded players: `flag` (file path for graphics), `flagEmoji`, `flagImage`. */
export async function withFlags<T extends { country?: string }>(players: T[]): Promise<Array<T & { flag: string; flagEmoji: string; flagImage: string | null }>> {
  const flags = await fetchFlags(players.map((p) => p.country || ''));
  return players.map((p, i) => ({ ...p, flag: flags[i]?.path || flags[i]?.file || '', flagEmoji: flags[i]?.emoji || '', flagImage: flags[i]?.image || null }));
}

/* ───────────── text ───────────── */

interface PostPlayer {
  name: string;
  flagEmoji?: string;
}

const withFlag = (p: PostPlayer) => `${p.flagEmoji ? `${p.flagEmoji} ` : ''}${p.name}`;
const tagLine = (tags: string[]) => {
  const t = tags.map((x) => x.trim()).filter(Boolean);
  return t.length ? ` ${t.join(' ')}` : '';
};

/** Players in bracket order: winners semis 1 and 2, then the two losers matches. */
export function top8Announcement(opts: { game: string; tournament: string; hashtags: string[]; players: PostPlayer[] }): string {
  const p = opts.players;
  const match = (a: number, b: number) => `${withFlag(p[a])} vs. ${withFlag(p[b])}`;
  return [
    `Top 8 for ${opts.game} at ${opts.tournament} has been confirmed!${tagLine(opts.hashtags)}`,
    '',
    'In Winners:',
    '',
    match(0, 1),
    '',
    match(2, 3),
    '',
    'In Losers:',
    '',
    match(4, 5),
    '',
    match(6, 7),
  ].join('\n');
}

const MEDALS: Record<string, string> = { '1st': '🏆', '2nd': '🥈', '3rd': '🥉', '4th': '4️⃣', '5th': '5️⃣', '7th': '7️⃣' };

export function resultsPost(opts: {
  game: string;
  tournament: string;
  hashtags: string[];
  winner: { name: string; social?: string };
  players: Array<PostPlayer & { placement: string; points?: number }>;
  /** Text after players who qualify, e.g. "Qualifies for AWT Finals"; keyed by placement. */
  notes: Record<string, string>;
  showPoints: boolean;
}): string {
  const lines = [
    `Congratulations to ${opts.winner.social || opts.winner.name} for winning ${opts.game} at ${opts.tournament}!${tagLine(opts.hashtags)}`,
    '',
    'Final Results:',
  ];
  for (const placement of ['1st', '2nd', '3rd', '4th', '5th', '7th']) {
    const group = opts.players.filter((p) => p.placement === placement);
    if (!group.length) continue;
    const extras: string[] = [];
    if (opts.notes[placement]) extras.push(opts.notes[placement]);
    if (opts.showPoints && (group[0].points || 0) > 0) extras.push(`${group[0].points} pts`);
    lines.push(`${MEDALS[placement] || placement} - ${group.map(withFlag).join(' / ')}${extras.length ? ` (${extras.join(' + ')})` : ''}`);
  }
  return lines.join('\n');
}

/* ───────────── hashtags and pro tour ───────────── */

interface Circuit {
  id: number;
  name: string;
  hashtag: string;
  qualifyNote: string;
  qualifyingPlacements: string[];
}

/**
 * Loads the tournament hashtag and the pro tour this event counts for, and
 * saves edits back so they are filled in next time.
 */
export function usePostSettings(eventId: number | null, preferredCircuitId?: number | null, withQualifiers = false) {
  const [tournamentId, setTournamentId] = useState<number | null>(null);
  const [tournamentHashtag, setTournamentHashtag] = useState('');
  const [circuits, setCircuits] = useState<Circuit[]>([]);
  const [circuitId, setCircuitId] = useState<number | null>(null);
  const [circuitHashtag, setCircuitHashtag] = useState('');
  const [qualifyNote, setQualifyNote] = useState('');
  const [qualifying, setQualifying] = useState<string[]>([]);

  useEffect(() => {
    let alive = true;
    if (!eventId) return;
    api()
      .top8.getPostContext(eventId)
      .then((ctx: any) => {
        if (!alive || !ctx) return;
        setTournamentId(ctx.tournamentId);
        setTournamentHashtag(ctx.tournamentHashtag || '');
        setCircuits(ctx.circuits || []);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [eventId]);

  useEffect(() => {
    const c = circuits.find((x) => x.id === preferredCircuitId) || circuits[0] || null;
    setCircuitId(c?.id ?? null);
    setCircuitHashtag(c?.hashtag || '');
    setQualifyNote(c?.qualifyNote || '');
    setQualifying(c?.qualifyingPlacements || []);
  }, [circuits, preferredCircuitId]);

  const circuit = circuits.find((c) => c.id === circuitId) || null;
  const save = (patch: Record<string, unknown>) => {
    void api().top8.saveHashtags({ tournamentId, circuitId, ...patch }).catch(() => undefined);
  };
  const tidy = (v: string) => {
    const s = v.trim().replace(/^#+/, '').replace(/\s+/g, '');
    return s ? `#${s}` : '';
  };

  return {
    circuit,
    hashtags: [tidy(tournamentHashtag), circuit ? tidy(circuitHashtag) : ''],
    /** Notes keyed by placement for players who qualify for the pro tour finals. */
    notes: Object.fromEntries((circuit ? qualifying : []).map((p) => [p, qualifyNote])) as Record<string, string>,
    fields: (
      <div style={{ display: 'flex', gap: spacing.md, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: spacing.md }}>
        <TextInput
          label="Tournament hashtag"
          placeholder="#EVOFrance26"
          value={tournamentHashtag}
          onChange={(e) => setTournamentHashtag(e.currentTarget.value)}
          onBlur={() => {
            const v = tidy(tournamentHashtag);
            setTournamentHashtag(v);
            save({ tournamentHashtag: v });
          }}
          w={200}
          disabled={!tournamentId}
        />
        <Tooltip label={circuit ? `From ${circuit.name}` : 'This event is not in a circuit'} withArrow>
          <TextInput
            label="Pro tour hashtag"
            placeholder={circuit ? '#AWT26_27' : 'Not in a circuit'}
            value={circuitHashtag}
            onChange={(e) => setCircuitHashtag(e.currentTarget.value)}
            onBlur={() => {
              const v = tidy(circuitHashtag);
              setCircuitHashtag(v);
              save({ circuitHashtag: v });
            }}
            w={200}
            disabled={!circuit}
          />
        </Tooltip>
        {circuit && withQualifiers && (
          <>
            <TextInput
              label="Qualifier note"
              value={qualifyNote}
              onChange={(e) => setQualifyNote(e.currentTarget.value)}
              onBlur={() => save({ qualifyNote })}
              w={240}
            />
            <div>
              <Text size="sm" fw={500} mb={6}>
                Places that qualify
              </Text>
              <Chip.Group multiple value={qualifying} onChange={setQualifying}>
                <Group gap={6}>
                  {['1st', '2nd', '3rd', '4th', '5th', '7th'].map((p) => (
                    <Chip key={p} value={p} size="xs">
                      {p}
                    </Chip>
                  ))}
                </Group>
              </Chip.Group>
            </div>
          </>
        )}
      </div>
    ),
  };
}

/* ───────────── preview ───────────── */

export function PointsSwitch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return <Switch label="Show points in the post" checked={checked} onChange={(e) => onChange(e.currentTarget.checked)} />;
}

/** The post as it will be copied, plus each player's flag so you can check it is right. */
export function PostPreview({ text, players }: { text: string; players: Array<{ name: string; country?: string; flagImage?: string | null }> }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)', gap: spacing.md, marginTop: spacing.md }}>
      <div>
        <Text size="xs" c="dimmed" mb={4}>
          Post preview (flag emoji show as letters on Windows but appear as flags once posted)
        </Text>
        <pre
          style={{
            margin: 0,
            padding: spacing.md,
            background: colors.background,
            border: `1px solid ${colors.borderLight}`,
            borderRadius: borderRadius.md,
            color: colors.text,
            fontSize: fontSize.sm,
            fontFamily: 'inherit',
            whiteSpace: 'pre-wrap',
          }}
        >
          {text}
        </pre>
      </div>
      <div>
        <Text size="xs" c="dimmed" mb={4}>
          Flags
        </Text>
        <div style={{ display: 'grid', gap: 6 }}>
          {players.map((p, i) => (
            <Group key={i} gap={8} wrap="nowrap">
              {p.flagImage ? (
                <img src={p.flagImage} alt="" width={22} height={22} style={{ objectFit: 'contain', flexShrink: 0 }} />
              ) : (
                <span style={{ width: 22, flexShrink: 0 }} />
              )}
              <Text size="sm" fw={600} truncate>
                {p.name}
              </Text>
              <Text size="xs" c="dimmed" truncate>
                {p.country || 'No country'}
              </Text>
            </Group>
          ))}
        </div>
      </div>
    </div>
  );
}
