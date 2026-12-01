// src/renderer/components/ui.tsx
//
// Small building blocks shared by every screen.
import { ReactNode } from 'react';
import { Badge, Group, Stack, Text, Title, Tooltip, UnstyledButton } from '@mantine/core';
import { IconCaretDownFilled, IconCaretUpFilled } from '@tabler/icons-react';
import { findCountry } from '../lib/countries';
import type { TournamentCard } from '../../shared/api';
import { api } from '../lib/api';

/* ───────────── page + panel ───────────── */

export function PageHeader({ title, subtitle, actions, children }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <Stack gap={10} mb="md">
      <Group justify="space-between" align="flex-end" wrap="nowrap" gap="md">
        <div style={{ minWidth: 0 }}>
          <Title order={1} className="display" style={{ fontWeight: 650 }}>
            {title}
          </Title>
          {subtitle && (
            <Text c="dimmed" size="sm" mt={4}>
              {subtitle}
            </Text>
          )}
        </div>
        {actions && (
          <Group gap="xs" wrap="nowrap" style={{ flexShrink: 0 }}>
            {actions}
          </Group>
        )}
      </Group>
      {children}
    </Stack>
  );
}

export function Panel({
  title,
  actions,
  tone,
  children,
  padded = true,
  style,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  tone?: 'action' | 'info';
  children: ReactNode;
  padded?: boolean;
  style?: React.CSSProperties;
}) {
  return (
    <section className="panel" data-tone={tone} style={style}>
      {(title || actions) && (
        <div className="panel-head">
          {title && <h2 className="panel-title">{title}</h2>}
          {actions && <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center' }}>{actions}</div>}
        </div>
      )}
      <div className={padded ? 'panel-body' : undefined}>{children}</div>
    </section>
  );
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <Stack align="center" gap={8} py={40} px="md" style={{ textAlign: 'center' }}>
      {icon && <div style={{ color: 'var(--afgc-faint)' }}>{icon}</div>}
      <Text fw={600} className="display" size="lg">
        {title}
      </Text>
      {children && (
        <Text c="dimmed" size="sm" maw={460}>
          {children}
        </Text>
      )}
      {action && <div style={{ marginTop: 6 }}>{action}</div>}
    </Stack>
  );
}

/* ───────────── people ───────────── */

export function CountryChip({ country, inferred }: { country?: string | null; inferred?: string | null }) {
  const info = findCountry(country) || findCountry(inferred);
  if (!info) return <span className="country-chip" data-inferred="true" title="Country unknown">––</span>;
  const isInferred = !findCountry(country) && !!inferred;
  return (
    <Tooltip label={isInferred ? `${info.name} (guessed from where they compete)` : info.name}>
      <span className="country-chip" data-inferred={isInferred}>
        {info.code}
      </span>
    </Tooltip>
  );
}

export function PlayerName({ prefix, gamertag, size = 15, onClick }: { prefix?: string | null; gamertag: string; size?: number; onClick?: () => void }) {
  const body = (
    <span className="player-tag" style={{ fontSize: size }}>
      {prefix ? <span className="player-prefix">{prefix} </span> : null}
      {gamertag}
    </span>
  );
  if (!onClick) return body;
  return (
    <UnstyledButton
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      style={{ color: 'inherit' }}
    >
      {body}
    </UnstyledButton>
  );
}

/* ───────────── HUD ───────────── */

export function RankNumeral({ rank, size = 26 }: { rank: number | null; size?: number }) {
  return (
    <span className="rank-num" data-medal={rank && rank <= 3 ? rank : undefined} style={{ fontSize: size }}>
      {rank ?? '–'}
    </span>
  );
}

/**
 * Fighting-game health bar. `value` is 0–1 of the leader's score;
 * `spread` (0–1) hatches the uncertain part of the bar.
 */
export function HealthBar({ value, spread = 0, tone, width = 140 }: { value: number; spread?: number; tone?: 'burst' | 'azure'; width?: number | string }) {
  const v = Math.max(0, Math.min(1, value));
  const s = Math.max(0, Math.min(v, spread));
  return (
    <div className="hp-bar" data-tone={tone} style={{ width }} aria-hidden>
      <div className="hp-fill" style={{ width: `${v * 100}%` }} />
      {s > 0 && <div className="hp-uncertainty" style={{ left: `${(v - s) * 100}%`, width: `${s * 100}%` }} />}
    </div>
  );
}

