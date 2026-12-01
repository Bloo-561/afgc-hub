// src/renderer/App.tsx
import { ComponentType, Suspense, lazy, useEffect, useState } from 'react';
import { AppShell, Button, Group, Kbd, Loader, Stack, Text, UnstyledButton } from '@mantine/core';
import { useHotkeys } from '@mantine/hooks';
import {
  IconCalendarEvent,
  IconChartBar,
  IconDeviceGamepad2,
  IconHome2,
  IconPlus,
  IconSearch,
  IconSettings,
  IconTrophy,
  IconUsers,
  IconPhoto,
  IconHeartbeat,
} from '@tabler/icons-react';
import { AppProvider, Page, useApp } from './lib/app-context';
import { api } from './lib/api';
import { useQuery } from './lib/hooks';
import { num } from './lib/format';
import { JobTray } from './components/JobTray';
import { SearchSpotlight } from './components/SearchSpotlight';
import { WhatsNew } from './components/WhatsNew';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PlayerDrawer } from './pages/PlayerDrawer';
import { TournamentDrawer } from './pages/TournamentDrawer';
import { ImportModal } from './pages/ImportModal';
import Dashboard from './pages/Dashboard';
import Tournaments from './pages/Tournaments';
import Players from './pages/Players';
import Games from './pages/Games';
import Rankings from './pages/Rankings';
// The biggest pages load the first time you open them, so the app starts faster.
const CircuitsPage = lazy(() => import('./pages/CircuitsPage'));
const GraphicsPage = lazy(() => import('./pages/GraphicsPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const HealthPage = lazy(() => import('./pages/HealthPage'));

// The old graphics pages all open the one Graphics tab, on their part.
const Top8Graphics = () => <GraphicsPage initial="top8" />;
const UpcomingGraphics = () => <GraphicsPage initial="upcoming" />;
const LeaderboardGraphics = () => <GraphicsPage initial="leaderboard" />;
const GRAPHICS_PAGES: Page[] = ['graphics', 'top8', 'upcoming', 'leaderboards'];

const PAGES: Record<Page, ComponentType> = {
  dashboard: Dashboard,
  tournaments: Tournaments,
  players: Players,
  games: Games,
  rankings: Rankings,
  circuits: CircuitsPage,
  graphics: GraphicsPage,
  top8: Top8Graphics,
  upcoming: UpcomingGraphics,
  leaderboards: LeaderboardGraphics,
  settings: SettingsPage,
  health: HealthPage,
};

const NAV: Array<Array<{ page: Page; label: string; icon: typeof IconHome2 }>> = [
  [
    { page: 'dashboard', label: 'Home', icon: IconHome2 },
    { page: 'tournaments', label: 'Tournaments', icon: IconCalendarEvent },
    { page: 'players', label: 'Players', icon: IconUsers },
    { page: 'games', label: 'Games', icon: IconDeviceGamepad2 },
  ],
  [
    { page: 'rankings', label: 'World rankings', icon: IconChartBar },
    { page: 'circuits', label: 'Circuits', icon: IconTrophy },
    { page: 'graphics', label: 'Graphics', icon: IconPhoto },
    { page: 'health', label: 'Data health', icon: IconHeartbeat },
  ],
];

function Sidebar() {
  const app = useApp();
  const info = useQuery(() => api.app.info(), [], ['all', 'tournaments', 'players']);
  const overview = useQuery(() => api.dashboard.overview(), [], ['tournaments', 'games', 'rankings', 'settings']);
  const badge = (page: Page): number => {
    const items = overview.data?.attention || [];
    if (page === 'tournaments') return items.find((a) => a.kind === 'needs-results')?.count || 0;
    if (page === 'games') return items.find((a) => a.kind === 'pending-games')?.count || 0;
    return 0;
  };
  return (
    <Stack h="100%" gap={0} px={12} py={14} justify="space-between">
      <div>
        <Group gap={6} px={8} pb={18} pt={2} align="baseline">
          <div className="brand-mark">
            <span>AFGC</span> <span>HUB</span>
          </div>
        </Group>
        {NAV.map((group, gi) => (
          <Stack key={gi} gap={2} pb={10} mb={10} style={{ borderBottom: gi < NAV.length - 1 ? '1px solid var(--afgc-line-soft)' : undefined }}>
            {group.map(({ page, label, icon: Icon }) => (
              <button key={page} className="app-nav-link" data-active={app.page === page || (page === 'graphics' && GRAPHICS_PAGES.includes(app.page))} onClick={() => app.go(page)}>
                <Icon size={19} stroke={1.7} />
                {label}
                {badge(page) > 0 && <span className="app-nav-badge">{badge(page)}</span>}
              </button>
            ))}
          </Stack>
        ))}
      </div>
      <div>
        <button className="app-nav-link" data-active={app.page === 'settings'} onClick={() => app.go('settings')}>
          <IconSettings size={19} stroke={1.7} />
          Settings
        </button>
        {info.data && (
          <Text size="xs" c="dimmed" px={12} pt={10} style={{ lineHeight: 1.6 }}>
            {num(info.data.counts.players)} players
            <br />
            {num(info.data.counts.sets)} sets in {num(info.data.counts.events)} events
          </Text>
        )}
      </div>
    </Stack>
  );
}

function TopBar({ onSearch }: { onSearch: () => void }) {
  const app = useApp();
  return (
    <Group h="100%" px="lg" justify="space-between" wrap="nowrap">
      <UnstyledButton
        onClick={onSearch}
        px="sm"
        py={7}
        style={{ border: '1px solid var(--afgc-line)', borderRadius: 6, width: 360, maxWidth: '45vw', background: 'var(--afgc-panel)' }}
      >
        <Group gap={8} wrap="nowrap">
          <IconSearch size={16} color="var(--afgc-dim)" />
          <Text size="sm" c="dimmed" style={{ flex: 1 }}>
            Search players, tournaments, games
          </Text>
          <Kbd size="xs">Ctrl K</Kbd>
        </Group>
      </UnstyledButton>
      <Group gap="xs" wrap="nowrap">
        <JobTray />
        <Button leftSection={<IconPlus size={16} />} onClick={() => app.openImport({ tab: 'link' })}>
          Import
        </Button>
      </Group>
    </Group>
  );
}

function Shell() {
  const app = useApp();
  const [searchOpen, setSearchOpen] = useState(false);
  useHotkeys([
    ['mod+K', () => setSearchOpen(true)],
    ['mod+I', () => app.openImport({ tab: 'link' })],
  ]);
  const PageComponent = PAGES[app.page];
  return (
    <AppShell header={{ height: 58 }} navbar={{ width: 236, breakpoint: 0 }} padding={0}>
      <AppShell.Header style={{ background: 'var(--afgc-chrome)', borderColor: 'var(--afgc-line-soft)' }}>
        <TopBar onSearch={() => setSearchOpen(true)} />
      </AppShell.Header>
      <AppShell.Navbar style={{ background: 'var(--afgc-chrome)', borderColor: 'var(--afgc-line-soft)' }}>
        <Sidebar />
      </AppShell.Navbar>
      <AppShell.Main>
        <div style={{ padding: '22px 28px 48px', maxWidth: 1640, margin: '0 auto' }} key={app.page}>
          <ErrorBoundary>
            <Suspense fallback={<Group justify="center" py={80}><Loader size="sm" /></Group>}>
              <PageComponent />
            </Suspense>
          </ErrorBoundary>
        </div>
      </AppShell.Main>
      <SearchSpotlight opened={searchOpen} onClose={() => setSearchOpen(false)} />
    </AppShell>
  );
}

function Boot({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<'loading' | 'ready' | string>('loading');
  useEffect(() => {
    api.app
      .info()
      .then(() => setState('ready'))
      .catch((e) => setState(e instanceof Error ? e.message : String(e)));
  }, []);
  if (state === 'ready') return <>{children}</>;
  return (
    <Stack h="100vh" align="center" justify="center" gap="md">
      <div className="brand-mark" style={{ fontSize: 40 }}>
        <span>AFGC</span> <span>HUB</span>
      </div>
      {state === 'loading' ? (
        <Group gap="xs">
          <Loader size="sm" />
          <Text c="dimmed" size="sm">
            Opening your database…
          </Text>
        </Group>
      ) : (
        <Text c="red.4" size="sm" maw={520} ta="center">
          {state}
        </Text>
      )}
    </Stack>
  );
}

export default function App() {
  return (
    <Boot>
      <AppProvider
        render={(_ctx, overlays, close) => (
          <>
            <Shell />
            <ErrorBoundary quiet onReset={() => close('player')} resetKey={JSON.stringify(overlays.player ?? null)}>
              <PlayerDrawer target={overlays.player} onClose={() => close('player')} />
            </ErrorBoundary>
            <ErrorBoundary quiet onReset={() => close('tournament')} resetKey={String(overlays.tournament ?? '')}>
              <TournamentDrawer tournamentId={overlays.tournament} onClose={() => close('tournament')} />
            </ErrorBoundary>
            <ErrorBoundary quiet onReset={() => close('importIntent')} resetKey={JSON.stringify(overlays.importIntent ?? null)}>
              <ImportModal intent={overlays.importIntent} onClose={() => close('importIntent')} />
            </ErrorBoundary>
            <ErrorBoundary quiet>
              <WhatsNew />
            </ErrorBoundary>
          </>
        )}
      />
    </Boot>
  );
}
