// src/renderer/pages/SettingsPage.tsx
//
// Tokens, import and ranking preferences, backups, maintenance tools and
// information about the database. Each section lives in ./settings/.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader, Stack, Text, UnstyledButton } from '@mantine/core';
import type { AppSettings } from '../../shared/api';
import { api } from '../lib/api';
import { notifyError } from '../lib/app-context';
import { useQuery } from '../lib/hooks';
import { EmptyState, PageHeader } from '../components/ui';
import { TokenSection } from './settings/TokenSection';
import { GraphicsSection, ImportSection, RankingSection } from './settings/PreferenceSections';
import { BackupSection } from './settings/BackupSection';
import { MaintenanceSection } from './settings/MaintenanceSection';
import { AboutSection } from './settings/AboutSection';

const SECTIONS = [
  { id: 'settings-startgg', label: 'start.gg' },
  { id: 'settings-imports', label: 'Imports' },
  { id: 'settings-rankings', label: 'Rankings' },
  { id: 'settings-graphics', label: 'Top 8 graphics' },
  { id: 'settings-backups', label: 'Backups' },
  { id: 'settings-maintenance', label: 'Maintenance' },
  { id: 'settings-about', label: 'About' },
];

function SectionNav({ active, onPick }: { active: string; onPick: (id: string) => void }) {
  return (
    <nav aria-label="Settings sections" style={{ position: 'sticky', top: 80 }}>
      <Stack gap={2}>
        {SECTIONS.map((s) => {
          const on = s.id === active;
          return (
            <UnstyledButton
              key={s.id}
              onClick={() => {
                onPick(s.id);
                document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              aria-current={on ? 'true' : undefined}
              style={{
                padding: '7px 12px',
                borderRadius: 6,
                fontSize: 14,
                fontWeight: on ? 600 : 500,
                color: on ? 'var(--afgc-text)' : 'var(--afgc-dim)',
                background: on ? 'rgba(255, 79, 121, 0.10)' : 'transparent',
                boxShadow: on ? 'inset 2px 0 0 var(--afgc-burst)' : 'none',
                transition: 'background-color 120ms ease, color 120ms ease',
              }}
            >
              {s.label}
            </UnstyledButton>
          );
        })}
      </Stack>
    </nav>
  );
}

export default function SettingsPage() {
  const query = useQuery(() => api.settings.get(), [], ['settings']);
  const info = useQuery(() => api.app.info(), [], ['all', 'tournaments', 'players', 'games']);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [active, setActive] = useState(SECTIONS[0].id);
  // A section picked in the nav stays highlighted while the page scrolls to it,
  // even when the page ends before that section reaches the top.
  const picked = useRef<{ id: string; until: number } | null>(null);

  useEffect(() => {
    if (query.data) setSettings(query.data);
  }, [query.data]);

  /** Saves a change right away; the control moves first and moves back if saving fails. */
  const latest = useRef(settings);
  latest.current = settings;
  const save = useCallback(async (patch: Partial<AppSettings>) => {
    const cur = latest.current;
    if (!cur) return false;
    const before = Object.fromEntries(Object.keys(patch).map((k) => [k, cur[k as keyof AppSettings]])) as Partial<AppSettings>;
    setSettings((s) => (s ? { ...s, ...patch } : s));
    try {
      await api.settings.update(patch);
      return true;
    } catch (err) {
      setSettings((s) => (s ? { ...s, ...before } : s));
      notifyError(err, 'Couldn’t save that setting');
      return false;
    }
  }, []);

  // Highlight the section that is on screen: the last one whose top has
  // scrolled past the header, or the last one once the page is at the bottom.
  const ready = !!settings;
  useEffect(() => {
    if (!ready) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const atBottom = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      let current = SECTIONS[0].id;
      for (const s of SECTIONS) {
        const el = document.getElementById(s.id);
        if (el && el.getBoundingClientRect().top <= 140) current = s.id;
      }
      if (picked.current && Date.now() < picked.current.until) return setActive(picked.current.id);
      setActive(atBottom ? SECTIONS[SECTIONS.length - 1].id : current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ready]);

  return (
    <div>
      <PageHeader title="Settings" subtitle="Your start.gg connection, how imports and rankings behave, and keeping your data safe." />

      {!settings ? (
        query.error ? (
          <EmptyState title="Couldn’t load settings">{query.error}</EmptyState>
        ) : (
          <Stack align="center" py={60}>
            <Loader size="sm" />
            <Text size="sm" c="dimmed">
              Loading settings…
            </Text>
          </Stack>
        )
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 168px) minmax(0, 900px)', gap: 28, alignItems: 'start' }}>
          <SectionNav
            active={active}
            onPick={(id) => {
              picked.current = { id, until: Date.now() + 1200 };
              setActive(id);
            }}
          />
          <Stack gap="md">
            <section id="settings-startgg" style={{ scrollMarginTop: 80 }}>
              <TokenSection settings={settings} platform={info.data?.platform} onSettings={setSettings} />
            </section>
            <section id="settings-imports" style={{ scrollMarginTop: 80 }}>
              <ImportSection settings={settings} save={save} />
            </section>
            <section id="settings-rankings" style={{ scrollMarginTop: 80 }}>
              <RankingSection settings={settings} save={save} />
            </section>
            <section id="settings-graphics" style={{ scrollMarginTop: 80 }}>
              <GraphicsSection settings={settings} save={save} />
            </section>
            <section id="settings-backups" style={{ scrollMarginTop: 80 }}>
              <BackupSection settings={settings} save={save} />
            </section>
            <section id="settings-maintenance" style={{ scrollMarginTop: 80 }}>
              <MaintenanceSection tournamentCount={info.data?.counts.tournaments} />
            </section>
            <section id="settings-about" style={{ scrollMarginTop: 80 }}>
              <AboutSection info={info.data} />
            </section>
          </Stack>
        </div>
      )}
    </div>
  );
}
