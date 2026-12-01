// src/renderer/studio/CharacterPicker.tsx
//
// A player's characters for the graphics: chips in order (first = main) and
// "+ Add" with a searchable grid of the game's roster (faces from your art).
// Up to 4, for Tokon teams or a secondary.
import { useMemo, useState } from 'react';
import { ActionIcon, Avatar, Button, Group, Menu, Popover, ScrollArea, SimpleGrid, Text, TextInput, Tooltip, UnstyledButton } from '@mantine/core';
import { IconFocus2, IconPhotoPlus, IconPlus, IconSearch, IconUserPlus, IconX } from '@tabler/icons-react';
import type { StudioRosterEntry } from '../../shared/studio';
import LiveFace from './LiveFace';
import { studioCall } from './GraphicStudio';
import { notifyError } from '../lib/app-context';

export interface CharacterPickerProps {
  roster: StudioRosterEntry[];
  value: string[];
  onChange: (list: string[]) => void;
  max?: number;
  disabled?: boolean;
  /** The game, to offer "Live edit" (a small Face mode with the graphic as its preview). */
  gameName?: string;
  /** Whose characters these are (title of the live editor). */
  player?: string;
  /** After you add a character that wasn't on the list: load the roster again. */
  onRosterChanged?: () => void;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** "Aang (2)" → "Aang": what a saved pick says when the roster hasn't loaded. */
const plain = (s: string) => s.replace(/\s*\(\d\)$/, '');

function Face({ entry, name, size }: { entry?: StudioRosterEntry; name: string; size: number }) {
  return (
    <Avatar src={entry?.icon || null} size={size} radius="sm" style={{ background: '#1b2233', flexShrink: 0 }}>
      <Text size="xs" fw={700}>
        {name.charAt(0).toUpperCase()}
      </Text>
    </Avatar>
  );
}

export default function CharacterPicker({ roster, value, onChange, max = 4, disabled, gameName, player, onRosterChanged }: CharacterPickerProps) {
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(false);
  const [live, setLive] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const byName = useMemo(() => new Map(roster.map((r) => [norm(r.name), r])), [roster]);
  const find = (n: string) => byName.get(norm(n)) || byName.get(norm(plain(n))) || roster.find((r) => norm(r.name).startsWith(norm(n)) || norm(n).startsWith(norm(r.name)));
  const show = (r: StudioRosterEntry) => r.label || r.name;
  const list = value.filter(Boolean);
  const shown = useMemo(() => {
    const q = norm(query);
    return q ? roster.filter((r) => norm(show(r)).includes(q)) : roster;
  }, [roster, query]);

  const add = (name: string) => {
    if (list.some((c) => norm(c) === norm(name))) return;
    onChange([...list, name].slice(0, max));
    setQuery('');
    if (list.length + 1 >= max) setOpen(false);
  };
  // A character that isn't on the list: added to this game's pickers (and its picture copied in).
  const addNew = async (withPicture: boolean) => {
    if (!gameName || !query.trim()) return;
    setAdding(true);
    try {
      const r = await studioCall<{ name: string; picture: string; cancelled?: boolean }>('addCharacter', gameName, query.trim(), withPicture);
      if (r.cancelled) return;
      onRosterChanged?.();
      add(r.name);
    } catch (e) {
      notifyError(e, 'Could not add the character');
    } finally {
      setAdding(false);
    }
  };
  const exactHit = !!query.trim() && roster.some((r) => norm(r.name) === norm(query) || norm(show(r)) === norm(query));
  const remove = (i: number) => onChange(list.filter((_, k) => k !== i));
  const makeMain = (i: number) => onChange([list[i], ...list.filter((_, k) => k !== i)]);

  const liveName = live !== null ? list[live] : undefined;
  return (
    <Group gap={4} wrap="wrap">
      {liveName && gameName && (
        <LiveFace
          gameName={gameName}
          name={liveName}
          player={player}
          onPick={(pick) => live !== null && onChange(list.map((c, k) => (k === live ? pick : c)))}
          onClose={() => setLive(null)}
        />
      )}
      {list.map((c, i) => {
        const entry = find(c);
        return (
          <Menu key={`${c}-${i}`} position="bottom-start" withinPortal shadow="md">
            <Menu.Target>
              <UnstyledButton
                disabled={disabled}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '2px 6px 2px 2px',
                  borderRadius: 6,
                  border: `1px solid ${i === 0 ? 'var(--afgc-gold, #d2ab56)' : 'var(--afgc-line, #2a3350)'}`,
                  background: 'var(--afgc-panel, #12182a)',
                }}
              >
                <Face entry={entry} name={c} size={24} />
                <Text size="xs" fw={i === 0 ? 650 : 500} style={{ whiteSpace: 'nowrap' }}>
                  {entry && norm(entry.name) === norm(c) ? show(entry) : plain(c)}
                </Text>
                {entry && !entry.hasArt && (
                  <Tooltip label="No art for this character in your character images folder">
                    <Text size="xs" c="yellow">
                      !
                    </Text>
                  </Tooltip>
                )}
              </UnstyledButton>
            </Menu.Target>
            <Menu.Dropdown>
              {gameName && entry?.hasArt !== false && (
                <Menu.Item leftSection={<IconFocus2 size={14} />} onClick={() => setLive(i)}>
                  Live edit (face and picture)
                </Menu.Item>
              )}
              {i > 0 && <Menu.Item onClick={() => makeMain(i)}>Make main (shown first)</Menu.Item>}
              <Menu.Item color="red" leftSection={<IconX size={14} />} onClick={() => remove(i)}>
                Remove {plain(c)}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        );
      })}
      {list.length < max && (
        <Popover opened={open} onChange={setOpen} position="bottom-start" width={330} withinPortal shadow="md" trapFocus>
          <Popover.Target>
            <Tooltip label={list.length ? 'Add another character (team / secondary)' : 'Pick the character'} disabled={open}>
              <ActionIcon variant={list.length ? 'subtle' : 'light'} size={28} disabled={disabled || !roster.length} onClick={() => setOpen((o) => !o)} aria-label="Add character">
                <IconPlus size={15} />
              </ActionIcon>
            </Tooltip>
          </Popover.Target>
          <Popover.Dropdown p={8}>
            <TextInput size="xs" placeholder="Search characters" leftSection={<IconSearch size={13} />} value={query} onChange={(e) => setQuery(e.currentTarget.value)} mb={6} data-autofocus />
            <ScrollArea h={250} type="auto">
              <SimpleGrid cols={5} spacing={4} verticalSpacing={4}>
                {shown.map((r) => {
                  const taken = list.some((c) => norm(c) === norm(r.name));
                  return (
                    <Tooltip key={r.name} label={show(r)} openDelay={300}>
                      <UnstyledButton
                        onClick={() => add(r.name)}
                        disabled={taken}
                        style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, padding: 3, borderRadius: 6, opacity: taken ? 0.35 : 1, border: '1px solid transparent' }}
                      >
                        <Face entry={r} name={r.name} size={44} />
                        <Text size="10px" lh={1.1} ta="center" lineClamp={1} style={{ maxWidth: 56 }}>
                          {plain(r.name)}
                        </Text>
                        {show(r) !== plain(r.name) && (
                          <Text size="9px" lh={1} c="dimmed" ta="center" lineClamp={1} style={{ maxWidth: 56 }}>
                            {show(r).split(' · ').slice(1).join(' · ')}
                          </Text>
                        )}
                      </UnstyledButton>
                    </Tooltip>
                  );
                })}
              </SimpleGrid>
              {!shown.length && (
                <Text size="xs" c="dimmed" ta="center" py="md">
                  No character called “{query}”.
                </Text>
              )}
            </ScrollArea>
            {gameName && (
              <div style={{ borderTop: '1px solid var(--afgc-line, #2a3350)', marginTop: 6, paddingTop: 6 }}>
                {query.trim() && !exactHit ? (
                  <>
                    <Text size="xs" mb={4}>
                      Add “{query.trim()}” as a new character:
                    </Text>
                    <Group gap={6}>
                      <Button size="compact-xs" variant="light" loading={adding} leftSection={<IconUserPlus size={13} />} onClick={() => void addNew(false)}>
                        Add
                      </Button>
                      <Tooltip label="Choose its picture: it's copied into the game's character art folder with the right name">
                        <Button size="compact-xs" variant="default" loading={adding} leftSection={<IconPhotoPlus size={13} />} onClick={() => void addNew(true)}>
                          Add with picture…
                        </Button>
                      </Tooltip>
                    </Group>
                  </>
                ) : (
                  <Text size="10px" c="dimmed">
                    Not on the list? Type its name to add it.
                  </Text>
                )}
              </div>
            )}
          </Popover.Dropdown>
        </Popover>
      )}
    </Group>
  );
}
