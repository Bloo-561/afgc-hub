// src/renderer/legacy/PasteStandings.tsx
//
// Standings from a bracket that isn't on start.gg: paste the list (Tonamel, anything) or give a
// Challonge link, and each name is matched to one of your start.gg players. You confirm the unsure
// ones; confirmed links are remembered for the next event from that organizer.
import { useEffect, useState } from 'react';
import { Badge, Button, Group, PasswordInput, SegmentedControl, Select, Stack, Text, Textarea, TextInput } from '@mantine/core';

type Site = 'tonamel' | 'challonge' | 'other';
interface Candidate {
  discriminator: string;
  tag: string;
  prefix: string;
  country: string;
  results: number;
  why: 'remembered' | 'exact' | 'close';
}
interface Row {
  placement: number;
  raw: string;
  sponsor: string;
  name: string;
  candidates: Candidate[];
  pick: string | null;
  sure: boolean;
}
export interface PastedPlayer {
  discriminator: string;
  gamertag: string;
  placement: number;
}
const inv = <T,>(ch: string, ...a: unknown[]) => (window as any).afgc.invoke(ch, ...a) as Promise<T>;
const NEW = '__new__';
const SKIP = '__skip__';
const WHY = { remembered: 'linked before', exact: 'same tag', close: 'similar tag' };

