// src/renderer/pages/people/helpers.tsx
//
// Small pieces shared by the Players and Games pages.
import { useEffect, useState } from 'react';
import { Button, Group, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCheck } from '@tabler/icons-react';
import type { GameRow } from '../../../shared/api';

/** start.gg allows ~80 requests a minute; the client stays near 70, so plan on ~65 profiles a minute. */
export const PROFILES_PER_MINUTE = 65;

/** "about 2 minutes", "about 1 hour 20 minutes", "about 8 hours". */
export function aboutDuration(minutes: number): string {
  const m = Math.max(1, Math.round(minutes));
  if (m < 2) return 'about a minute';
  if (m < 60) return `about ${m} minutes`;
  if (m >= 240) return `about ${Math.round(m / 60)} hours`;
  const h = Math.floor(m / 60);
  const rest = Math.round((m % 60) / 5) * 5;
  if (rest === 60) return `about ${h + 1} hours`;
  if (rest === 0) return `about ${h} hour${h === 1 ? '' : 's'}`;
  return `about ${h} hour${h === 1 ? '' : 's'} ${rest} minutes`;
}

export function profileTime(count: number): string {
  return aboutDuration(count / PROFILES_PER_MINUTE);
}

/** Letters for a game tile when there is no logo. */
export function gameInitials(name: string, abbr?: string | null): string {
  const a = (abbr || '').trim();
  if (a && a.length <= 5) return a;
  const words = (a || name)
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return '?';
  if (words.length === 1) return words[0].slice(0, 4).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

/** The label used for a game in tight spaces. */
export function gameShort(g: Pick<GameRow, 'name' | 'abbr'>): string {
  return g.abbr?.trim() || g.name;
}

/** File extension for an image URL, defaulting to .png. */
export function imageExt(url: string): string {
  const m = /\.(png|jpe?g|webp|gif)(?:[?#]|$)/i.exec(url);
  return m ? `.${m[1].toLowerCase().replace('jpeg', 'jpg')}` : '.png';
}

/** Lower-cased letters and digits only, for duplicate detection. */
export function normalizeTitle(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9+]/g, '');
}

/** Logo for a game, falling back to a lettered tile when there is none or it fails to load. */
export function GameLogo({ name, abbr, url, size = 36 }: { name: string; abbr?: string | null; url?: string | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  if (url && !failed) {
    return <img src={url} alt="" width={size} height={size} className="game-logo" loading="lazy" draggable={false} onError={() => setFailed(true)} />;
  }
  const text = gameInitials(name, abbr);
  const fontSize = Math.round(size * (text.length <= 2 ? 0.4 : text.length <= 3 ? 0.33 : 0.27));
  return (
    <span className="game-logo game-logo-tile" style={{ width: size, height: size, fontSize }} aria-hidden>
      {text}
    </span>
  );
}

/** An informational toast that stays long enough to read a sentence or two. */
export function notifyNote(message: string, title?: string, autoClose = 9000) {
  notifications.show({ message, title, color: 'azure', autoClose });
}

/** A success toast with one action button (Undo, Open folder…). */
export function notifyWithAction(message: string, actionLabel: string, onAction: () => void, autoClose = 9000) {
  const id = `people-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  notifications.show({
    id,
    color: 'mint',
    icon: <IconCheck size={16} />,
    autoClose,
    message: (
      <Group justify="space-between" wrap="nowrap" gap="sm">
        <Text size="sm" style={{ lineHeight: 1.4 }}>
          {message}
        </Text>
        <Button
          size="compact-xs"
          variant="subtle"
          color="azure"
          style={{ flexShrink: 0 }}
          onClick={() => {
            notifications.hide(id);
            onAction();
          }}
        >
          {actionLabel}
        </Button>
      </Group>
    ),
  });
}