export function Trend({ current, previous }: { current: number | null; previous: number | null }) {
  if (current == null) return <Text span c="dimmed" size="xs">–</Text>;
  if (previous == null)
    return (
      <Text span size="xs" fw={700} c="azure.3" className="display">
        new
      </Text>
    );
  const d = previous - current;
  if (d === 0) return <Text span c="dimmed" size="xs">–</Text>;
  const up = d > 0;
  return (
    <Group gap={0} wrap="nowrap" style={{ color: up ? 'var(--afgc-mint)' : 'var(--afgc-burst)' }}>
      {up ? <IconCaretUpFilled size={14} /> : <IconCaretDownFilled size={14} />}
      <span className="display num" style={{ fontSize: 13, fontWeight: 600 }}>
        {Math.abs(d)}
      </span>
    </Group>
  );
}

export function StatusBadge({ status }: { status: TournamentCard['status'] }) {
  switch (status) {
    case 'live':
      return (
        <Badge color="burst" variant="light" leftSection={<span className="live-dot" />}>
          Live
        </Badge>
      );
    case 'upcoming':
      return <Badge color="azure">Upcoming</Badge>;
    case 'needs-results':
      return <Badge color="gold">Needs results</Badge>;
    default:
      return (
        <Badge color="gray" variant="outline">
          Final
        </Badge>
      );
  }
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text className="display num" fw={650} style={{ fontSize: 22, lineHeight: 1.15 }}>
        {value}
      </Text>
      {hint && (
        <Text size="xs" c="dimmed">
          {hint}
        </Text>
      )}
    </div>
  );
}

/* ───────────── charts ───────────── */

export function Sparkline({
  values,
  width = 260,
  height = 64,
  color = 'var(--afgc-azure)',
  band,
}: {
  values: number[];
  width?: number;
  height?: number;
  color?: string;
  /** Optional ± band around each value (same length as values). */
  band?: number[];
}) {
  if (values.length < 2) return <Text size="xs" c="dimmed">Not enough history yet</Text>;
  const lows = band ? values.map((v, i) => v - band[i]) : values;
  const highs = band ? values.map((v, i) => v + band[i]) : values;
  const min = Math.min(...lows);
  const max = Math.max(...highs);
  const span = max - min || 1;
  const x = (i: number) => (i / (values.length - 1)) * (width - 4) + 2;
  const y = (v: number) => height - 4 - ((v - min) / span) * (height - 8);
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = band
    ? `${highs.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} ${lows
        .map((v, i) => [i, v] as const)
        .reverse()
        .map(([i, v]) => `L${x(i).toFixed(1)},${y(v).toFixed(1)}`)
        .join(' ')} Z`
    : null;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Rating history">
      {area && <path d={area} fill={color} opacity={0.14} />}
      <path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(values.length - 1)} cy={y(values[values.length - 1])} r={3.5} fill={color} />
    </svg>
  );
}

/* ───────────── Liquipedia credit ───────────── */

/**
 * The credit Liquipedia's licence asks for, shown beside anything that came from their API:
 * "Data from Liquipedia (CC-BY-SA 3.0)", linking to the page the data is from and to the licence.
 */
export function LiquipediaCredit({ url, what = 'Data' }: { url?: string; what?: string }) {
  const open = (u: string) => void api.app.openExternal(u);
  const link = { color: 'inherit', textDecoration: 'underline', cursor: 'pointer' } as const;
  return (
    <span style={{ fontSize: 11, opacity: 0.7 }}>
      {what} from{' '}
      <a style={link} onClick={() => open(url || 'https://liquipedia.net/fighters/')}>
        Liquipedia
      </a>{' '}
      (
      <a style={link} onClick={() => open('https://creativecommons.org/licenses/by-sa/3.0/us/')}>
        CC-BY-SA 3.0
      </a>
      )
    </span>
  );
}