export default function PasteStandings({
  gameId,
  max,
  onUse,
  onDetails,
}: {
  gameId: number | null;
  /** How many placements the tier pays (the rest aren't needed). */
  max: number;
  onUse: (players: PastedPlayer[]) => void;
  /** A Challonge bracket's own name, date and link, to fill the form. */
  onDetails?: (d: { title: string; startAt: number; url: string }) => void;
}) {
  const [site, setSite] = useState<Site>('tonamel');
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [choice, setChoice] = useState<Record<number, string>>({});
  const [extra, setExtra] = useState<Record<number, Candidate[]>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [keySet, setKeySet] = useState(false);
  const [keyDraft, setKeyDraft] = useState('');

  useEffect(() => {
    inv<{ set: boolean }>('external:challongeKey')
      .then((r) => setKeySet(r.set))
      .catch(() => undefined);
  }, []);

  const take = (list: Row[]) => {
    const cut = list.filter((r) => r.placement <= Math.max(max, 1) || list.length <= max).slice(0, Math.max(max, 1));
    setRows(cut);
    setChoice(Object.fromEntries(cut.map((r, i) => [i, r.pick || (r.candidates.length ? '' : NEW)])));
    setExtra({});
  };
  const match = async () => {
    setBusy(true);
    setError('');
    try {
      if (site === 'challonge') {
        const r = await inv<{ title: string; startAt: number; rows: Row[] }>('external:challonge', url.trim(), gameId);
        take(r.rows);
        onDetails?.({ title: r.title, startAt: r.startAt, url: url.trim() });
      } else take(await inv<Row[]>('external:match', text, gameId, site));
    } catch (e: any) {
      setError(String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    } finally {
      setBusy(false);
    }
  };
  // Not in the suggestions: look the player up by name.
  const search = async (i: number, q: string) => {
    if (q.trim().length < 2) return;
    try {
      const found: any[] = (await (window as any).electronAPI.player.search(q.trim())) || [];
      setExtra((e) => ({ ...e, [i]: found.slice(0, 8).map((p) => ({ discriminator: String(p.discriminator), tag: p.gamertag, prefix: p.prefix || '', country: p.country || '', results: 0, why: 'close' as const })) }));
    } catch {
      /* keep the suggestions */
    }
  };
  const use = async () => {
    if (!rows) return;
    const out: PastedPlayer[] = [];
    const links: Array<{ raw: string; discriminator: string }> = [];
    rows.forEach((r, i) => {
      const c = choice[i];
      if (!c || c === SKIP) return;
      if (c === NEW) {
        out.push({ discriminator: `custom_${r.name.trim().replace(/\s/g, '_')}_${Date.now()}_${i}`, gamertag: r.name, placement: r.placement });
        return;
      }
      const cand = [...r.candidates, ...(extra[i] || [])].find((x) => x.discriminator === c);
      out.push({ discriminator: c, gamertag: cand?.tag || r.name, placement: r.placement });
      links.push({ raw: r.raw, discriminator: c });
    });
    await inv('external:remember', site, links).catch(() => undefined);
    onUse(out);
    setRows(null);
    setText('');
  };
  const undecided = rows ? rows.filter((_, i) => !choice[i]).length : 0;
  const unsure = rows ? rows.filter((r, i) => choice[i] && choice[i] !== NEW && choice[i] !== SKIP && !(r.sure && choice[i] === r.pick)).length : 0;

  return (
    <div style={{ border: '1px solid var(--afgc-line-soft, #2a3350)', borderRadius: 8, padding: 12, marginBottom: 12 }}>
      <Group justify="space-between" mb={8} wrap="wrap">
        <Text size="sm" fw={600}>
          Bring in standings from another site
        </Text>
        <SegmentedControl
          size="xs"
          value={site}
          onChange={(v) => {
            setSite(v as Site);
            setRows(null);
            setError('');
          }}
          data={[
            { value: 'tonamel', label: 'Tonamel (paste)' },
            { value: 'challonge', label: 'Challonge (link)' },
            { value: 'other', label: 'Other (paste)' },
          ]}
        />
      </Group>
      {!rows && site !== 'challonge' && (
        <>
          <Textarea
            size="xs"
            autosize
            minRows={4}
            maxRows={10}
            value={text}
            onChange={(e) => setText(e.currentTarget.value)}
            placeholder={'Paste the final standings, one player a line, best first:\n1 Name\n2 SPONSOR | Name\n3 Name\n(or just the names in order)'}
          />
          <Text size="xs" c="dimmed" mt={4}>
            Each name is matched to a start.gg player you already have. Only the top {max} are needed for this tier.
          </Text>
        </>
      )}
      {!rows && site === 'challonge' && (
        <Stack gap={6}>
          {!keySet && (
            <Group gap={6} align="flex-end" wrap="nowrap">
              <PasswordInput size="xs" style={{ flex: 1 }} label="Challonge API key (from Challonge → Settings → Developer API; saved encrypted on this PC)" value={keyDraft} onChange={(e) => setKeyDraft(e.currentTarget.value)} autoComplete="off" />
              <Button
                size="xs"
                variant="default"
                disabled={!keyDraft.trim()}
                onClick={async () => {
                  const r = await inv<{ set: boolean }>('external:challongeKey', keyDraft.trim());
                  setKeySet(r.set);
                  setKeyDraft('');
                }}
              >
                Save key
              </Button>
            </Group>
          )}
          <TextInput size="xs" label="Bracket link" placeholder="https://challonge.com/…" value={url} onChange={(e) => setUrl(e.currentTarget.value)} />
          {keySet && (
            <Text size="xs" c="dimmed">
              Challonge key saved.{' '}
              <span style={{ cursor: 'pointer', textDecoration: 'underline' }} onClick={async () => setKeySet((await inv<{ set: boolean }>('external:challongeKey', null)).set)}>
                Remove it
              </span>
            </Text>
          )}
        </Stack>
      )}
      {error && (
        <Text size="xs" c="red.4" mt={6}>
          {error}
        </Text>
      )}
      {!rows && (
        <Button size="xs" mt={8} loading={busy} disabled={site === 'challonge' ? !url.trim() || !keySet : !text.trim()} onClick={() => void match()}>
          Match the players
        </Button>
      )}
      {rows && (
        <>
          <Text size="xs" c="dimmed" mb={6}>
            {rows.length} players. Check the ones marked yellow; anything you confirm is remembered for next time.
          </Text>
          <div style={{ maxHeight: 320, overflowY: 'auto' }}>
            {rows.map((r, i) => {
              const all = [...r.candidates, ...(extra[i] || []).filter((x) => !r.candidates.some((c) => c.discriminator === x.discriminator))];
              const c = choice[i] || '';
              const ok = r.sure && c === r.pick;
              return (
                <div key={i} style={{ display: 'grid', gridTemplateColumns: '44px minmax(0, 1fr) minmax(0, 1.4fr) 70px', gap: 8, alignItems: 'center', marginBottom: 4 }}>
                  <Text size="xs" fw={700} ta="right">
                    {r.placement}
                  </Text>
                  <Text size="sm" truncate title={r.raw}>
                    {r.raw}
                  </Text>
                  <Select
                    size="xs"
                    searchable
                    allowDeselect={false}
                    placeholder="Pick the player, or type to search"
                    value={c || null}
                    onChange={(v) => setChoice((ch) => ({ ...ch, [i]: v || '' }))}
                    onSearchChange={(q) => void search(i, q)}
                    data={[
                      ...all.map((x) => ({ value: x.discriminator, label: `${[x.prefix, x.tag].filter(Boolean).join(' ')}${x.country ? ` · ${x.country}` : ''} · ${x.results ? `${x.results} result${x.results === 1 ? '' : 's'}` : WHY[x.why]}` })),
                      { value: NEW, label: `New player "${r.name}" (not on start.gg)` },
                      { value: SKIP, label: 'Leave out' },
                    ]}
                    comboboxProps={{ withinPortal: true }}
                  />
                  <Badge size="xs" variant="light" color={!c ? 'red' : c === NEW ? 'gray' : c === SKIP ? 'gray' : ok ? 'teal' : 'yellow'}>
                    {!c ? 'pick' : c === NEW ? 'new' : c === SKIP ? 'skip' : ok ? 'matched' : 'check'}
                  </Badge>
                </div>
              );
            })}
          </div>
          <Group gap={8} mt={8}>
            <Button size="xs" disabled={undecided > 0} onClick={() => void use()}>
              Use these standings{unsure ? ` (${unsure} to check)` : ''}
            </Button>
            <Button size="xs" variant="subtle" color="gray" onClick={() => setRows(null)}>
              Back
            </Button>
            {undecided > 0 && (
              <Text size="xs" c="red.4">
                {undecided} still need a player picked.
              </Text>
            )}
          </Group>
        </>
      )}
    </div>
  );
}
