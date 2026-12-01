// src/renderer/pages/GraphicsPage.tsx
//
// Every graphic in one tab: Upcoming event, Top 8 (matchups and results) and
// Leaderboards. Each part keeps its state while you switch between them.
import { useEffect, useState } from 'react';
import { SegmentedControl } from '@mantine/core';
import { PageHeader } from '../components/ui';
import { useApp } from '../lib/app-context';
import Top8Graphics from '../studio/Top8Graphics';
import LeaderboardsPage from './LeaderboardsPage';
import UpcomingPage from './UpcomingPage';
import WeekendPage from './WeekendPage';
import CropPreview from '../studio/CropPreview';
import RoadPage from './RoadPage';
import RankingsGraphicPage from './RankingsGraphicPage';
import EventPackPage from './EventPackPage';
import PreviewPage from './PreviewPage';

export type GraphicsSection = 'upcoming' | 'weekend' | 'top8' | 'pack' | 'leaderboard' | 'road' | 'preview' | 'rankings' | 'crops';

const SUBTITLE: Record<GraphicsSection, string> = {
  weekend: 'Every tournament this weekend on one graphic: big events as featured cards, smaller ones underneath. Each loads like an Upcoming event.',
  upcoming: "Paste a start.gg link. The app sorts the games you track, finds the tour stops and logos, and you add the stream schedule in the venue's time.",
  top8: 'Pick the event: the Top 8 fills itself from start.gg. Swap anyone, add characters (a team or a secondary), pick a theme and save.',
  pack: "Every game of a tournament at once: tick the Matchups, Results and Champion graphics you want and save them all with one button. They're drawn exactly as the Top 8 tab would draw them.",
  leaderboard: 'Your circuit standings and qualifier spots as graphics, in AFGC or tour themes and layouts. Characters you add are saved to the players.',
  road: "A tour's deciding event: who's still fighting for a Finals spot and what each player needs there. Work it out from the points and registrations, then change any words.",
  preview: "Before a tour event: the top entrants by world rating who haven't qualified yet, who already has a spot, and how many are left.",
  rankings: "A game's world (or one region's) top 10 or 20 from the app's ratings, with who moved since last month.",
  crops: 'How character art lands in the graphics: place each face once in Face mode, then check whole graphics in In graphics.',
};

function remembered(): GraphicsSection {
  try {
    const v = localStorage.getItem('graphics.section');
    if (v === 'upcoming' || v === 'weekend' || v === 'top8' || v === 'pack' || v === 'leaderboard' || v === 'road' || v === 'preview' || v === 'rankings' || v === 'crops') return v;
  } catch {
    /* storage not available */
  }
  return 'top8';
}

export default function GraphicsPage({ initial }: { initial?: GraphicsSection }) {
  const app = useApp();
  const asked = (app.params?.section as GraphicsSection | undefined) || initial;
  const [section, setSection] = useState<GraphicsSection>(asked || remembered());
  const [mounted, setMounted] = useState<GraphicsSection[]>([asked || remembered()]);

  useEffect(() => {
    if (asked && asked !== section) pick(asked);
  }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (s: GraphicsSection) => {
    setSection(s);
    setMounted((m) => (m.includes(s) ? m : [...m, s]));
    try {
      localStorage.setItem('graphics.section', s);
    } catch {
      /* storage not available */
    }
  };

  const show = (s: GraphicsSection) => ({ display: section === s ? 'block' : 'none' });

  return (
    <div>
      <PageHeader title="Graphics" subtitle={SUBTITLE[section]}>
        <div>
          <SegmentedControl
            value={section}
            onChange={(v) => pick(v as GraphicsSection)}
            data={[
              { value: 'upcoming', label: 'Upcoming event' },
              { value: 'weekend', label: 'This weekend' },
              { value: 'top8', label: 'Top 8' },
              { value: 'pack', label: 'Whole event' },
              { value: 'leaderboard', label: 'Leaderboard' },
              { value: 'road', label: 'Road to…' },
              { value: 'preview', label: 'Qualifier preview' },
              { value: 'rankings', label: 'Rankings' },
              { value: 'crops', label: 'Crops' },
            ]}
          />
        </div>
      </PageHeader>
      {mounted.includes('upcoming') && (
        <div style={show('upcoming')}>
          <UpcomingPage embedded />
        </div>
      )}
      {mounted.includes('weekend') && (
        <div style={show('weekend')}>
          <WeekendPage />
        </div>
      )}
      {mounted.includes('top8') && (
        <div style={show('top8')}>
          <Top8Graphics />
        </div>
      )}
      {mounted.includes('leaderboard') && (
        <div style={show('leaderboard')}>
          <LeaderboardsPage embedded />
        </div>
      )}
      {mounted.includes('pack') && (
        <div style={show('pack')}>
          <EventPackPage />
        </div>
      )}
      {mounted.includes('preview') && (
        <div style={show('preview')}>
          <PreviewPage />
        </div>
      )}
      {mounted.includes('rankings') && (
        <div style={show('rankings')}>
          <RankingsGraphicPage />
        </div>
      )}
      {mounted.includes('road') && (
        <div style={show('road')}>
          <RoadPage />
        </div>
      )}
      {mounted.includes('crops') && (
        <div style={show('crops')}>
          <CropPreview />
        </div>
      )}
    </div>
  );
}
