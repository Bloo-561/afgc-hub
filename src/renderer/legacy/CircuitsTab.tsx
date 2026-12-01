// @ts-nocheck — kept from the previous version; typed checks are relaxed for these screens.
// src/components/CircuitsTab.tsx
import { tourRegion } from '../lib/regions';
import React, { useState, useEffect, useMemo } from 'react';
import { Button, Menu, SegmentedControl } from '@mantine/core';
import { IconCheck, IconChevronDown, IconChevronUp, IconCopy, IconDownload, IconPencil, IconPlus, IconRefresh, IconTrophy, IconX } from '@tabler/icons-react';
import { Card } from './Card';
import { colors, spacing, borderRadius, fontSize, display } from './styles';
import { PageHeader } from '../components/ui';
import { useApp } from '../lib/app-context';
import { countryCode } from '../lib/countries';
import { CircuitDialog } from './CircuitDialog';
import { CircuitPointsDialog } from './CircuitPointsDialog';
import { CircuitAddEventDialog } from './CircuitAddEventDialog';
import { CircuitAddCustomEventDialog } from './CircuitAddCustomEventDialog';
import { CircuitEditGamesDialog } from './CircuitEditGamesDialog';
import { CircuitExportDialog } from './CircuitExportDialog';
import { CircuitRegionRulesDialog } from './CircuitRegionRulesDialog';
import CircuitQualify from './CircuitQualify';
import CircuitTransfers from './CircuitTransfers';

interface Circuit {
  id: number;
  name: string;
  start_date?: number;
  end_date?: number;
  has_points: number;
  display_order: number;
  archived: number;
  exclude_auto_qualified_from_points: number;
  pin_auto_qualified_to_top: number;
  qualification_limit?: number;
  regional_leaders?: number;
  /** Region filters, rules and regional leaders show (and count) only on tours that use them. */
  uses_regions?: number;
}

interface CircuitGame {
  game_id: number;
  name: string;
  display_order: number;
}

interface CircuitTournament {
  event_id: number;
  tier_name: string;
  region: string;
  event_name: string;
  tournament_name: string;
  start_at: number;
  end_at?: number;
}

const REGION_ORDER = ['Asia', 'Oceania', 'Europe', 'North America', 'South America', 'Middle East', 'Africa', 'Unassigned'];


const getOrdinalSuffix = (n: number): string => {
  if (n === 11 || n === 12 || n === 13) return 'th';
  const lastDigit = n % 10;
  if (lastDigit === 1) return 'st';
  if (lastDigit === 2) return 'nd';
  if (lastDigit === 3) return 'rd';
  return 'th';
};

type TabType = 'events' | 'leaderboard' | 'analysis' | 'howto';

function EventEditDialog({ 
  isOpen, onClose, event, circuitId, tiers, regions, onSaved, showRegion = true 
}: { 
  isOpen: boolean; onClose: () => void; event: any; circuitId: number; 
  tiers: string[]; regions: string[]; onSaved: () => void; showRegion?: boolean;
}) {
  const [tierName, setTierName] = useState('');
  const [region, setRegion] = useState('');
  const [newRegion, setNewRegion] = useState('');
  const [showNewRegion, setShowNewRegion] = useState(false);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState({ type: 'idle', message: '' });

  useEffect(() => {
    if (event && isOpen) {
      setTierName(event.tier_name || '');
      setRegion(event.region || '');
    }
  }, [event, isOpen]);

  const handleSave = async () => {
    if (!tierName) {
      setStatus({ type: 'error', message: 'Please select a tier' });
      return;
    }
    setLoading(true);
    setStatus({ type: 'loading', message: 'Saving…' });
    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.editEvent({
        circuit_id: circuitId,
        event_id: event.event_id,
        tier_name: tierName,
        region: region || undefined,
      });
      if (result.success) {
        setStatus({ type: 'success', message: 'Event updated' });
        setTimeout(() => { onSaved(); onClose(); }, 1000);
      } else {
        setStatus({ type: 'error', message: `${result.message}` });
      }
    } catch (err) {
      setStatus({ type: 'error', message: `Error: ${err.message}` });
    } finally { setLoading(false); }
  };

  if (!isOpen) return null;

  return (
    <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
      backgroundColor: colors.overlay, backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center',
      justifyContent: 'center', zIndex: 180, padding: spacing.lg }}>
      <div style={{ backgroundColor: colors.surface, borderRadius: borderRadius.lg,
        maxWidth: '500px', width: '100%', padding: spacing.lg,
        border: `1px solid ${colors.border}`, boxShadow: '0 24px 64px rgba(0, 0, 0, 0.5)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md }}>
          <h3 style={{ color: colors.text, margin: 0, fontSize: fontSize.xl }}>Edit event</h3>
          <button className="legacy-icon-btn" aria-label="Close" style={{ background: 'none', border: 'none', color: colors.textDim, fontSize: fontSize.xl, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '4px', borderRadius: borderRadius.sm }} onClick={onClose}><IconX size={18} stroke={1.8} /></button>
        </div>
        <div style={{ marginBottom: spacing.md }}>
          <div style={{ color: colors.textDim, fontSize: fontSize.xs, marginBottom: '4px' }}>Event</div>
          <div style={{ color: colors.text, fontSize: fontSize.sm }}>{event?.event_name}</div>
          <div style={{ color: colors.textDim, fontSize: fontSize.xs }}>{event?.tournament_name}</div>
        </div>
        {status.message && (
          <div style={{ padding: spacing.sm, borderRadius: borderRadius.md, marginBottom: spacing.md,
            backgroundColor: status.type === 'error' ? colors.dangerSoft : status.type === 'success' ? colors.mintSoft : colors.azureSoft,
            color: status.type === 'error' ? colors.error : status.type === 'success' ? colors.mint : colors.azureText,
            border: `1px solid ${status.type === 'error' ? colors.dangerLine : status.type === 'success' ? colors.mintLine : colors.azureLine}` }}>
            {status.message}
          </div>
        )}
        <div style={{ marginBottom: spacing.md }}>
          <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>Tier</label>
          <select style={{ width: '100%', padding: '10px 12px', backgroundColor: colors.background, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.md, fontSize: fontSize.sm, outline: 'none' }} value={tierName} onChange={(e) => setTierName(e.target.value)}>
            {tiers.map((t) => (<option key={t} value={t}>{t}</option>))}
          </select>
        </div>
        {showRegion && (
        <div style={{ marginBottom: spacing.md }}>
          <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>Region</label>
          {!showNewRegion ? (
            <div style={{ display: 'flex', gap: spacing.sm }}>
              <select style={{ flex: 1, padding: '10px 12px', backgroundColor: colors.background, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.md, fontSize: fontSize.sm, outline: 'none' }} value={region} onChange={(e) => setRegion(e.target.value)}>
                <option value="">None</option>
                {regions.map((r) => (<option key={r} value={r}>{r}</option>))}
              </select>
              <button style={{ padding: '10px 16px', backgroundColor: colors.surfaceLight, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.md, cursor: 'pointer', fontSize: fontSize.sm, display: 'flex', alignItems: 'center' }} onClick={() => setShowNewRegion(true)}><IconPlus size={16} stroke={2} /></button>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: spacing.sm }}>
              <input style={{ flex: 1, padding: '10px 12px', backgroundColor: colors.background, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.md, fontSize: fontSize.sm, outline: 'none' }} type="text" placeholder="New region name" value={newRegion} onChange={(e) => setNewRegion(e.target.value)} />
              <button style={{ padding: '10px 16px', backgroundColor: colors.surfaceLight, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.md, cursor: 'pointer', fontSize: fontSize.sm }} onClick={async () => {
                if (!newRegion.trim()) return;
                try { // @ts-ignore
                  await window.electronAPI.circuit.addRegion(newRegion.trim()); setRegion(newRegion.trim()); setNewRegion(''); setShowNewRegion(false); onSaved();
                } catch (err) { setStatus({ type: 'error', message: `${err.message}` }); }
              }}>Add</button>
              <button style={{ padding: '10px 16px', backgroundColor: colors.surfaceLight, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.md, cursor: 'pointer', fontSize: fontSize.sm }} onClick={() => setShowNewRegion(false)}>Cancel</button>
            </div>
          )}
        </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: spacing.md }}>
          <button style={{ padding: '10px 24px', backgroundColor: colors.surfaceLight, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.md, cursor: 'pointer', fontSize: fontSize.sm }} onClick={onClose}>Cancel</button>
          <button style={{ padding: '10px 24px', backgroundColor: colors.primary, color: colors.textBright, border: 'none', borderRadius: borderRadius.md, cursor: loading ? 'default' : 'pointer', fontSize: fontSize.sm, fontWeight: 600, opacity: loading ? 0.6 : 1 }} onClick={handleSave} disabled={loading}>{loading ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </div>
  );
}

