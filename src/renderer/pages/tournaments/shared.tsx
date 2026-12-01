// src/renderer/pages/tournaments/shared.tsx
//
// Small pieces shared by the Tournaments page, the tournament drawer and the
// import modal.
import { ReactNode, RefObject, useEffect, useMemo, useRef } from 'react';
import { Alert, Button, Group, Text } from '@mantine/core';
import { IconAlertTriangle, IconKey } from '@tabler/icons-react';
import type { GameRow } from '../../../shared/api';
import { api } from '../../lib/api';
import { useQuery } from '../../lib/hooks';
import { findCountry } from '../../lib/countries';

/**
 * Stacking order. Mantine portals stack by mount order, and the player card is
 * mounted before the tournament drawer, so the drawer and everything opened
 * from it sit just below the default (200). That way a player opened from a
 * standings list always lands on top.
 */
export const Z_DRAWER = 190;
export const Z_OVER_DRAWER = 195;

const OVERLAY_CONTENT = '.mantine-Modal-content, .mantine-Drawer-content';

/**
 * Mantine closes every open modal and drawer on one Escape press. With the
 * player card stacked on a standings list stacked on the drawer, that throws
 * away all three. Overlays using this hook (with closeOnEscape off) close only
 * when the key press happens inside them, so Escape peels one layer at a time.
 * `markerRef` is any element inside the overlay.
 */
export function useEscapeToClose(markerRef: RefObject<HTMLElement>, active: boolean, onClose: () => void) {
  const cb = useRef(onClose);
  cb.current = onClose;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      const marker = markerRef.current;
      if (!marker) return;
      const scope = marker.closest(OVERLAY_CONTENT) || marker;
      const target = e.target instanceof Element ? e.target : null;
      if (target && target !== document.body && target !== document.documentElement) {
        if (!scope.contains(target)) return;
        // An open dropdown takes the first Escape.
        if (target.closest('[aria-expanded="true"]')) return;
      } else if (document.querySelectorAll(OVERLAY_CONTENT).length > 1) {
        return;
      }
      cb.current();
    };
    // Capture phase: runs before a dropdown closes itself and changes aria-expanded.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active, markerRef]);
}

/**
 * Tracked (active) games, sorted by name, for pickers. Overlays pass
 * `active = open` so a closed drawer neither listens nor refetches; the last
 * list stays available while it slides out.
 */
export function useTrackedGames(active = true) {
  const q = useQuery(() => (active ? api.games.list() : Promise.resolve(null)), [active], active ? ['games'] : []);
  const last = useRef<GameRow[]>([]);
  if (q.data) last.current = q.data;
  const all = last.current;
  const games = useMemo(() => all.filter((g) => g.status === 'active' && !g.aliasOf).sort((a, b) => a.name.localeCompare(b.name)), [all]);
  return { games, all, loading: active && q.loading && !all.length };
}

export function gameOptions(games: GameRow[]) {
  return games.map((g) => ({ value: String(g.gameId), label: g.abbr && g.abbr !== g.name ? `${g.name} (${g.abbr})` : g.name }));
}

/** "Paris, France", "Online", or a fallback. */
export function locationText(t: { isOnline: boolean; city: string | null; countryCode: string | null }, fallback = 'Location TBA'): string {
  if (t.isOnline) return 'Online';
  const country = t.countryCode ? findCountry(t.countryCode)?.name || t.countryCode : null;
  return [t.city, country].filter(Boolean).join(', ') || fallback;
}

/** Day range without the year, for rows that sit under a month heading. */
export function dayRange(start: number | null, end: number | null): string {
  if (!start) return 'TBA';
  const s = new Date(start * 1000);
  const md = (d: Date) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (!end || end - start < 20 * 3600) return md(s);
  const e = new Date(end * 1000);
  if (s.toDateString() === e.toDateString()) return md(s);
  if (s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear()) return `${md(s)}–${e.getDate()}`;
  return `${md(s)}–${md(e)}`;
}

export function weekdays(start: number | null, end: number | null): string {
  if (!start) return '';
  const wd = (ts: number) => new Date(ts * 1000).toLocaleDateString(undefined, { weekday: 'short' });
  if (!end || end - start < 20 * 3600 || new Date(start * 1000).toDateString() === new Date(end * 1000).toDateString()) return wd(start);
  return `${wd(start)}–${wd(end)}`;
}

export function GameChip({ children, tone, title }: { children: ReactNode; tone?: 'burst' | 'gold' | 'azure'; title?: string }) {
  return (
    <span className="t-game" data-tone={tone} title={title}>
      {children}
    </span>
  );
}

/** start.gg token problems get a way out instead of a dead end. */
export function isTokenError(message: string | null | undefined): boolean {
  return !!message && /token/i.test(message);
}

export function ErrorNote({ message, onOpenSettings }: { message: string; onOpenSettings: () => void }) {
  const token = isTokenError(message);
  return (
    <Alert color={token ? 'gold' : 'red'} variant="light" icon={token ? <IconKey size={18} /> : <IconAlertTriangle size={18} />} p="sm">
      <Group justify="space-between" wrap="nowrap" gap="md">
        <Text size="sm">{message}</Text>
        {token && (
          <Button size="xs" variant="light" color="gold" onClick={onOpenSettings} style={{ flexShrink: 0 }}>
            Open settings
          </Button>
        )}
      </Group>
    </Alert>
  );
}

/** CSV cell escaping. */
export function csvCell(v: unknown): string {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function fileSafe(name: string): string {
  return name.replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'export';
}