export default function CircuitsTab() {
  const app = useApp();
  const [circuits, setCircuits] = useState<Circuit[]>([]);
  const [selectedCircuit, setSelectedCircuit] = useState<Circuit | null>(null);
  const [circuitGames, setCircuitGames] = useState<CircuitGame[]>([]);
  const [circuitTournaments, setCircuitTournaments] = useState<CircuitTournament[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState({ type: 'idle', message: 'Loading circuits…' });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [pointsDialogOpen, setPointsDialogOpen] = useState(false);
  const [regionRulesDialogOpen, setRegionRulesDialogOpen] = useState(false);
  const [addEventDialogOpen, setAddEventDialogOpen] = useState(false);
  const [customEventDialogOpen, setCustomEventDialogOpen] = useState(false);
  const [editGamesDialogOpen, setEditGamesDialogOpen] = useState(false);
  const [editEventDialogOpen, setEditEventDialogOpen] = useState(false);
  const [selectedEventForEdit, setSelectedEventForEdit] = useState<any>(null);
  const [separateAutoQualified, setSeparateAutoQualified] = useState(false);
  const [regions, setRegions] = useState<string[]>([]);
  const [qualificationLimit, setQualificationLimit] = useState<number>(8);
  const [qualificationLimitInput, setQualificationLimitInput] = useState<number>(8);
  const [expandedPlayer, setExpandedPlayer] = useState<string | null>(null);
  const [tiers, setTiers] = useState<string[]>([]);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);

  // ── Global filters ──
  const [selectedRegion, setSelectedRegion] = useState<string>('all');
  const [selectedWhen, setSelectedWhen] = useState<'all' | 'live' | 'upcoming' | 'past'>('all');
  const [selectedTierTab, setSelectedTierTab] = useState<string>('all');

  // ── Tab ──
  const [activeTab, setActiveTab] = useState<TabType>('events');

  // ── Leaderboard/Analysis state ──
  const [leaderboardData, setLeaderboardData] = useState<any[]>([]);
  const [leaderboardRegion, setLeaderboardRegion] = useState<string | null>(null);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);

  // ── Qualification odds (simulated from registrations, travel history and ratings) ──
  const [oddsData, setOddsData] = useState<any | null>(null);
  const [oddsLoading, setOddsLoading] = useState(false);
  const [oddsFailed, setOddsFailed] = useState(false);

  const [pointsConfig, setPointsConfig] = useState<any[]>([]);
  const [regionRules, setRegionRules] = useState<any[]>([]);

  useEffect(() => { loadCircuits(); loadRegions(); loadLogos(); }, []);

  useEffect(() => {
    if (selectedCircuit) {
      setSeparateAutoQualified(selectedCircuit.exclude_auto_qualified_from_points === 1);
      const saved = localStorage.getItem(`circuit_qual_limit_${selectedCircuit.id}`);
      if (saved) { const val = parseInt(saved); setQualificationLimitInput(val); setQualificationLimit(val); }
      else if (selectedCircuit.qualification_limit) { setQualificationLimitInput(selectedCircuit.qualification_limit); setQualificationLimit(selectedCircuit.qualification_limit); }
      loadTiers(selectedCircuit.id);
    }
  }, [selectedCircuit]);

  // Reset everything when switching circuits
  useEffect(() => {
    setSelectedTierTab('all');
    setSelectedRegion('all');
    setActiveTab('events');
    setLeaderboardData([]);
    setLeaderboardRegion(null);
    setExpandedPlayer(null);
  }, [selectedCircuit?.id]);

  // Clear leaderboard cache when region changes
  useEffect(() => {
    setLeaderboardData([]);
    setLeaderboardRegion(null);
  }, [selectedRegion]);

  // Auto-load leaderboard when switching to Leaderboard/Analysis tabs
  useEffect(() => {
    if (
      activeTab !== 'events' &&
      selectedCircuit &&
      !leaderboardLoading &&
      leaderboardRegion !== selectedRegion
    ) {
      loadLeaderboardData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, selectedRegion, selectedCircuit?.id]);

  const [refreshing, setRefreshing] = useState(false);

  // ── Character teams (up to 4 per player, first = main) ──
  const [charNames, setCharNames] = useState<string[]>([]);
  const [teams, setTeams] = useState<Record<string, string[]>>({});
  const teamGame = circuitGames[0];
  useEffect(() => {
    setTeams({});
    if (!teamGame?.name) { setCharNames([]); return; }
    // @ts-ignore
    window.electronAPI.circuit.characterNames(teamGame.name).then((n: string[]) => setCharNames((n || []).slice().sort((a, b) => a.localeCompare(b)))).catch(() => setCharNames([]));
  }, [teamGame?.game_id]);
  useEffect(() => {
    if (!expandedPlayer || !teamGame || teams[expandedPlayer]) return;
    // @ts-ignore
    window.electronAPI.circuit.getPlayerTeam(expandedPlayer, teamGame.game_id).then((t: string[]) => setTeams((cur) => ({ ...cur, [expandedPlayer]: t || [] }))).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandedPlayer, teamGame?.game_id]);
  const saveTeamSlot = async (player: any, slot: number, value: string) => {
    if (!teamGame) return;
    const cur = [...(teams[player.discriminator] || [])];
    while (cur.length < 4) cur.push('');
    cur[slot] = value;
    const list = cur.filter(Boolean);
    setTeams((t) => ({ ...t, [player.discriminator]: list }));
    try {
      // @ts-ignore
      await window.electronAPI.circuit.setPlayerTeam(player.discriminator, teamGame.game_id, list);
      // @ts-ignore
      if (list[0]) await window.electronAPI.player.saveCharacter(player.discriminator, teamGame.game_id, list[0]);
      setStatus({ type: 'success', message: `Saved ${player.gamertag}'s characters` });
    } catch (err: any) {
      setStatus({ type: 'error', message: `Could not save characters: ${err?.message || err}` });
    }
  };
  const refreshJobRef = React.useRef<number | string | null>(null);
  const pendingWriteRef = React.useRef(false);
  const [writingGraphics, setWritingGraphics] = useState(false);
  const writeGraphicFiles = async () => {
    if (!selectedCircuit) return;
    pendingWriteRef.current = false;
    try {
      // @ts-ignore
      const r = await window.electronAPI.circuit.writeGraphics(selectedCircuit.id);
      if (r?.success && r.warning) setStatus({ type: 'error', message: r.warning });
      else if (r?.success) setStatus({ type: 'success', message: `Graphic files updated: ${r.files.join(', ')}. In Affinity, Refresh then Generate.` });
      else setStatus({ type: 'error', message: `Could not write graphic files: ${r?.message || 'unknown error'}` });
    } catch (err: any) {
      setStatus({ type: 'error', message: `Could not write graphic files: ${err?.message || err}` });
    } finally {
      setWritingGraphics(false);
    }
  };
  // Pull the latest results first, then write the files.
  const updateGraphicFiles = async () => {
    setWritingGraphics(true);
    pendingWriteRef.current = true;
    await refreshResults();
  };
  const refreshResults = async () => {
    if (!selectedCircuit) return;
    setRefreshing(true);
    try {
      // @ts-ignore
      const r = await window.afgc.invoke('importer:refreshCircuit', selectedCircuit.id);
      if (!r?.jobId) {
        setRefreshing(false);
        if (pendingWriteRef.current) { await writeGraphicFiles(); return; }
        setStatus({ type: 'success', message: 'Results are up to date.' });
        return;
      }
      refreshJobRef.current = r.jobId;
      setStatus({ type: 'loading', message: `Updating results for ${r.events} event${r.events === 1 ? '' : 's'} at ${r.tournaments} tournament${r.tournaments === 1 ? '' : 's'} from start.gg…` });
    } catch (err: any) {
      setRefreshing(false);
      setStatus({ type: 'error', message: `Could not update: ${err?.message || err}` });
      if (pendingWriteRef.current) await writeGraphicFiles();
    }
  };

  // Opening a circuit pulls any started-but-unfinished tour events once per
  // app session, so points stay current without having to remember the button.
  const autoRefreshed = React.useRef<Set<number>>(new Set());
  useEffect(() => {
    if (!selectedCircuit || autoRefreshed.current.has(selectedCircuit.id)) return;
    autoRefreshed.current.add(selectedCircuit.id);
    refreshResults();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCircuit?.id]);

  // When an import finishes (this button or anywhere else), reload the points.
  useEffect(() => {
    // @ts-ignore
    const off = window.afgc.on('data:changed', (payload: any) => {
      const scope: string[] = payload?.scope || [];
      if (!scope.includes('circuits') && !scope.includes('all')) return;
      setRefreshing(false);
      if (!selectedCircuit) return;
      setLeaderboardRegion(null);
      if (activeTab !== 'events') loadLeaderboardData();
      if (activeTab === 'analysis') loadOdds(true); else setOddsData(null);
      const mine = refreshJobRef.current;
      refreshJobRef.current = null;
      if (pendingWriteRef.current) { writeGraphicFiles(); return; }
      if (mine == null) return;
      // @ts-ignore
      window.afgc.invoke('jobs:list').then((list: any[]) => {
        const job = (list || []).find((j) => j.id === mine);
        if (job?.status === 'failed') setStatus({ type: 'error', message: `Update failed: ${job.error || job.message}` });
        else if (job?.status === 'cancelled') setStatus({ type: 'idle', message: 'Update cancelled.' });
        else setStatus({ type: 'success', message: 'Results updated. Points are current.' });
      }).catch(() => setStatus({ type: 'success', message: 'Results updated.' }));
    });
    return () => { try { off?.(); } catch { /* ignore */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCircuit?.id, activeTab]);

  const [summaryCopied, setSummaryCopied] = useState(false);
  const [checking, setChecking] = useState(false);
  const [mathReport, setMathReport] = useState<{ ok: boolean; passed: number; problems: string[]; report: string } | null>(null);
  const loadOdds = async (force = false) => {
    if (!selectedCircuit) return;
    setOddsLoading(true);
    setOddsFailed(false);
    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.getQualificationOdds(selectedCircuit.id, qualificationLimit, force);
      setOddsData(result || null);
      setOddsFailed(!result);
    } catch {
      setOddsFailed(true);
    } finally {
      setOddsLoading(false);
    }
  };

  useEffect(() => { setOddsData(null); }, [selectedCircuit?.id]);

  useEffect(() => {
    if (activeTab === 'analysis' && selectedCircuit && !oddsLoading && (!oddsData || oddsData.slots !== qualificationLimit)) loadOdds();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, selectedCircuit?.id, qualificationLimit]);

  const loadLeaderboardData = async () => {
    if (!selectedCircuit) return;
    setLeaderboardLoading(true);
    setStatus({ type: 'loading', message: `Loading ${activeTab}...` });
    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.getLeaderboard(
        selectedCircuit.id,
        undefined,
        selectedRegion === 'all' ? undefined : selectedRegion
      );
      setLeaderboardData(result || []);
      setLeaderboardRegion(selectedRegion);
      setStatus({ 
        type: 'success', 
        message: `Loaded ${result?.length || 0} players${selectedRegion !== 'all' ? ` from ${tourRegion(selectedRegion)}` : ''}` 
      });
    } catch (err) {
      setStatus({ type: 'error', message: `Error loading: ${err.message}` });
      setLeaderboardData([]);
    } finally {
      setLeaderboardLoading(false);
    }
  };

  const handleQualificationLimitChange = async (value: number) => {
    const newLimit = Math.max(1, value);
    setQualificationLimitInput(newLimit); setQualificationLimit(newLimit);
    if (selectedCircuit) {
      localStorage.setItem(`circuit_qual_limit_${selectedCircuit.id}`, String(newLimit));
      try {
        // @ts-ignore
        await window.electronAPI.circuit.updateSetting(selectedCircuit.id, 'qualification_limit', newLimit);
        setStatus({ type: 'success', message: `Qualification limit set to ${newLimit}` });
        setTimeout(() => setStatus({ type: 'idle', message: '' }), 2000);
      } catch (err) { setStatus({ type: 'error', message: `Error saving: ${err.message}` }); }
    }
  };

  const loadRegions = async () => {
    try { // @ts-ignore
      const result = await window.electronAPI.circuit.getRegions(); if (result) setRegions(result);
    } catch (err) { console.error('Error loading regions:', err); }
  };

  const loadTiers = async (circuitId: number) => {
    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.getTiers(circuitId);
      if (result) setTiers(result);
      // @ts-ignore
      const pc = await window.electronAPI.circuit.getPointsConfig(circuitId);
      setPointsConfig(pc || []);
      // @ts-ignore
      const rr = await window.electronAPI.circuit.getRegionRules(circuitId);
      setRegionRules(rr || []);
    } catch (err) { console.error('Error loading tiers:', err); }
  };

  const loadCircuits = async () => {
    setLoading(true); setStatus({ type: 'loading', message: 'Loading circuits…' });
    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.getCircuits();
      if (result && result.length > 0) {
        setCircuits(result); setSelectedCircuit(result[0]);
        setStatus({ type: 'success', message: `Loaded ${result.length} circuits` });
        if (result[0]) loadCircuitDetails(result[0].id);
      } else { setCircuits([]); setStatus({ type: 'info', message: 'No circuits found. Create a circuit to get started' }); }
    } catch (err) { setStatus({ type: 'error', message: `Error loading circuits: ${err.message}` }); }
    finally { setLoading(false); }
  };

  const loadCircuitDetails = async (circuitId: number) => {
    try {
      // @ts-ignore
      const games = await window.electronAPI.circuit.getCircuitGames(circuitId); if (games) setCircuitGames(games);
      // @ts-ignore
      const tournaments = await window.electronAPI.circuit.getCircuitTournaments(circuitId); if (tournaments) setCircuitTournaments(tournaments);
    } catch (err) { console.error('Error loading circuit details:', err); }
  };

  const selectCircuit = (circuit: Circuit) => { setSelectedCircuit(circuit); loadCircuitDetails(circuit.id); setLogoMenu(false); };

  // ── Circuit logos (saved in Assets\pro tour logos; graphics use them as the tour logo) ──
  const [logos, setLogos] = useState<Record<number, string>>({});
  const [logoMenu, setLogoMenu] = useState(false);
  const [logoLink, setLogoLink] = useState('');
  const [logoBusy, setLogoBusy] = useState(false);
  const loadLogos = async () => {
    try { // @ts-ignore
      setLogos((await window.electronAPI.circuit.logos()) || {});
    } catch { /* no logos */ }
  };
  const importLogo = async (from: 'file' | 'clipboard' | 'url') => {
    if (!selectedCircuit) return;
    if (from === 'url' && !logoLink.trim()) { setStatus({ type: 'error', message: 'Paste a link to the logo first.' }); return; }
    setLogoBusy(true);
    try { // @ts-ignore
      const r = await window.electronAPI.circuit.importLogo(selectedCircuit.id, from, logoLink.trim());
      if (r?.success) {
        setLogos((prev) => ({ ...prev, [selectedCircuit.id]: r.url }));
        setLogoLink(''); setLogoMenu(false);
        setStatus({ type: 'success', message: 'Logo saved. Top 8 and leaderboard graphics for this circuit now use it.' });
      } else if (!r?.canceled) setStatus({ type: 'error', message: r?.message || 'Could not save the logo' });
    } catch (err: any) { setStatus({ type: 'error', message: `Could not save the logo: ${err.message}` }); }
    finally { setLogoBusy(false); }
  };
  const removeLogo = async () => {
    if (!selectedCircuit) return;
    // @ts-ignore
    await window.electronAPI.circuit.removeLogo(selectedCircuit.id);
    setLogoMenu(false);
    await loadLogos();
  };

  const formatDate = (timestamp?: number) => {
    if (!timestamp) return 'TBA';
    return new Date(timestamp * 1000).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  };

  const getStatusBadge = (circuit: Circuit) => {
    if (circuit.archived) return <span style={badgeStyles.archived}>Archived</span>;
    const now = Math.floor(Date.now() / 1000);
    if (circuit.end_date && circuit.end_date < now) return <span style={badgeStyles.ended}>Ended</span>;
    if (circuit.start_date && circuit.start_date <= now) return <span style={badgeStyles.active}>Active</span>;
    return <span style={badgeStyles.upcoming}>Upcoming</span>;
  };

  const badgeBase = { padding: '1px 8px', borderRadius: '4px', fontSize: '12px', fontWeight: 600, lineHeight: '18px', whiteSpace: 'nowrap' as const };
  const badgeStyles = {
    active: { ...badgeBase, backgroundColor: colors.mintSoft, color: colors.mint },
    upcoming: { ...badgeBase, backgroundColor: colors.azureSoft, color: colors.azureText },
    ended: { ...badgeBase, backgroundColor: colors.surfaceLight, color: colors.textDim },
    archived: { ...badgeBase, backgroundColor: 'transparent', color: colors.textFaint, border: `1px solid ${colors.border}` },
  };

  // ── Filter events (region + tier) ──
  const usesRegions = Number(selectedCircuit?.uses_regions || 0) > 0;
  const nowSec = Math.floor(Date.now() / 1000);
  const whenOf = (t: CircuitTournament): 'live' | 'upcoming' | 'past' => {
    const start = Number(t.start_at) || 0;
    const end = Number(t.end_at) || start + 3 * 86400;
    if (start > nowSec) return 'upcoming';
    if (end + 12 * 3600 >= nowSec) return 'live';
    return 'past';
  };
  const filteredTournaments = circuitTournaments.filter(t => {
    if (selectedTierTab !== 'all' && (t.tier_name || 'None') !== selectedTierTab) return false;
    if (usesRegions && selectedRegion !== 'all' && (t.region || 'Unassigned') !== selectedRegion) return false;
    if (selectedWhen !== 'all' && whenOf(t) !== selectedWhen) return false;
    return true;
  });
  // Events grouped by time: live now, then upcoming (soonest first), then past (latest first).
  const timeGroups = useMemo(() => {
    const live = filteredTournaments.filter((t) => whenOf(t) === 'live').sort((a, b) => a.start_at - b.start_at);
    const upcoming = filteredTournaments.filter((t) => whenOf(t) === 'upcoming').sort((a, b) => a.start_at - b.start_at);
    const past = filteredTournaments.filter((t) => whenOf(t) === 'past').sort((a, b) => b.start_at - a.start_at);
    return [
      { key: 'live', label: 'Live now', events: live },
      { key: 'upcoming', label: 'Upcoming', events: upcoming },
      { key: 'past', label: 'Past', events: past },
    ].filter((g) => g.events.length > 0);
  }, [filteredTournaments]); // eslint-disable-line react-hooks/exhaustive-deps
  const whenCounts: Record<string, number> = { all: circuitTournaments.length, live: 0, upcoming: 0, past: 0 };
  for (const t of circuitTournaments) whenCounts[whenOf(t)]++;


  // Tier chips
  const tierNames = Array.from(new Set(circuitTournaments.map(t => t.tier_name).filter(Boolean))).sort();
  const tierCounts: { [tier: string]: number } = {};
  for (const t of circuitTournaments) {
    const key = t.tier_name || 'None';
    tierCounts[key] = (tierCounts[key] || 0) + 1;
  }

  // Region chips
  const regionNames = Array.from(new Set(circuitTournaments.map(t => t.region).filter(Boolean))).sort();
  const regionCounts: { [region: string]: number } = { all: circuitTournaments.length };
  for (const t of circuitTournaments) {
    const key = t.region || 'Unassigned';
    regionCounts[key] = (regionCounts[key] || 0) + 1;
  }

  // ── Shared bits of the new look ──
  const thStyle = (align: 'left' | 'center' | 'right' = 'left'): React.CSSProperties => ({
    textAlign: align,
    padding: '8px 10px',
    borderBottom: `1px solid ${colors.border}`,
    color: colors.textFaint,
    fontSize: '12px',
    fontWeight: 500,
    position: 'sticky',
    top: 0,
    backgroundColor: colors.surface,
    zIndex: 1,
    whiteSpace: 'nowrap',
  });
  const tdStyle: React.CSSProperties = { padding: '8px 10px', borderBottom: `1px solid ${colors.borderLight}`, verticalAlign: 'middle' };
  const numStyle: React.CSSProperties = { ...display, fontVariantNumeric: 'tabular-nums', fontWeight: 650 };

  const rankCell = (player: any) =>
    player.autoQualified ? (
      <span title="Auto-qualified" style={{ display: 'inline-flex', color: colors.gold }}>
        <IconTrophy size={18} stroke={1.8} />
      </span>
    ) : (
      <span className="rank-num" data-medal={player.rank <= 3 ? player.rank : undefined} style={{ fontSize: player.rank <= 3 ? '22px' : '18px' }}>
        {player.rank}
      </span>
    );

  const playerCell = (player: any) => {
    const code = countryCode(player.country);
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <span className="player-tag">
          {player.prefix ? <span className="player-prefix">{player.prefix} </span> : null}
          {player.gamertag}
        </span>
        {code ? (
          <span className="country-chip" title={player.country}>{code}</span>
        ) : player.country ? (
          <span style={{ color: colors.textFaint, fontSize: fontSize.xs }}>{player.country}</span>
        ) : null}
        {player.autoQualified && (
          <span style={{ padding: '0 6px', backgroundColor: colors.goldSoft, color: colors.gold, borderRadius: borderRadius.sm, fontSize: '11px', fontWeight: 600, lineHeight: '18px' }}>
            Qualified
          </span>
        )}
        {usesRegions && player.regionalLeader && (
          <span title={`Best ${tourRegion(player.mainRegion) || 'regional'} player outside the global top ${qualificationLimit}: qualifies as regional point leader if the tour ended today`} style={{ padding: '0 6px', backgroundColor: colors.azureSoft, color: colors.azureText, border: `1px solid ${colors.azureLine}`, borderRadius: borderRadius.sm, fontSize: '11px', fontWeight: 600, lineHeight: '16px' }}>
            {tourRegion(player.mainRegion) ? `${tourRegion(player.mainRegion)} lead` : 'Region lead'}
          </span>
        )}
      </span>
    );
  };

  const chevron = (open: boolean) => (
    <span style={{ display: 'inline-flex', color: colors.textFaint }}>{open ? <IconChevronUp size={16} /> : <IconChevronDown size={16} />}</span>
  );

  const renderPointsBreakdown = (player: any) => {
    if (!player.tierBreakdown) return null;
    const tierNames = Object.keys(player.tierBreakdown);
    if (tierNames.length === 0) return null;
    const droppedByRegion = player.droppedByRegion || [];
    const cell: React.CSSProperties = { padding: '4px 8px' };
    const head: React.CSSProperties = { ...cell, color: colors.textFaint, fontWeight: 500 };
    const hasOutOfRegion = usesRegions && [...tierNames.flatMap((t) => player.tierBreakdown[t].events), ...(player.bestEvents || [])].some(
      (e: any) => e.region !== player.mainRegion
    );

    return (
      <div style={{ padding: spacing.sm, backgroundColor: colors.surface, borderRadius: borderRadius.md, border: `1px solid ${colors.borderLight}` }}>
        {usesRegions && <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', fontSize: fontSize.xs, color: colors.textDim }} onClick={(e) => e.stopPropagation()}>
          <span>Tour region</span>
          <select
            value={player.mainRegionSource === 'override' ? player.mainRegion : ''}
            onChange={async (e) => {
              // @ts-ignore
              await window.electronAPI.circuit.setPlayerRegion(player.discriminator, e.target.value || null);
              setStatus({ type: 'success', message: e.target.value ? `${player.gamertag} now counts toward ${e.target.value}` : `${player.gamertag} counts by country again` });
              setLeaderboardRegion(null);
              loadLeaderboardData();
              setOddsData(null);
            }}
            style={{ padding: '2px 6px', backgroundColor: colors.background, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: fontSize.xs }}
          >
            <option value="">From country ({player.mainRegionSource === 'override' ? 'off' : tourRegion(player.mainRegion)})</option>
            {['Asia', 'Oceania', 'Europe', 'North America', 'South America'].map((r) => <option key={r} value={r}>{tourRegion(r)}</option>)}
          </select>
          <span style={{ color: colors.textFaint }}>Used for regional leaders; flags still use the country.</span>
        </div>}
        {charNames.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', fontSize: fontSize.xs, color: colors.textDim, flexWrap: 'wrap' }} onClick={(e) => e.stopPropagation()}>
            <span>Characters</span>
            {[0, 1, 2, 3].map((i) => (
              <select
                key={i}
                value={(teams[player.discriminator] || [])[i] || ''}
                onChange={(e) => saveTeamSlot(player, i, e.target.value)}
                style={{ padding: '2px 6px', backgroundColor: colors.background, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: fontSize.xs, maxWidth: '150px' }}
                title={i === 0 ? 'Main character (used on leaderboards)' : `Team slot ${i + 1}`}
              >
                <option value="">{i === 0 ? 'Main…' : `Slot ${i + 1}…`}</option>
                {charNames.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            ))}
            <span style={{ color: colors.textFaint }}>First is the main. Team games like Marvel Tokon use all four.</span>
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: `auto repeat(${tierNames.length}, 1fr) 1fr`, gap: '2px 4px', fontSize: fontSize.xs }}>
          <div style={head}>Tier</div>
          {tierNames.map(tier => (<div key={tier} style={{ ...head, textAlign: 'center' }}>{tier}</div>))}
          <div style={{ ...head, textAlign: 'center' }}>Total</div>
          <div style={{ ...cell, color: colors.textDim }}>Events</div>
          {tierNames.map(tier => (<div key={`${tier}-count`} style={{ ...cell, color: colors.text, textAlign: 'center' }}>{player.tierBreakdown[tier].events.length} of {player.tierBreakdown[tier].bestLimit}</div>))}
          <div style={{ ...cell, color: colors.text, textAlign: 'center' }}>{player.eventCount}</div>
          <div style={{ ...cell, color: colors.textDim }}>Points</div>
          {tierNames.map(tier => (<div key={`${tier}-points`} style={{ ...cell, ...numStyle, color: colors.text, textAlign: 'center', fontSize: '14px' }}>{player.tierBreakdown[tier].total}</div>))}
          <div style={{ ...cell, ...numStyle, color: colors.textBright, textAlign: 'center', fontSize: '14px' }}>{player.totalPoints}</div>
          <div style={{ ...cell, color: colors.textDim }}>Best events</div>
          {tierNames.map(tier => (
            <div key={`${tier}-events`} style={{ ...cell, color: colors.textDim }}>
              {player.tierBreakdown[tier].events.map((e: any) => {
                const displayName = e.tournament_name || e.event_name || 'Unknown';
                const truncated = displayName.length > 25 ? `${displayName.substring(0, 25)}…` : displayName;
                const isOut = e.region !== player.mainRegion;
                return (
                  <div key={e.event_id} title={`${displayName}\nEvent: ${e.event_name || '—'}\nRegion: ${e.region || '—'}`}
                       style={{ borderBottom: `1px solid ${colors.borderLight}`, padding: '3px 0', color: isOut ? colors.gold : undefined }}>
                    {truncated} <span style={{ color: colors.textFaint }}>({e.points})</span>{isOut && ' *'}
                  </div>
                );
              })}
            </div>
          ))}
          <div style={{ ...cell, color: colors.textDim }}>
            {player.bestEvents?.slice(0, 3).map((e: any) => {
              const displayName = e.tournament_name || e.event_name || 'Unknown';
              const truncated = displayName.length > 25 ? `${displayName.substring(0, 25)}…` : displayName;
              const isOut = e.region !== player.mainRegion;
              return (
                <div key={e.event_id} title={`${displayName}\nEvent: ${e.event_name || '—'}\nRegion: ${e.region || '—'}`}
                     style={{ borderBottom: `1px solid ${colors.borderLight}`, padding: '3px 0', color: isOut ? colors.gold : undefined }}>
                  {truncated} <span style={{ color: colors.textFaint }}>({e.points})</span>{isOut && ' *'}
                </div>
              );
            })}
          </div>
        </div>
        {hasOutOfRegion && (
          <div style={{ color: colors.textFaint, fontSize: '11px', padding: '6px 8px 0' }}>
            <span style={{ color: colors.gold }}>*</span> outside their main region ({tourRegion(player.mainRegion) || 'unknown'})
          </div>
        )}

        {usesRegions && droppedByRegion.length > 0 && (
          <div style={{ marginTop: spacing.sm, padding: spacing.sm, backgroundColor: colors.dangerSoft, borderRadius: borderRadius.sm, border: `1px solid ${colors.dangerLine}` }}>
            <div style={{ color: colors.error, fontWeight: 600, fontSize: fontSize.xs, marginBottom: '4px' }}>Dropped by a region cap ({droppedByRegion.length})</div>
            {droppedByRegion.map((e: any, i: number) => {
              const displayName = e.tournament_name || e.event_name || 'Unknown';
              return (
                <div key={i} style={{ color: colors.textDim, fontSize: fontSize.xs, padding: '2px 0' }}>{displayName} ({e.points}): {e.dropped_reason}</div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  // ── Render: Events tab ──
  const renderEventsTab = () => (
    <div>
      {/* Events list */}
      <div style={{ maxHeight: '640px', overflow: 'auto' }}>
        {filteredTournaments.length === 0 ? (
          <div style={{ color: colors.textDim, fontSize: fontSize.sm, textAlign: 'center', padding: spacing.xl }}>
            {circuitTournaments.length === 0
              ? 'No events in this circuit yet. Use Add event to bring in tournaments you have imported.'
              : 'No events match these filters.'}
          </div>
        ) : (
          timeGroups.map(({ key, label, events }) => (
            <div key={key} style={{ marginBottom: spacing.md }}>
              <div style={{
                display: 'flex', alignItems: 'baseline', gap: spacing.sm,
                padding: '6px 2px', borderBottom: `1px solid ${colors.border}`,
              }}>
                <span style={{ ...display, fontSize: '15px', fontWeight: 600, color: key === 'live' ? colors.success : colors.text }}>
                  {label}
                </span>
                <span style={{ fontSize: fontSize.xs, color: colors.textFaint, fontVariantNumeric: 'tabular-nums' }}>
                  {events.length} event{events.length === 1 ? '' : 's'}
                </span>
              </div>
              <div>
                {events.map((t, i) => renderEventRow(t, i))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );

  const renderEventRow = (tournament: CircuitTournament, index: number) => (
    <div
      key={tournament.event_id}
      className="legacy-row"
      style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        padding: `${spacing.sm} ${spacing.sm}`,
        borderBottom: `1px solid ${colors.borderLight}`,
        gap: spacing.md,
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ color: colors.text, fontSize: fontSize.sm, fontWeight: 500 }}>{tournament.tournament_name}</div>
        <div style={{ color: colors.textDim, fontSize: fontSize.xs, marginTop: '2px' }}>
          {tournament.event_name}<span style={{ color: colors.textFaint, marginLeft: 8 }}>{formatDate(tournament.start_at)}</span>
        </div>
      </div>
      <div style={{ display: 'flex', gap: spacing.sm, alignItems: 'center', flexShrink: 0 }}>
        {tournament.tier_name && (
          <span style={{ ...display, padding: '1px 8px', backgroundColor: colors.goldSoft, color: colors.gold, borderRadius: borderRadius.sm, fontSize: '13px', fontWeight: 700 }}>{tournament.tier_name}</span>
        )}
        {usesRegions && tournament.region && (
          <span style={{ padding: '1px 8px', backgroundColor: colors.surfaceLight, color: colors.textDim, borderRadius: borderRadius.sm, fontSize: fontSize.xs, lineHeight: '20px' }}>{tourRegion(tournament.region)}</span>
        )}
        <button
          className="legacy-icon-btn"
          title="Change tier or region"
          aria-label="Change tier or region"
          style={{ padding: '5px', backgroundColor: 'transparent', color: colors.textDim, border: '1px solid transparent', borderRadius: borderRadius.sm, cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
          onClick={() => { setSelectedEventForEdit(tournament); setEditEventDialogOpen(true); }}
        >
          <IconPencil size={15} stroke={1.8} />
        </button>
        <button
          className="legacy-icon-btn"
          data-danger="true"
          title="Remove from this circuit"
          aria-label="Remove from this circuit"
          style={{ padding: '5px', backgroundColor: 'transparent', color: colors.textDim, border: '1px solid transparent', borderRadius: borderRadius.sm, cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
          onClick={async () => {
            const { confirmed } = await app.confirm({
              title: 'Remove this event from the circuit?',
              message: `${tournament.tournament_name} (${tournament.event_name}) stops counting for points here. The event stays in your database.`,
              confirmLabel: 'Remove',
              danger: true,
            });
            if (confirmed) {
              try {
                // @ts-ignore
                await window.electronAPI.circuit.removeEvent(selectedCircuit!.id, tournament.event_id);
                loadCircuitDetails(selectedCircuit!.id);
                setStatus({ type: 'success', message: 'Event removed from circuit' });
              } catch (err) { setStatus({ type: 'error', message: `Error: ${err.message}` }); }
            }
          }}
        >
          <IconX size={15} stroke={1.8} />
        </button>
      </div>
    </div>
  );

  // ── Render: Leaderboard tab ──
  const renderLeaderboardTab = () => {
    if (leaderboardLoading) {
      return <div style={{ color: colors.textDim, textAlign: 'center', padding: spacing.xl }}>Loading the leaderboard…</div>;
    }
    if (leaderboardData.length === 0) {
      return (
        <div style={{ color: colors.textDim, textAlign: 'center', padding: spacing.xl }}>
          No players{selectedRegion !== 'all' ? ` from ${tourRegion(selectedRegion)}` : ''} have points in this circuit yet.
        </div>
      );
    }

    return (
      <div style={{ maxHeight: '640px', overflow: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={{ ...thStyle('center'), width: '56px' }}>#</th>
              <th style={thStyle()}>Player</th>
              {usesRegions && <th style={thStyle()}>Region</th>}
              <th style={thStyle('right')}>Points</th>
              <th style={thStyle('right')}>Events</th>
              <th style={{ ...thStyle(), width: '36px' }}></th>
            </tr>
          </thead>
          <tbody>
            {leaderboardData.map((player) => {
              const isExpanded = expandedPlayer === player.discriminator;
              return (
                <React.Fragment key={player.discriminator}>
                  <tr
                    className="legacy-row"
                    style={{
                      backgroundColor: isExpanded ? colors.surfaceLight : player.autoQualified ? 'rgba(242, 193, 78, 0.05)' : 'transparent',
                      cursor: 'pointer',
                    }}
                    onClick={() => setExpandedPlayer(isExpanded ? null : player.discriminator)}
                  >
                    <td style={{ ...tdStyle, textAlign: 'center' }}>{rankCell(player)}</td>
                    <td style={tdStyle}>{playerCell(player)}</td>
                    {usesRegions && <td style={{ ...tdStyle, color: colors.textDim, fontSize: fontSize.xs, whiteSpace: 'nowrap' }}>
                      {tourRegion(player.mainRegion) || '—'}
                    </td>}
                    <td style={{ ...tdStyle, ...numStyle, textAlign: 'right', color: colors.textBright, fontSize: '16px' }}>
                      {player.totalPoints}
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'right', color: colors.textDim, fontSize: fontSize.xs, fontVariantNumeric: 'tabular-nums' }}>
                      {player.eventCount}
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>{chevron(isExpanded)}</td>
                  </tr>
                  {isExpanded && (
                    <tr>
                      <td colSpan={usesRegions ? 6 : 5} style={{ padding: spacing.sm, backgroundColor: colors.background, borderBottom: `1px solid ${colors.borderLight}` }}>
                        {renderPointsBreakdown(player)}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  // ── Render: Analysis tab ──
  const renderAnalysisTab = () => {
    if (leaderboardLoading) {
      return <div style={{ color: colors.textDim, textAlign: 'center', padding: spacing.xl }}>Loading the analysis…</div>;
    }

    // ── Filter out auto-qualified players — they qualify separately ──
    const analysisPlayers = leaderboardData.filter(p => !p.autoQualified);

    if (analysisPlayers.length === 0) {
      return (
        <div style={{ color: colors.textDim, textAlign: 'center', padding: spacing.xl }}>
          No players{selectedRegion !== 'all' ? ` from ${tourRegion(selectedRegion)}` : ''} can still qualify on points.
        </div>
      );
    }

    const oddsFor = (p: any) => oddsData?.players?.[p.discriminator] || null;
    const statusOf = (p: any) => oddsFor(p)?.status || (oddsLoading ? 'pending' : p.status === 'outside' ? 'out' : p.status);

    const statusColors: Record<string, { bg: string; color: string; label: string }> = {
      clinched: { bg: 'rgba(60, 203, 143, 0.08)', color: colors.mint, label: 'Clinched' },
      safe: { bg: 'rgba(60, 203, 143, 0.06)', color: colors.mint, label: 'Safe' },
      likely: { bg: 'rgba(74, 168, 255, 0.05)', color: colors.azureText, label: 'Likely' },
      bubble: { bg: 'rgba(242, 193, 78, 0.07)', color: colors.gold, label: 'Bubble' },
      longshot: { bg: 'transparent', color: colors.bronze, label: 'Long shot' },
      region: { bg: 'rgba(74, 168, 255, 0.04)', color: colors.azureText, label: 'Region spot' },
      out: { bg: 'transparent', color: colors.textFaint, label: 'Out' },
      pending: { bg: 'transparent', color: colors.textFaint, label: '…' },
    };
    const order = ['clinched', 'safe', 'likely', 'bubble', 'longshot', 'region', 'out'];
    const counts: Record<string, number> = {};
    for (const p of analysisPlayers) counts[statusOf(p)] = (counts[statusOf(p)] || 0) + 1;
    const dot = (c: string) => <span style={{ display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', backgroundColor: c, marginRight: '6px' }} />;
    const pct = (x: number) => (x >= 0.995 && x < 1 ? '>99%' : x > 0 && x < 0.005 ? '<1%' : `${Math.round(x * 100)}%`);
    const shortDate = (ts: number) => new Date(ts * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

    const oddsBar = (o: any, color: string) => (
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'flex-end' }}>
        <div style={{ width: '56px', height: '6px', borderRadius: '3px', backgroundColor: colors.borderLight, overflow: 'hidden' }}>
          <div style={{ width: `${Math.round((o?.odds || 0) * 100)}%`, height: '100%', backgroundColor: color }} />
        </div>
        <span style={{ ...numStyle, minWidth: '38px', textAlign: 'right', color: colors.text, fontSize: '13px' }}>{o ? pct(o.odds) : '—'}</span>
      </div>
    );

    const renderUpcoming = (o: any) => {
      if (!o?.upcoming?.length) return null;
      return (
        <div style={{ marginBottom: spacing.sm }}>
          <div style={{ color: colors.textDim, fontSize: fontSize.xs, marginBottom: '6px' }}>
            Remaining tour events
            {o.autoQualOdds > 0.005 && <span style={{ color: colors.gold, marginLeft: '8px' }}>{pct(o.autoQualOdds)} chance to auto-qualify</span>}
            {o.regionalOdds > 0.005 && <span style={{ color: colors.azureText, marginLeft: '8px' }}>{pct(o.regionalOdds)} via the regional spot</span>}
            {o.overallOdds != null && o.overallOdds - o.odds > 0.005 && <span style={{ color: colors.textDim, marginLeft: '8px' }}>{pct(o.overallOdds)} any way in</span>}
            <span style={{ color: colors.textFaint, marginLeft: '8px' }}>Projected {o.medianPoints} pts (good run {o.highPoints})</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '6px' }}>
            {o.upcoming.map((u: any) => (
              <div key={u.eventId} style={{ padding: '6px 10px', borderRadius: borderRadius.sm, border: `1px solid ${u.registered ? colors.mintLine : colors.borderLight}`, backgroundColor: u.registered ? colors.mintSoft : 'transparent', fontSize: '12px', display: 'flex', gap: '8px', alignItems: 'baseline' }}>
                <span style={{ color: colors.text, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={u.name}>{u.name}</span>
                <span style={{ color: colors.textFaint, whiteSpace: 'nowrap' }}>{u.tier} · {shortDate(u.startAt)}</span>
                <span style={{ color: u.registered ? colors.mint : colors.textDim, whiteSpace: 'nowrap', fontWeight: 600 }}>{u.registered ? 'Registered' : pct(u.chance)}</span>
              </div>
            ))}
          </div>
        </div>
      );
    };

    const remaining = oddsData?.remainingEvents || [];

    return (
      <div>
        {/* Summary bar */}
        <div style={{
          display: 'flex', gap: spacing.lg, marginBottom: spacing.sm,
          padding: `10px ${spacing.md}`,
          backgroundColor: colors.background, borderRadius: borderRadius.md,
          border: `1px solid ${colors.borderLight}`,
          flexWrap: 'wrap',
          alignItems: 'center',
          fontSize: fontSize.sm,
        }}>
          <span style={{ color: colors.text }}>
            Top <strong style={{ ...numStyle }}>{qualificationLimit}</strong> qualify on points
            {oddsData?.regionalSlots > 0 && <>, then the best remaining player of each of {oddsData.regionalRegions.length} regions</>}
          </span>
          {order.filter((k) => counts[k]).map((k) => (
            <span key={k} style={{ color: colors.textDim, display: 'inline-flex', alignItems: 'center' }}>
              {dot(statusColors[k].color)}<strong style={{ color: colors.text, marginRight: '4px' }}>{counts[k]}</strong> {statusColors[k].label.toLowerCase()}
            </span>
          ))}
          <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
            {selectedRegion !== 'all' && <span style={{ color: colors.textFaint, fontSize: fontSize.xs }}>{tourRegion(selectedRegion)} only</span>}
            <Button
              size="xs"
              variant="subtle"
              color="gray"
              loading={checking}
              title="Runs this tour's real data through every calculation and looks for disagreements (points, locked spots, simulations)"
              onClick={async () => {
                setChecking(true);
                try {
                  const r = await (window as any).afgc.invoke('circuit:mathCheck', selectedCircuit?.id, qualificationLimit);
                  setMathReport(r);
                } catch (e: any) {
                  setMathReport({ ok: false, passed: 0, problems: [String(e?.message || e)], report: String(e?.message || e) });
                } finally {
                  setChecking(false);
                }
              }}
            >
              Check the maths
            </Button>
            {oddsData?.summary && (
              <Button
                size="xs"
                variant="subtle"
                color="gray"
                leftSection={<IconCopy size={14} />}
                title="The state of the race in plain words, for posts"
                onClick={() => {
                  void navigator.clipboard.writeText(oddsData.summary);
                  setSummaryCopied(true);
                  setTimeout(() => setSummaryCopied(false), 1800);
                }}
              >
                {summaryCopied ? 'Copied' : 'Copy summary'}
              </Button>
            )}
            <Button size="xs" variant="subtle" color="gray" leftSection={<IconRefresh size={14} />} loading={oddsLoading} onClick={() => loadOdds(true)}>
              Refresh odds
            </Button>
          </span>
        </div>

        <div style={{ color: colors.textFaint, fontSize: fontSize.xs, marginBottom: spacing.md, lineHeight: 1.5 }}>
          {oddsLoading && !oddsData && 'Checking start.gg registrations and simulating the rest of the tour…'}
          {oddsFailed && !oddsLoading && 'Could not work out odds right now. Statuses below are the plain maths.'}
          {oddsData && (
            <>
              Odds from {oddsData.runs.toLocaleString()} simulations of the {remaining.length} remaining event{remaining.length === 1 ? '' : 's'}: who is registered on start.gg, how often each player
              attends events at home and abroad on this tour, and world ratings. Clinched: in Finals however the events left go, even with late entries (the way in is shown). Safe: only someone not registered could stop them, or they miss out in under 1% of the simulations. Out: can't make it even winning everything they can still enter. Click an event below to say its entrant list is final or that only its region's players can enter.
              {oddsData.registrationsUnavailable && <span style={{ color: colors.gold }}> start.gg registrations could not be read, so attendance comes from travel history only.</span>}
              {remaining.length > 0 && (
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
                  {remaining.map((e: any) => {
                    const setEntry = async (rule: any) => {
                      try {
                        await (window as any).afgc.invoke('circuit:setEventEntry', e.eventId, rule);
                        loadOdds(true);
                      } catch {
                        /* shown by the next load */
                      }
                    };
                    const cur = { list: e.listSetting, regionOnly: e.regionOnlyAuto ? undefined : e.regionOnly };
                    const tick = (on: boolean) => (on ? <IconCheck size={13} /> : <span style={{ display: 'inline-block', width: 13 }} />);
                    return (
                      <Menu key={e.eventId} position="bottom-start" withinPortal shadow="md" width={330}>
                        <Menu.Target>
                          <span
                            title="Click to say who can still enter"
                            style={{ padding: '2px 8px', borderRadius: '10px', border: `1px solid ${e.registrationFinal ? colors.mintLine : colors.border}`, color: colors.textDim, cursor: 'pointer' }}
                          >
                            {e.name}{' '}
                            <span style={{ color: colors.textFaint }}>
                              {e.tier} · {shortDate(e.startAt)} ·{' '}
                              {e.registered == null ? `~${e.expectedSize} expected` : e.registrationFinal ? `${e.registered} entrants (final${e.listSetting === 'final' ? ', set by you' : ''})` : `${e.registered} registered`}
                              {e.regionOnly && ` · ${tourRegion(e.region)} only`}
                            </span>
                            {e.contendersIn?.length > 0 && <span style={{ color: colors.azureText }}> · {e.contendersIn.length} in contention</span>}
                          </span>
                        </Menu.Target>
                        <Menu.Dropdown>
                          <Menu.Label>
                            {e.name}: {e.entryNote}
                            {e.contendersIn?.length > 0 && <div style={{ marginTop: 4, textTransform: 'none' }}>Registered with something to play for: {e.contendersIn.join(', ')}</div>}
                          </Menu.Label>
                          <Menu.Label>Entrant list</Menu.Label>
                          <Menu.Item leftSection={tick(!cur.list)} onClick={() => setEntry({ ...cur, list: undefined })}>What start.gg says</Menu.Item>
                          <Menu.Item leftSection={tick(cur.list === 'final')} onClick={() => setEntry({ ...cur, list: 'final' })}>Final: nobody else can enter</Menu.Item>
                          <Menu.Item leftSection={tick(cur.list === 'open')} onClick={() => setEntry({ ...cur, list: 'open' })}>Still open</Menu.Item>
                          <Menu.Label>Who can enter</Menu.Label>
                          <Menu.Item leftSection={tick(cur.regionOnly === undefined)} onClick={() => setEntry({ ...cur, regionOnly: undefined })}>
                            Automatic ({e.isOnline ? `online, so ${tourRegion(e.region)} players only` : 'anyone'})
                          </Menu.Item>
                          <Menu.Item leftSection={tick(cur.regionOnly === true)} onClick={() => setEntry({ ...cur, regionOnly: true })}>{tourRegion(e.region)} players only</Menu.Item>
                          <Menu.Item leftSection={tick(cur.regionOnly === false)} onClick={() => setEntry({ ...cur, regionOnly: false })}>Anyone</Menu.Item>
                        </Menu.Dropdown>
                      </Menu>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {mathReport && (
          <div style={{ margin: '0 0 14px', padding: '10px 14px', border: `1px solid ${mathReport.ok ? colors.mintLine : colors.goldLine}`, borderRadius: borderRadius.md, fontSize: fontSize.xs, color: colors.textDim }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'center' }}>
              <b style={{ color: mathReport.ok ? colors.mint : colors.gold }}>
                {mathReport.ok ? `Maths check: all ${mathReport.passed} checks passed.` : `Maths check: ${mathReport.problems.length} problem${mathReport.problems.length === 1 ? '' : 's'} (${mathReport.passed} checks passed).`}
              </b>
              <span>
                <Button size="compact-xs" variant="subtle" color="gray" onClick={() => void navigator.clipboard.writeText(mathReport.report)}>Copy report</Button>
                <Button size="compact-xs" variant="subtle" color="gray" onClick={() => setMathReport(null)}>Close</Button>
              </span>
            </div>
            {mathReport.problems.slice(0, 12).map((p) => (
              <div key={p} style={{ marginTop: 3 }}>- {p}</div>
            ))}
            {!mathReport.ok && <div style={{ marginTop: 6, color: colors.textFaint }}>Copy the report to look into it: each line is a place two calculations disagree.</div>}
          </div>
        )}
        {oddsData?.lines?.top && remaining.length > 0 && (() => {
          const L = oddsData.lines;
          const top = L.top;
          const range = (x: any) => (x.p10 === x.p90 ? `${x.p10}` : `${x.p10}–${x.p90}`);
          const bars = [...top.common].sort((a: any, b: any) => a.points - b.points);
          const peak = Math.max(...bars.map((b: any) => b.share));
          const enoughAt = (f: number) => top.enough.find((e: any) => e.share >= f);
          const regionRows = Object.entries(L.regions || {}).filter(([, st]: any) => st.runs >= (oddsData.runs || 1) * 0.5);
          return (
            <div style={{ margin: '0 0 14px', padding: '14px 16px', border: `1px solid ${colors.border}`, borderRadius: borderRadius.md, background: colors.surfaceDark }}>
              <div style={{ display: 'flex', gap: '28px', flexWrap: 'wrap', alignItems: 'flex-start' }}>
                <div style={{ minWidth: 230 }}>
                  <div style={{ color: colors.textFaint, fontSize: fontSize.xs, letterSpacing: '1px', textTransform: 'uppercase' }}>Points for the top {qualificationLimit}</div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: 4 }}>
                    <span style={{ fontSize: '30px', fontWeight: 800, color: colors.textBright }}>{top.median}</span>
                    <span style={{ color: colors.textDim, fontSize: fontSize.sm }}>expected line</span>
                  </div>
                  <div style={{ color: colors.textDim, fontSize: fontSize.sm, lineHeight: 1.6 }}>
                    Likely {range(top)} · today {top.today}
                    {enoughAt(0.95) && <div>{enoughAt(0.95).points}+ got in {Math.round(enoughAt(0.95).share * 100)}% of the time</div>}
                    {enoughAt(0.5) && enoughAt(0.5).points !== enoughAt(0.95)?.points && <div>{enoughAt(0.5).points} got in {Math.round(enoughAt(0.5).share * 100)}% of the time</div>}
                  </div>
                </div>
                <div style={{ flex: 1, minWidth: 260 }}>
                  <div style={{ color: colors.textFaint, fontSize: fontSize.xs, marginBottom: 6 }}>Points of the last player in on points, across {top.runs.toLocaleString()} simulated finishes</div>
                  {bars.map((b: any) => (
                    <div key={b.points} style={{ display: 'grid', gridTemplateColumns: '48px 1fr 44px', alignItems: 'center', gap: '8px', fontSize: fontSize.xs, marginBottom: 3 }}>
                      <span style={{ textAlign: 'right', color: b.points === top.median ? colors.textBright : colors.textDim, fontWeight: b.points === top.median ? 700 : 400 }}>{b.points}</span>
                      <span style={{ height: 10, borderRadius: 3, background: colors.azureSoft, overflow: 'hidden' }}>
                        <span style={{ display: 'block', height: '100%', width: `${(b.share / peak) * 100}%`, background: b.points === top.median ? colors.azure : colors.azureLine }} />
                      </span>
                      <span style={{ color: colors.textFaint }}>{b.share < 0.01 ? '<1%' : `${Math.round(b.share * 100)}%`}</span>
                    </div>
                  ))}
                </div>
                {regionRows.length > 0 && (
                  <div style={{ minWidth: 200 }}>
                    <div style={{ color: colors.textFaint, fontSize: fontSize.xs, letterSpacing: '1px', textTransform: 'uppercase', marginBottom: 6 }}>Region spots</div>
                    {regionRows.map(([r, st]: any) => (
                      <div key={r} style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: fontSize.sm, color: colors.textDim, marginBottom: 3 }} title={`Today ${st.today}. Points of ${tourRegion(r)}'s spot holder across the simulations.`}>
                        <span>{tourRegion(r)}</span>
                        <span>
                          <b style={{ color: colors.textBright }}>{st.median}</b> <span style={{ color: colors.textFaint }}>({range(st)})</span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div style={{ color: colors.textFaint, fontSize: '11px', marginTop: 8 }}>
                Every simulation plays out the events left with who's registered, how often players travel and world ratings; the line is the {qualificationLimit}th-best points total that wasn't an auto-qualifier. Ties at the line count as in.
              </div>
            </div>
          );
        })()}

        <div style={{ maxHeight: '580px', overflow: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ ...thStyle('center'), width: '56px' }}>#</th>
                <th style={thStyle()}>Player</th>
                {usesRegions && <th style={thStyle()}>Region</th>}
                <th style={thStyle('right')}>Points</th>
                <th style={thStyle('right')} title={`Chance to finish in the global top ${qualificationLimit} on points (or auto-qualify). The regional spot isn't counted here; it's in the player's details.`}>Top {qualificationLimit} odds</th>
                <th style={thStyle()}>Status</th>
                <th style={thStyle('right')} title="Median simulated final points">Projected</th>
                <th style={thStyle('right')} title="Winning every remaining event, after best-of limits">Max possible</th>
                <th style={thStyle('right')} title="Registered events, and expected events in total">Events</th>
                <th style={{ ...thStyle(), width: '36px' }}></th>
              </tr>
            </thead>
            <tbody>
              {analysisPlayers.map((player) => {
                const o = oddsFor(player);
                const st = statusOf(player);
                const sc = statusColors[st] || statusColors.out;
                const isExpanded = expandedPlayer === player.discriminator;
                const reg = o ? o.upcoming.filter((u: any) => u.registered).length : 0;
                const expected = o ? o.upcoming.reduce((a: number, u: any) => a + u.chance, 0) : 0;
                return (
                  <React.Fragment key={player.discriminator}>
                    <tr
                      className="legacy-row"
                      style={{
                        backgroundColor: isExpanded ? colors.surfaceLight : sc.bg,
                        cursor: 'pointer',
                      }}
                      onClick={() => setExpandedPlayer(isExpanded ? null : player.discriminator)}
                    >
                      <td style={{ ...tdStyle, textAlign: 'center' }}>{rankCell(player)}</td>
                      <td style={tdStyle}>{playerCell(player)}</td>
                      {usesRegions && <td style={{ ...tdStyle, color: colors.textDim, fontSize: fontSize.xs, whiteSpace: 'nowrap' }}>
                        {tourRegion(player.mainRegion) || '—'}
                      </td>}
                      <td style={{ ...tdStyle, ...numStyle, textAlign: 'right', color: colors.textBright, fontSize: '16px' }}>
                        {player.totalPoints}
                      </td>
                      <td style={{ ...tdStyle, textAlign: 'right' }}>{oddsBar(o, sc.color)}</td>
                      <td style={{ ...tdStyle, color: sc.color, fontSize: fontSize.xs, fontWeight: 600, whiteSpace: 'nowrap' }} title={o?.statusNote || undefined}>
                        {dot(sc.color)}{sc.label}
                        {o?.route && (st === 'clinched' || st === 'safe') && (
                          <div style={{ color: colors.textFaint, fontWeight: 400, fontSize: '11px', marginLeft: '14px' }}>{o.route}</div>
                        )}
                      </td>
                      <td style={{ ...tdStyle, textAlign: 'right', color: colors.textDim, fontSize: fontSize.xs, fontVariantNumeric: 'tabular-nums' }}>
                        {o ? o.medianPoints : '—'}
                      </td>
                      <td style={{ ...tdStyle, textAlign: 'right', color: colors.textDim, fontSize: fontSize.xs, fontVariantNumeric: 'tabular-nums' }}>
                        {o ? o.maxPossible : player.maxPossiblePoints || player.totalPoints}
                      </td>
                      <td style={{ ...tdStyle, textAlign: 'right', color: colors.textDim, fontSize: fontSize.xs, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                        {o ? <>{reg > 0 && <span style={{ color: colors.mint }}>{reg} reg · </span>}~{expected.toFixed(1)}</> : player.remainingEvents || 0}
                      </td>
                      <td style={{ ...tdStyle, textAlign: 'right' }}>{chevron(isExpanded)}</td>
                    </tr>
                    {isExpanded && (
                      <tr>
                        <td colSpan={usesRegions ? 10 : 9} style={{ padding: spacing.sm, backgroundColor: colors.background, borderBottom: `1px solid ${colors.borderLight}` }}>
                          {o?.statusNote && <div style={{ color: sc.color, fontSize: fontSize.xs, marginBottom: '6px' }}>{sc.label}: {o.statusNote}</div>}
                          {renderUpcoming(o)}
                          {renderPointsBreakdown(player)}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const chipStyle = (active: boolean): React.CSSProperties => ({
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    padding: '3px 10px',
    backgroundColor: active ? colors.primarySoft : 'transparent',
    color: active ? colors.textBright : colors.textDim,
    border: `1px solid ${active ? colors.primaryLine : colors.border}`,
    borderRadius: '14px',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: active ? 600 : 500,
    lineHeight: '20px',
    transition: 'all 0.15s ease',
  });
  const chipCount = (active: boolean, n: number) => (
    <span style={{ color: active ? colors.primaryHover : colors.textFaint, fontVariantNumeric: 'tabular-nums' }}>{n}</span>
  );
  const smallButton: React.CSSProperties = {
    padding: '4px 10px', backgroundColor: colors.surfaceLight, color: colors.text, border: `1px solid ${colors.border}`,
    borderRadius: borderRadius.sm, cursor: 'pointer', fontSize: '13px', fontWeight: 500,
  };
  const filterLabel: React.CSSProperties = { color: colors.textFaint, fontSize: fontSize.xs, width: '52px', flexShrink: 0, paddingTop: '5px' };
  const stripGroup: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' };

  return (
    <div>
      <PageHeader
        title="Circuits"
        subtitle="Point series like the GBVSR World Tour. Pick one to see its events, the leaderboard and who is on track to qualify."
        actions={
          <>
            {selectedCircuit && (
              <Button variant="default" leftSection={<IconDownload size={16} />} loading={writingGraphics} onClick={updateGraphicFiles} title="Pull the latest results, then write this circuit's v2 graphic files to Pictures\AFGC 2026 v2\csv\v2 for Affinity">
                Update graphic files
              </Button>
            )}
            {selectedCircuit && (
              <Button variant="filled" leftSection={<IconRefresh size={16} />} loading={refreshing} onClick={refreshResults} title="Pull the latest results from start.gg for every tour event that has started but isn't finished here yet, then recalculate points">
                Update results
              </Button>
            )}
            <Button variant="default" leftSection={<IconPlus size={16} />} onClick={() => setDialogOpen(true)}>
              New circuit
            </Button>
          </>
        }
      />

      <div style={{ display: 'grid', gridTemplateColumns: '264px minmax(0, 1fr)', gap: spacing.md, alignItems: 'start' }}>
        {/* Circuit list */}
        <div className="panel" style={{ maxHeight: '800px', overflow: 'auto' }}>
          <div className="panel-head" style={{ paddingBottom: '8px' }}>
            <h2 className="panel-title">All circuits</h2>
            <span style={{ marginLeft: 'auto', color: colors.textFaint, fontSize: fontSize.xs }}>{circuits.length}</span>
          </div>
          {loading ? (
            <div style={{ padding: spacing.lg, color: colors.textDim, textAlign: 'center', fontSize: fontSize.sm }}>Loading…</div>
          ) : circuits.length === 0 ? (
            <div style={{ padding: spacing.lg, color: colors.textDim, textAlign: 'center', fontSize: fontSize.sm }}>No circuits yet</div>
          ) : (
            <div style={{ padding: '0 8px 8px' }}>
              {circuits.map((circuit) => {
                const active = selectedCircuit?.id === circuit.id;
                return (
                  <div
                    key={circuit.id}
                    style={{
                      position: 'relative',
                      padding: '10px 12px',
                      marginBottom: '2px',
                      cursor: 'pointer',
                      borderRadius: borderRadius.md,
                      backgroundColor: active ? colors.primarySoft : 'transparent',
                      boxShadow: active ? `inset 3px 0 0 ${colors.primary}` : 'none',
                      transition: 'background-color 0.15s ease',
                    }}
                    onClick={() => selectCircuit(circuit)}
                    onMouseEnter={(e) => { if (selectedCircuit?.id !== circuit.id) e.currentTarget.style.backgroundColor = colors.surfaceLight; }}
                    onMouseLeave={(e) => { if (selectedCircuit?.id !== circuit.id) e.currentTarget.style.backgroundColor = 'transparent'; }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <div style={{ width: '44px', height: '44px', flexShrink: 0, borderRadius: borderRadius.sm, backgroundColor: logos[circuit.id] ? 'rgba(0,0,0,0.25)' : colors.surfaceLight, border: `1px solid ${colors.borderLight}`, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                        {logos[circuit.id]
                          ? <img src={logos[circuit.id]} alt="" style={{ maxWidth: '38px', maxHeight: '38px', objectFit: 'contain' }} />
                          : <IconTrophy size={18} stroke={1.6} color={colors.textFaint} />}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ ...display, fontWeight: 600, color: active ? colors.textBright : colors.text, fontSize: '15px' }}>{circuit.name}</div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, marginTop: '4px', flexWrap: 'wrap' }}>
                          {getStatusBadge(circuit)}
                          <span style={{ color: colors.textFaint, fontSize: fontSize.xs }}>{formatDate(circuit.start_date)} – {formatDate(circuit.end_date)}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected circuit */}
        <div style={{ minWidth: 0 }}>
          {selectedCircuit ? (
            <Card>
              {/* Circuit header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: spacing.md }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: spacing.md, minWidth: 0, position: 'relative' }}>
                  <button
                    title={logos[selectedCircuit.id] ? 'Change logo' : 'Add a logo'}
                    onClick={() => setLogoMenu((v) => !v)}
                    style={{
                      width: logos[selectedCircuit.id] ? '160px' : '88px', height: '88px', flexShrink: 0, cursor: 'pointer', padding: '8px',
                      borderRadius: borderRadius.md, overflow: 'hidden',
                      background: logos[selectedCircuit.id] ? `radial-gradient(circle at 50% 40%, ${colors.primarySoft}, rgba(0,0,0,0.35))` : colors.background,
                      border: logos[selectedCircuit.id] ? `1px solid ${colors.borderLight}` : `1px dashed ${colors.border}`,
                      display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: '4px', color: colors.textFaint, fontSize: fontSize.xs,
                    }}
                  >
                    {logos[selectedCircuit.id]
                      ? <img src={logos[selectedCircuit.id]} alt={`${selectedCircuit.name} logo`} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', filter: 'drop-shadow(0 4px 12px rgba(0,0,0,0.45))' }} />
                      : (<><IconPlus size={18} stroke={1.8} />Logo</>)}
                  </button>
                  <div style={{ minWidth: 0 }}>
                    <h3 style={{ ...display, color: colors.textBright, margin: 0, fontSize: '24px', fontWeight: 650, lineHeight: 1.15 }}>{selectedCircuit.name}</h3>
                    <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, marginTop: '6px', color: colors.textDim, fontSize: fontSize.sm }}>
                      {getStatusBadge(selectedCircuit)}
                      <span>{formatDate(selectedCircuit.start_date)} – {formatDate(selectedCircuit.end_date)}</span>
                    </div>
                  </div>
                  {logoMenu && (
                    <div style={{ position: 'absolute', top: '96px', left: 0, zIndex: 20, width: '340px', padding: spacing.md, backgroundColor: colors.surface, border: `1px solid ${colors.border}`, borderRadius: borderRadius.md, boxShadow: '0 16px 40px rgba(0,0,0,0.45)' }}>
                      <div style={{ color: colors.text, fontWeight: 600, fontSize: fontSize.sm, marginBottom: '4px' }}>Circuit logo</div>
                      <div style={{ color: colors.textDim, fontSize: fontSize.xs, marginBottom: spacing.sm, lineHeight: 1.5 }}>
                        Shown here and used as the tour logo on Top 8 and leaderboard graphics for this circuit's events. A transparent PNG works best.
                      </div>
                      <div style={{ display: 'flex', gap: '6px', marginBottom: spacing.sm }}>
                        <button style={smallButton} disabled={logoBusy} onClick={() => importLogo('file')}>Pick a file…</button>
                        <button style={smallButton} disabled={logoBusy} onClick={() => importLogo('clipboard')}>Paste copied image</button>
                      </div>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <input value={logoLink} onChange={(e) => setLogoLink(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') importLogo('url'); }} placeholder="Or paste a link to the logo"
                          style={{ flex: 1, minWidth: 0, padding: '5px 8px', backgroundColor: colors.background, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: fontSize.xs, outline: 'none' }} />
                        <button style={smallButton} disabled={logoBusy} onClick={() => importLogo('url')}>{logoBusy ? 'Saving…' : 'Get'}</button>
                      </div>
                      {logos[selectedCircuit.id] && (selectedCircuit as any).logo_file && (
                        <button style={{ ...smallButton, marginTop: spacing.sm, color: colors.error }} onClick={removeLogo}>Remove logo</button>
                      )}
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center' }}>
                  <Button leftSection={<IconPlus size={16} />} onClick={() => setAddEventDialogOpen(true)}>Add event</Button>
                  <Button variant="default" onClick={() => setCustomEventDialogOpen(true)}>Add custom event</Button>
                  <Button variant="default" leftSection={<IconDownload size={16} />} onClick={() => setExportDialogOpen(true)}>Export</Button>
                </div>
              </div>

              {/* Setup strip: games, scoring and qualification */}
              <div style={{
                display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: '24px', rowGap: '8px',
                marginTop: spacing.md, padding: '8px 12px',
                backgroundColor: colors.background, border: `1px solid ${colors.borderLight}`, borderRadius: borderRadius.md,
                fontSize: '13px',
              }}>
                <div style={stripGroup}>
                  <span style={{ color: colors.textFaint }}>Games</span>
                  {circuitGames.length > 0 ? circuitGames.map((game) => (
                    <span key={game.game_id} style={{ padding: '1px 8px', backgroundColor: colors.surfaceLight, borderRadius: borderRadius.sm, color: colors.text, fontSize: fontSize.xs, lineHeight: '20px' }}>{game.name}</span>
                  )) : (<span style={{ color: colors.textDim }}>None yet</span>)}
                  <button style={smallButton} onClick={() => setEditGamesDialogOpen(true)}>Edit</button>
                </div>
                <div style={stripGroup}>
                  <span style={{ color: colors.textFaint }}>Scoring</span>
                  <button style={smallButton} onClick={() => setPointsDialogOpen(true)}>Points</button>
                  {usesRegions && <button style={smallButton} onClick={() => setRegionRulesDialogOpen(true)}>Region rules</button>}
                </div>
                <div style={stripGroup}>
                  <span style={{ color: colors.textFaint }}>Qualify</span>
                  {selectedCircuit.has_points === 0 ? (
                    <span style={{ color: colors.textDim }} title="Events send players straight to the Finals. Set the spots and pass-down under Points.">Direct qualification at events, no points</span>
                  ) : (<>
                  <span style={{ color: colors.textDim }}>Top</span>
                  <input type="number" min="1" max="999" value={qualificationLimitInput} onChange={(e) => handleQualificationLimitChange(parseInt(e.target.value) || 1)} style={{ width: '56px', padding: '3px 6px', backgroundColor: colors.surface, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: '13px', outline: 'none', textAlign: 'center' }} />
                  <span style={{ color: colors.textDim }}>on points</span>
                  </>)}
                </div>
                <CircuitTransfers
                  circuit={selectedCircuit}
                  players={leaderboardData}
                  onChanged={async () => {
                    // @ts-ignore
                    const updated = await window.electronAPI.circuit.getCircuit(selectedCircuit.id);
                    if (updated) setSelectedCircuit(updated);
                    setOddsData(null);
                    void loadLeaderboardData();
                  }}
                />
                <label style={{ ...stripGroup, color: colors.textDim, cursor: 'pointer' }} title="Turn on for a tour that has regions (like the GBVS World Tour): region filters, region rules and regional leaders. Off: none of that shows or counts.">
                  <input type="checkbox" checked={usesRegions} onChange={async (e) => {
                    const value = e.target.checked ? 1 : 0;
                    try { // @ts-ignore
                      await window.electronAPI.circuit.updateSetting(selectedCircuit.id, 'uses_regions', value);
                      // @ts-ignore
                      const updatedCircuit = await window.electronAPI.circuit.getCircuit(selectedCircuit.id);
                      if (updatedCircuit) setSelectedCircuit(updatedCircuit);
                      setSelectedRegion('all');
                      setLeaderboardData([]);
                      setLeaderboardRegion(null);
                      setOddsData(null);
                      setStatus({ type: 'success', message: value ? 'This tour uses regions' : 'Regions turned off for this tour' });
                    } catch (err: any) { setStatus({ type: 'error', message: `Error saving: ${err.message}` }); }
                  }} style={{ accentColor: colors.primary }} />
                  Tour has regions
                </label>
                {usesRegions && <label style={{ ...stripGroup, color: colors.textDim, cursor: 'pointer' }} title="After auto-qualifiers and the global top, the highest-placed player of each tour region who isn't already in also qualifies.">
                  <input type="checkbox" checked={(selectedCircuit.regional_leaders || 0) > 0} onChange={async (e) => {
                    const value = e.target.checked ? 1 : 0;
                    try { // @ts-ignore
                      await window.electronAPI.circuit.updateSetting(selectedCircuit.id, 'regional_leaders', value);
                      // @ts-ignore
                      const updatedCircuit = await window.electronAPI.circuit.getCircuit(selectedCircuit.id);
                      if (updatedCircuit) setSelectedCircuit(updatedCircuit);
                      setStatus({ type: 'success', message: value ? 'Top player of each region now qualifies' : 'Regional leaders turned off' });
                      if (activeTab === 'analysis') loadOdds(true); else setOddsData(null);
                    } catch (err: any) { setStatus({ type: 'error', message: `Error saving: ${err.message}` }); }
                  }} style={{ accentColor: colors.primary }} />
                  + top player of each region
                </label>}
                <label style={{ ...stripGroup, color: colors.textDim, cursor: 'pointer' }}>
                  <input type="checkbox" checked={separateAutoQualified} onChange={async (e) => {
                    const checked = e.target.checked; setSeparateAutoQualified(checked);
                    try { // @ts-ignore
                      await window.electronAPI.circuit.updateSetting(selectedCircuit.id, 'exclude_auto_qualified_from_points', checked ? 1 : 0);
                      setStatus({ type: 'success', message: 'Setting saved' });
                      const updatedCircuit = await window.electronAPI.circuit.getCircuit(selectedCircuit.id);
                      if (updatedCircuit) setSelectedCircuit(updatedCircuit);
                      setLeaderboardData([]);
                      setLeaderboardRegion(null);
                    } catch (err) { setStatus({ type: 'error', message: `Error: ${err.message}` }); }
                  }} style={{ accentColor: colors.primary }} />
                  Rank auto-qualified players separately
                </label>
              </div>

              {/* View switch */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, margin: `${spacing.md} 0 ${spacing.sm}`, flexWrap: 'wrap' }}>
                <SegmentedControl
                  value={activeTab}
                  onChange={(v) => setActiveTab(v as TabType)}
                  data={[
                    { value: 'events', label: `Events (${circuitTournaments.length})` },
                    { value: 'leaderboard', label: 'Leaderboard' },
                    { value: 'analysis', label: 'Qualification' },
                    { value: 'howto', label: 'How to qualify' },
                  ]}
                />
              </div>

              {/* Filters */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: spacing.md }}>
                {usesRegions && <div style={{ display: 'flex', gap: spacing.sm }}>
                  <span style={filterLabel}>Region</span>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    <button style={chipStyle(selectedRegion === 'all')} onClick={() => setSelectedRegion('all')}>
                      All {chipCount(selectedRegion === 'all', circuitTournaments.length)}
                    </button>
                    {REGION_ORDER.filter(r => (regionCounts[r] || 0) > 0).map(r => (
                      <button key={r} style={chipStyle(selectedRegion === r)} onClick={() => setSelectedRegion(r)}>
                        {tourRegion(r) || r} {chipCount(selectedRegion === r, regionCounts[r] || 0)}
                      </button>
                    ))}
                    {regionNames.filter(r => !REGION_ORDER.includes(r)).map(r => (
                      <button key={r} style={chipStyle(selectedRegion === r)} onClick={() => setSelectedRegion(r)}>
                        {tourRegion(r) || r} {chipCount(selectedRegion === r, regionCounts[r] || 0)}
                      </button>
                    ))}
                  </div>
                </div>}
                {activeTab === 'events' && circuitTournaments.length > 0 && (
                  <div style={{ display: 'flex', gap: spacing.sm }}>
                    <span style={filterLabel}>When</span>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {(['all', 'live', 'upcoming', 'past'] as const).filter((w) => w === 'all' || whenCounts[w] > 0).map((w) => (
                        <button key={w} style={chipStyle(selectedWhen === w)} onClick={() => setSelectedWhen(w)}>
                          {w === 'all' ? 'All' : w === 'live' ? 'Live now' : w === 'upcoming' ? 'Upcoming' : 'Past'} {chipCount(selectedWhen === w, whenCounts[w] || 0)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {activeTab === 'events' && circuitTournaments.length > 0 && (
                  <div style={{ display: 'flex', gap: spacing.sm }}>
                    <span style={filterLabel}>Tier</span>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button style={chipStyle(selectedTierTab === 'all')} onClick={() => setSelectedTierTab('all')}>
                        All {chipCount(selectedTierTab === 'all', circuitTournaments.length)}
                      </button>
                      {tierNames.map((tier) => (
                        <button key={tier} style={chipStyle(selectedTierTab === tier)} onClick={() => setSelectedTierTab(tier)}>
                          {tier} {chipCount(selectedTierTab === tier, tierCounts[tier] || 0)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Tab content */}
              <div>
                {activeTab === 'events' && renderEventsTab()}
                {activeTab === 'leaderboard' && renderLeaderboardTab()}
                {activeTab === 'analysis' && renderAnalysisTab()}
                {activeTab === 'howto' && <CircuitQualify circuit={selectedCircuit} tournaments={circuitTournaments} usesRegions={usesRegions} />}
              </div>
            </Card>
          ) : (
            <Card>
              <div style={{ color: colors.textDim, textAlign: 'center', padding: '40px' }}>
                {circuits.length === 0 && !loading ? 'Create your first circuit to start tracking points.' : 'Pick a circuit on the left.'}
              </div>
            </Card>
          )}

          {/* Status line */}
          {status.message && status.type !== 'idle' && (
            <div style={{
              marginTop: spacing.sm, padding: '6px 12px',
              borderRadius: borderRadius.md,
              color: status.type === 'error' ? colors.error : colors.textFaint,
              backgroundColor: status.type === 'error' ? colors.dangerSoft : 'transparent',
              fontSize: fontSize.xs,
              border: status.type === 'error' ? `1px solid ${colors.dangerLine}` : '1px solid transparent',
            }}>
              {status.message}
            </div>
          )}
        </div>
      </div>

      {/* Dialogs */}
      <CircuitDialog isOpen={dialogOpen} onClose={() => setDialogOpen(false)} onCircuitCreated={loadCircuits} />
      <CircuitPointsDialog isOpen={pointsDialogOpen} onClose={() => setPointsDialogOpen(false)} circuitId={selectedCircuit?.id || 0} circuitName={selectedCircuit?.name || ''} onSave={() => {
        setStatus({ type: 'success', message: 'Points configuration updated' });
        loadCircuitDetails(selectedCircuit?.id || 0);
        loadTiers(selectedCircuit?.id || 0);
        setLeaderboardData([]);
        setLeaderboardRegion(null);
      }} />
      <CircuitRegionRulesDialog isOpen={regionRulesDialogOpen} onClose={() => setRegionRulesDialogOpen(false)} circuitId={selectedCircuit?.id || 0} circuitName={selectedCircuit?.name || ''} regions={regions} tiers={tiers} onSave={() => {
        setStatus({ type: 'success', message: 'Region rules updated' });
        loadTiers(selectedCircuit?.id || 0);
        setLeaderboardData([]);
        setLeaderboardRegion(null);
      }} />
      <CircuitEditGamesDialog isOpen={editGamesDialogOpen} onClose={() => setEditGamesDialogOpen(false)} circuitId={selectedCircuit?.id || 0} circuitName={selectedCircuit?.name || ''} currentGames={circuitGames.map(g => g.game_id)} onSaved={() => {
        loadCircuitDetails(selectedCircuit?.id || 0);
        setStatus({ type: 'success', message: 'Games updated' });
      }} />
      <CircuitAddEventDialog isOpen={addEventDialogOpen} onClose={() => setAddEventDialogOpen(false)} circuitId={selectedCircuit?.id || 0} circuitName={selectedCircuit?.name || ''} gameId={circuitGames.length > 0 ? circuitGames[0].game_id : undefined} onEventAdded={() => {
        setStatus({ type: 'success', message: 'Event added to circuit' });
        loadCircuitDetails(selectedCircuit?.id || 0);
      }} />
      <CircuitAddCustomEventDialog isOpen={customEventDialogOpen} onClose={() => setCustomEventDialogOpen(false)} circuitId={selectedCircuit?.id || 0} circuitName={selectedCircuit?.name || ''} gameId={circuitGames.length > 0 ? circuitGames[0].game_id : undefined} tiers={tiers} regions={regions} onEventAdded={() => {
        setStatus({ type: 'success', message: 'Custom event added to circuit' });
        loadCircuitDetails(selectedCircuit?.id || 0);
      }} />
      <EventEditDialog isOpen={editEventDialogOpen} onClose={() => { setEditEventDialogOpen(false); setSelectedEventForEdit(null); }} event={selectedEventForEdit} circuitId={selectedCircuit?.id || 0} tiers={tiers} regions={regions} showRegion={usesRegions} onSaved={() => {
        loadCircuitDetails(selectedCircuit?.id || 0);
        loadRegions();
        setStatus({ type: 'success', message: 'Event updated' });
      }} />
      <CircuitExportDialog separateAutoQualified={separateAutoQualified} onExportGraphic={async (data) => {
        try {
          // @ts-ignore
          const result = await window.electronAPI.circuit.exportGraphicData(selectedCircuit?.id || 0, data);
          if (result.success) {
            const blob = new Blob([result.data], { type: 'text/csv;charset=utf-8;' });
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = result.fileName;
            link.click();
            URL.revokeObjectURL(link.href);
            setStatus({ type: 'success', message: 'Exported graphic CSV' });
          } else { setStatus({ type: 'error', message: `Export failed: ${result.message}` }); }
        } catch (err: any) { setStatus({ type: 'error', message: `Error: ${err.message}` }); }
      }} isOpen={exportDialogOpen} onClose={() => setExportDialogOpen(false)} circuitId={selectedCircuit?.id || 0} circuitName={selectedCircuit?.name || ''} leaderboardData={leaderboardData} gameId={circuitGames.length > 0 ? circuitGames[0].game_id : undefined} gameName={circuitGames.length > 0 ? circuitGames[0].name : undefined} onExport={async (exportData) => {
        try { // @ts-ignore
          const result = await window.electronAPI.circuit.exportLeaderboardData(selectedCircuit?.id || 0, exportData);
          if (result.success) {
            const blob = new Blob([result.data], { type: 'text/csv;charset=utf-8;' });
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = result.fileName;
            link.click();
            URL.revokeObjectURL(link.href);
            setStatus({ type: 'success', message: 'Exported' });
          } else { setStatus({ type: 'error', message: `Export failed: ${result.message}` }); }
        } catch (err) { setStatus({ type: 'error', message: `Error: ${err.message}` }); }
      }} />
    </div>
  );
}
