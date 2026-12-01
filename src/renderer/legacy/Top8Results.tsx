// @ts-nocheck — kept from the previous version; typed checks are relaxed for these screens.
// src/components/Top8Results.tsx
import React, { useState, useEffect } from 'react';
import { Button } from '@mantine/core';
import { IconCopy, IconDownload, IconRefresh } from '@tabler/icons-react';
import { colors, spacing, borderRadius, fontSize, display } from './styles';
import Bracket, { BracketSlotData, Character, CharacterPicker } from './Bracket';
import { useApp } from '../lib/app-context';
import { PhasePicker, defaultPhase } from './PhasePicker';
import { PointsSwitch, PostPreview, resultsPost, usePostSettings, withFlags } from './posts';
import Top8Studio from '../studio/Top8Studio';

interface Tournament {
  tournament_id: number;
  name: string;
  slug?: string;
  start_at?: number;
  end_at?: number;
}

interface Event {
  event_id: number;
  name: string;
  game_id: number;
  game_name?: string;
}

interface Game {
  startgg_id: number;
  name: string;
  abbr: string;
}

interface Circuit {
  id: number;
  name: string;
}

interface Phase {
  phase_name: string;
  phase_group: string;
  label: string;
}

const PLACEMENTS = ['1st', '2nd', '3rd', '4th', '5th', '5th', '7th', '7th'];
// Used in the copied announcement text, which is meant for social posts.
const PLACEMENT_MEDALS: { [key: string]: string } = {
  '1st': '🏆', '2nd': '🥈', '3rd': '🥉', '4th': '4️⃣', '5th': '5️⃣', '7th': '7️⃣',
};

const isCustomTournament = (t: Tournament): boolean => {
  return t.slug?.startsWith('custom_') || false;
};

const emptySlotData = (): BracketSlotData => ({
  playerId: null,
  playerName: '',
  characterId: null,
  characterName: '',
  country: '',
  points: 0,
});

// Maps the display order (1st, 2nd, 3rd, 4th, 5th, 5th, 7th, 7th)
// to the bracket seed order expected by the Bracket component:
// [0]=1st, [1]=4th, [2]=2nd, [3]=3rd, [4]=5th_A, [5]=7th_A, [6]=5th_B, [7]=7th_B
const DISPLAY_TO_BRACKET_IDX = [0, 2, 3, 1, 4, 6, 5, 7];

export default function Top8Results() {
  const app = useApp();
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [selectedTournament, setSelectedTournament] = useState<number | null>(null);
  const [games, setGames] = useState<Game[]>([]);
  const [selectedGame, setSelectedGame] = useState<number | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<number | null>(null);
  const [phases, setPhases] = useState<Phase[]>([]);
  const [selectedPhase, setSelectedPhase] = useState<string | null>(null);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [inputs, setInputs] = useState<BracketSlotData[]>(Array(8).fill(null).map(emptySlotData));
  const [exportData, setExportData] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState({ type: 'idle', message: '' });
  const [tournamentName, setTournamentName] = useState('');
  const [gameName, setGameName] = useState('');
  const [circuits, setCircuits] = useState<Circuit[]>([]);
  const [selectedCircuit, setSelectedCircuit] = useState<number | null>(null);
  const [isProTour, setIsProTour] = useState(false);
  const [tierName, setTierName] = useState('');
  const [pointsConfig, setPointsConfig] = useState<{ [key: string]: number }>({});
  const [playersList, setPlayersList] = useState<{ discriminator: string; gamertag: string }[]>([]);
  const [autoFilled, setAutoFilled] = useState(false);

  const [showPastTournaments, setShowPastTournaments] = useState(false);
  const [showCustomTournaments, setShowCustomTournaments] = useState(false);

  useEffect(() => {
    loadTournaments();
    loadGames();
    loadCircuits();
  }, []);

  const loadTournaments = async () => {
    try {
      // @ts-ignore
      const result = await window.electronAPI.tournament.getTournaments({ limit: 200 });
      if (result) setTournaments(result);
    } catch (err) { console.error(err); }
  };
  const loadGames = async () => {
    try {
      // @ts-ignore
      const result = await window.electronAPI.tournament.getActiveGames();
      if (result) setGames(result);
    } catch (err) { console.error(err); }
  };
  const loadCircuits = async () => {
    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.getCircuits();
      if (result) setCircuits(result);
    } catch (err) { console.error(err); }
  };

  const filterTournaments = (list: Tournament[]): Tournament[] => {
    const now = Math.floor(Date.now() / 1000);
    return list.filter(t => {
      if (t.start_at && t.start_at > now) return false;
      if (isCustomTournament(t) && !showCustomTournaments) return false;
      if (t.end_at && t.end_at < now) return showPastTournaments;
      return true;
    });
  };
  const filteredTournaments = filterTournaments(tournaments);

  useEffect(() => {
    if (selectedTournament && !filteredTournaments.some(t => t.tournament_id === selectedTournament)) {
      setSelectedTournament(null);
      setSelectedEvent(null);
      setSelectedPhase(null);
      setPhases([]);
      setPlayersList([]);
      setAutoFilled(false);
    }
  }, [showPastTournaments, showCustomTournaments]);

  useEffect(() => {
    if (selectedTournament) {
      loadEvents(selectedTournament);
      const tournament = tournaments.find(t => t.tournament_id === selectedTournament);
      if (tournament) setTournamentName(tournament.name);
    }
  }, [selectedTournament]);

  const loadEvents = async (tournamentId: number) => {
    try {
      // @ts-ignore
      const result = await window.electronAPI.tournament.getTournament(tournamentId);
      if (result && result.events) {
        setEvents(result.events);
        if (result.events.length > 0) {
          const firstEvent = result.events[0];
          setSelectedEvent(firstEvent.event_id);
          if (firstEvent.game_id) {
            setSelectedGame(firstEvent.game_id);
            const game = games.find(g => g.startgg_id === firstEvent.game_id);
            if (game) setGameName(game.name);
            loadCharacters(firstEvent.game_id);
          }
        }
      }
    } catch (err) { console.error(err); }
  };

  useEffect(() => { if (selectedEvent) loadPhases(selectedEvent); }, [selectedEvent]);

  const loadPhases = async (eventId: number) => {
    try {
      // @ts-ignore
      const result = await window.electronAPI.top8.getPhases(eventId);
      if (result && result.length > 0) {
        setPhases(result);
        setSelectedPhase(defaultPhase(result));
      } else {
        setPhases([]);
        setSelectedPhase(null);
      }
    } catch (err) { setPhases([]); }
  };

  useEffect(() => {
    if (selectedEvent && selectedPhase) {
      loadPlayersForPhase();
    }
  }, [selectedEvent, selectedPhase]);

  useEffect(() => {
    if (selectedEvent && selectedPhase && !autoFilled) {
      loadTop8FromStandings();
    }
  }, [selectedEvent, selectedPhase]);

  const loadPlayersForPhase = async () => {
    if (!selectedEvent || !selectedPhase) return;
    const [phaseName, phaseGroup] = selectedPhase.split('|');
    try {
      // @ts-ignore
      const result = await window.electronAPI.top8.getPlayersForPhase(selectedEvent, phaseName, phaseGroup);
      if (result) setPlayersList(result);
    } catch (err) { console.error(err); }
  };

  useEffect(() => {
    if (selectedGame) {
      loadCharacters(selectedGame);
      loadPointsConfig();
    }
  }, [selectedGame]);

  const loadCharacters = async (gameId: number) => {
    try {
      // @ts-ignore
      const result = await window.electronAPI.top8.getCharacters(gameId);
      if (result) setCharacters(result);
    } catch (err) { console.error(err); }
  };

  const loadPointsConfig = async () => {
    if (!selectedCircuit || !selectedEvent) return;
    try {
      // @ts-ignore
      const result = await window.electronAPI.top8.getPointsForEvent(selectedCircuit, selectedEvent);
      if (result) {
        const config: { [key: string]: number } = {};
        for (const row of result) config[row.placement] = row.points;
        setPointsConfig(config);
      }
    } catch (err) { console.error(err); }
  };

  const loadTop8FromStandings = async () => {
    if (!selectedEvent || !selectedGame) return;
    setLoading(true);
    setStatus({ type: 'loading', message: 'Loading Top 8 from standings…' });

    try {
      // @ts-ignore
      const result = await window.electronAPI.top8.getEventStandings(selectedEvent);
      if (!result || result.length < 8) {
        setStatus({ type: 'error', message: `Only ${result?.length || 0} players found. Need 8.` });
        setLoading(false);
        return;
      }

      const newInputs: BracketSlotData[] = [];
      for (let i = 0; i < 8; i++) {
        const player = result[i];
        let charId: number | null = null;
        let charName = '';
        try {
          // @ts-ignore
          const char = await window.electronAPI.top8.getPlayerCharacterForEvent(player.discriminator, selectedEvent, selectedGame);
          if (char) { charId = char.id; charName = char.name; }
        } catch (e) { /* ignore */ }

        const bracketIdx = DISPLAY_TO_BRACKET_IDX[i];
        const placement = PLACEMENTS[i]; // Display order 1,2,3,4,5,5,7,7
        
        // Fill the array in bracket order
        // We'll assemble it sequentially since newInputs is pushed in display order
        // but the bracket needs them in seed order.
        // Actually, newInputs is an array of 8. Let's just create an array of 8 and assign by bracketIdx.
        if (!newInputs[bracketIdx]) newInputs[bracketIdx] = emptySlotData();
        
        newInputs[bracketIdx] = {
          playerId: player.discriminator,
          playerName: player.gamertag || player.discriminator,
          characterId: charId,
          characterName: charName,
          country: player.country || '',
          points: pointsConfig[placement] || 0,
        };
      }

      // Ensure all 8 indices are populated (in case of sparse array)
      for (let i = 0; i < 8; i++) {
        if (!newInputs[i]) newInputs[i] = emptySlotData();
      }

      setInputs(newInputs);
      setAutoFilled(true);
      setStatus({ type: 'success', message: 'Top 8 loaded from standings.' });
    } catch (err: any) {
      setStatus({ type: 'error', message: `Error: ${err.message}` });
    } finally {
      setLoading(false);
    }
  };

  // We map from the UI row (0-7) to the bracket array index
  const handlePlayerChange = (displayIdx: number, playerId: string) => {
    const bracketIdx = DISPLAY_TO_BRACKET_IDX[displayIdx];
    const player = playersList.find(p => p.discriminator === playerId);
    const newInputs = [...inputs];
    newInputs[bracketIdx] = {
      ...newInputs[bracketIdx],
      playerId: playerId || null,
      playerName: player?.gamertag || '',
    };
    setInputs(newInputs);
  };

  const handleCharacterChange = async (displayIdx: number, character: Character | null) => {
    const bracketIdx = DISPLAY_TO_BRACKET_IDX[displayIdx];
    const newInputs = [...inputs];
    newInputs[bracketIdx] = {
      ...newInputs[bracketIdx],
      characterId: character?.id ?? null,
      characterName: character?.name || '',
    };
    setInputs(newInputs);

    const slot = newInputs[bracketIdx];
    if (slot.playerId && selectedGame && character) {
      try {
        // @ts-ignore
        await window.electronAPI.player.saveCharacter(slot.playerId, selectedGame, character.name);
      } catch (err) { /* silent */ }
    }
  };

  const clearAll = async () => {
    const { confirmed } = await app.confirm({ title: 'Clear all 8 slots?', message: 'Players and characters in the results are removed. Characters already saved to players stay saved.', confirmLabel: 'Clear slots', danger: true });
    if (!confirmed) return;
    setInputs(Array(8).fill(null).map(emptySlotData));
    setAutoFilled(false);
    setExportData([]);
    setStatus({ type: 'idle', message: 'Slots cleared' });
  };

  const loadPlayerData = async () => {
    for (const slot of inputs) {
      if (!slot.playerId) {
        setStatus({ type: 'error', message: 'Please fill all 8 player slots first.' });
        return;
      }
    }
    setLoading(true);
    setStatus({ type: 'loading', message: 'Loading player data…' });

    try {
      const playerData: any[] = [];
      // Iterate in display order so the export is sorted 1st to 7th
      for (let i = 0; i < 8; i++) {
        const bracketIdx = DISPLAY_TO_BRACKET_IDX[i];
        const slot = inputs[bracketIdx];
        
        // @ts-ignore
        const player = await window.electronAPI.player.getPlayer(slot.playerId);
        const country = player?.custom_country || player?.country || '';
        const char = characters.find(c => c.id === slot.characterId);
        const social = player?.custom_twitter || player?.twitter || '';
        const placement = PLACEMENTS[i];

        playerData.push({
          placement,
          name: slot.playerName,
          social: social ? `@${social}` : '',
          country,
          flag: '',
          character: char?.name || '',
          character_image: char?.full_image_path || char?.image_url || '',
          points: pointsConfig[placement] || 0,
        });
      }

      const flagged = await withFlags(playerData);
      setExportData(flagged);
      setStatus({ type: 'success', message: 'Data loaded for 8 players' });
      return flagged;
    } catch (err: any) {
      setStatus({ type: 'error', message: `Error: ${err.message}` });
    } finally {
      setLoading(false);
    }
  };

  const handleExport = async (data: any[] = exportData) => {
    if (data.length !== 8) {
      setStatus({ type: 'error', message: 'Please load player data first.' });
      return;
    }
    try {
      // @ts-ignore
      const result = await window.electronAPI.top8.exportResults({
        players: data,
        tournamentName,
        gameName,
        logoPath: '',
        gameLogoPath: '',
      });
      if (result.success) {
        const blob = new Blob([result.data], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = result.fileName;
        link.click();
        URL.revokeObjectURL(link.href);
        setStatus({ type: 'success', message: 'Exported' });
      } else {
        setStatus({ type: 'error', message: `Export failed: ${result.message}` });
      }
    } catch (err: any) {
      setStatus({ type: 'error', message: `Error: ${err.message}` });
    }
  };

  // Loads fresh player data and exports it in one go.
  const autoExport = async () => {
    const data = await loadPlayerData();
    if (data && data.length === 8) await handleExport(data);
  };

  // The tour this event counts for is detected from the circuits it belongs
  // to, so its points load (and show in the post) without any extra setup.
  const post = usePostSettings(selectedEvent, null, true);
  const [showPoints, setShowPoints] = useState(false);
  const tourId = post.circuit?.id ?? null;
  useEffect(() => {
    setSelectedCircuit(tourId);
    setIsProTour(!!tourId);
    setShowPoints(!!tourId);
    if (!tourId) setPointsConfig({});
  }, [tourId, selectedEvent]);

  // Keep loaded players' points in step with the tour's points table.
  useEffect(() => {
    setExportData((prev) => (prev.length ? prev.map((p) => ({ ...p, points: pointsConfig[p.placement] || 0 })) : prev));
  }, [pointsConfig]);
  const resultsText =
    exportData.length === 8
      ? resultsPost({
          game: gameName,
          tournament: tournamentName,
          hashtags: post.hashtags,
          winner: { name: exportData[0]?.name, social: exportData[0]?.social },
          players: exportData,
          notes: post.notes,
          showPoints,
        })
      : '';

  // Writes Top 8 - Results.csv, Top 8 - Champion.csv and Top 8 - Event.csv for the Affinity v2 file.
  const sendToAffinity = async () => {
    const data = exportData.length === 8 ? exportData : await loadPlayerData();
    if (!data || data.length !== 8) return;
    try {
      // @ts-ignore
      const r = await window.electronAPI.top8.writeGraphics({ kind: 'results', eventId: selectedEvent, tournament: tournamentName, gameName, hashtags: post.hashtags, players: data, notes: post.notes });
      if (r?.success && r.warning) setStatus({ type: 'error', message: r.warning });
      else if (r?.success) setStatus({ type: 'success', message: `Sent to Affinity: ${r.files.join(', ')}. Refresh then Generate.` });
      else setStatus({ type: 'error', message: `Could not write the files: ${r?.message}` });
    } catch (err: any) {
      setStatus({ type: 'error', message: `Could not write the files: ${err?.message || err}` });
    }
  };

  const copyResultsText = () => {
    if (!resultsText) return;
    navigator.clipboard.writeText(resultsText);
    setStatus({ type: 'success', message: 'Copied to clipboard' });
  };

  useEffect(() => {
    if (isProTour && selectedCircuit && selectedEvent) loadPointsConfig();
  }, [isProTour, selectedCircuit, selectedEvent]);

  // ─────────────────────────────────────────────────────────────
  // Render the Standings Input box
  // ─────────────────────────────────────────────────────────────
  const renderStandingsInput = () => {
    return (
      <div style={{ marginBottom: spacing.lg }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginBottom: spacing.sm }}>
          <span style={{ ...display, color: colors.text, fontSize: '16px', fontWeight: 600 }}>
            Final standings
          </span>
          <span style={{ color: colors.textFaint, fontSize: fontSize.xs }}>Filled from the event, change anything that is wrong</span>
        </div>
        
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: spacing.md, marginBottom: spacing.md }}>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((displayIdx) => {
            const bracketIdx = DISPLAY_TO_BRACKET_IDX[displayIdx];
            const slot = inputs[bracketIdx];
            const placement = PLACEMENTS[displayIdx];
            const isTop3 = displayIdx < 3;
            const isTie = placement === '5th' || placement === '7th';
            
            // Distinguish between Tie A and Tie B for the label
            let subLabel = '';
            if (placement === '5th') {
              subLabel = displayIdx === 4 ? ' (A)' : ' (B)';
            } else if (placement === '7th') {
              subLabel = displayIdx === 6 ? ' (A)' : ' (B)';
            }

            return (
              <div
                key={displayIdx}
                style={{
                  backgroundColor: colors.background,
                  borderRadius: borderRadius.md,
                  padding: spacing.md,
                  border: `1px solid ${displayIdx === 0 ? colors.goldLine : colors.borderLight}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                {/* Header */}
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                  <span className="rank-num" data-medal={displayIdx < 3 ? displayIdx + 1 : undefined} style={{ fontSize: '22px' }}>
                    {placement}
                  </span>
                  {subLabel && <span style={{ color: colors.textFaint, fontSize: fontSize.xs }}>{subLabel.trim()}</span>}
                  {isProTour && pointsConfig[placement] !== undefined && (
                    <span style={{ color: colors.azureText, fontSize: '11px', marginLeft: 'auto' }}>
                      {pointsConfig[placement]} pts
                    </span>
                  )}
                </div>

                {/* Player Select */}
                <select
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    backgroundColor: colors.surface,
                    color: colors.text,
                    border: `1px solid ${colors.border}`,
                    borderRadius: borderRadius.sm,
                    fontSize: fontSize.sm,
                    outline: 'none',
                    cursor: 'pointer',
                  }}
                  value={slot.playerId || ''}
                  onChange={(e) => handlePlayerChange(displayIdx, e.target.value)}
                >
                  <option value="">Select a player</option>
                  {playersList.map(p => (
                    <option key={p.discriminator} value={p.discriminator}>{p.gamertag}</option>
                  ))}
                </select>

                {/* Character Picker */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ color: colors.textDim, fontSize: '12px', flexShrink: 0 }}>Character</span>
                  <div style={{ flex: 1 }}>
                    <CharacterPicker
                      characters={characters}
                      selectedId={slot.characterId}
                      onSelect={(c) => handleCharacterChange(displayIdx, c)}
                      disabled={!selectedGame}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div style={{ maxWidth: '1400px', margin: '0 auto' }}>
      {/* Filters */}
      <div style={{ display: 'flex', alignItems: 'center', gap: spacing.md, marginBottom: spacing.sm, flexWrap: 'wrap' }}>
        <label style={{ color: colors.textDim, fontSize: fontSize.sm, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px', backgroundColor: colors.background, borderRadius: borderRadius.md, border: `1px solid ${colors.border}` }}>
          <input type="checkbox" checked={showPastTournaments} onChange={(e) => setShowPastTournaments(e.target.checked)} style={{ accentColor: colors.primary }} />
          Include past tournaments
        </label>
        <label style={{ color: colors.textDim, fontSize: fontSize.sm, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px', backgroundColor: colors.background, borderRadius: borderRadius.md, border: `1px solid ${colors.border}` }}>
          <input type="checkbox" checked={showCustomTournaments} onChange={(e) => setShowCustomTournaments(e.target.checked)} style={{ accentColor: colors.primary }} />
          Include custom tournaments
        </label>
      </div>

      {/* Selectors */}
      <div style={{ display: 'flex', gap: spacing.md, marginBottom: spacing.md, flexWrap: 'wrap' }}>
        <div style={{ flex: 2, minWidth: '200px' }}>
          <label style={{ color: colors.textDim, fontSize: fontSize.xs, display: 'block', marginBottom: '4px' }}>Tournament</label>
          <select
            style={{ width: '100%', padding: '10px 12px', backgroundColor: colors.background, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.md, fontSize: fontSize.sm, outline: 'none' }}
            value={selectedTournament || ''}
            onChange={(e) => {
              setSelectedTournament(parseInt(e.target.value));
              setSelectedEvent(null); setSelectedPhase(null); setPhases([]); setPlayersList([]);
              setInputs(Array(8).fill(null).map(emptySlotData)); setAutoFilled(false); setExportData([]);
            }}
          >
            <option value="">Select a tournament</option>
            {filteredTournaments.map(t => <option key={t.tournament_id} value={t.tournament_id}>{t.name}{isCustomTournament(t) ? ' (Custom)' : ''}</option>)}
          </select>
        </div>

        <div style={{ flex: 1, minWidth: '150px' }}>
          <label style={{ color: colors.textDim, fontSize: fontSize.xs, display: 'block', marginBottom: '4px' }}>Event</label>
          <select
            style={{ width: '100%', padding: '10px 12px', backgroundColor: colors.background, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.md, fontSize: fontSize.sm, outline: 'none' }}
            value={selectedEvent || ''}
            onChange={(e) => {
              const eventId = parseInt(e.target.value);
              setSelectedEvent(eventId);
              const event = events.find(ev => ev.event_id === eventId);
              if (event && event.game_id) {
                setSelectedGame(event.game_id);
                const game = games.find(g => g.startgg_id === event.game_id);
                if (game) setGameName(game.name);
                loadCharacters(event.game_id);
              }
              setSelectedPhase(null); setPhases([]); setPlayersList([]);
              setInputs(Array(8).fill(null).map(emptySlotData)); setAutoFilled(false); setExportData([]);
            }}
          >
            <option value="">Select an event</option>
            {events.map(e => <option key={e.event_id} value={e.event_id}>{e.name}</option>)}
          </select>
        </div>

        <PhasePicker phases={phases} value={selectedPhase} onChange={(v) => { setSelectedPhase(v); setAutoFilled(false); }} />
      </div>

      {status.message && (
        <div style={{ padding: spacing.sm, borderRadius: borderRadius.md, marginBottom: spacing.md, backgroundColor: status.type === 'error' ? colors.dangerSoft : status.type === 'success' ? colors.mintSoft : colors.azureSoft, color: status.type === 'error' ? colors.error : status.type === 'success' ? colors.mint : colors.azureText, border: `1px solid ${status.type === 'error' ? colors.dangerLine : status.type === 'success' ? colors.mintLine : colors.azureLine}`, fontSize: fontSize.sm }}>
          {status.message}
        </div>
      )}

      {/* ── Standings Input Box ── */}
      {renderStandingsInput()}

      {selectedEvent && post.fields}

      {/* Action buttons */}
      <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center', marginBottom: spacing.md }}>
        <Button leftSection={<IconDownload size={16} />} onClick={sendToAffinity} loading={loading} disabled={!selectedEvent} title="Write Top 8 - Results.csv, Top 8 - Champion.csv and Top 8 - Event.csv to Pictures\AFGC 2026 v2\csv\v2">
          Send to Affinity
        </Button>
        <Button variant="default" leftSection={<IconDownload size={16} />} onClick={autoExport} loading={loading} disabled={!selectedEvent}>
          Export CSV
        </Button>
        <Button variant="default" onClick={loadPlayerData} disabled={loading}>
          Load player data
        </Button>
        <Button variant="default" leftSection={<IconCopy size={16} />} onClick={copyResultsText} disabled={exportData.length !== 8}>
          Copy results text
        </Button>
        <div style={{ flex: 1 }} />
        <Button variant="subtle" color="gray" leftSection={<IconRefresh size={16} />} onClick={loadTop8FromStandings} disabled={loading || !selectedEvent}>
          Refill from standings
        </Button>
        <Button variant="subtle" color="gray" onClick={clearAll}>
          Clear all
        </Button>
      </div>

      {exportData.length === 8 && (
        <div style={{ marginTop: spacing.md, padding: spacing.md, backgroundColor: colors.background, borderRadius: borderRadius.md, border: `1px solid ${colors.borderLight}` }}>
          <div style={{ color: colors.textDim, fontSize: fontSize.xs, marginBottom: spacing.sm }}>
            Ready to export: {exportData.length} players
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px 16px' }}>
            {exportData.map((p, i) => (
              <div key={i} style={{ fontSize: fontSize.sm, color: colors.text, minWidth: 0 }}>
                <span style={{ ...display, color: colors.textFaint, fontWeight: 700, marginRight: '6px' }}>{p.placement}</span>
                <span style={{ ...display, fontWeight: 600 }}>{p.name}</span>
                {p.character && <span style={{ color: colors.textDim }}> ({p.character})</span>}
                {p.points > 0 && <span style={{ color: colors.azureText }}> {p.points} pts</span>}
              </div>
            ))}
          </div>
          {exportData.some((p) => p.points > 0) && (
            <div style={{ marginTop: spacing.md }}>
              <PointsSwitch checked={showPoints} onChange={setShowPoints} />
            </div>
          )}
          <PostPreview text={resultsText} players={exportData} />
        </div>
      )}

      {/* The app-drawn graphic, in your themes */}
      {exportData.length === 8 && (
        <div style={{ marginTop: spacing.md }}>
          <Top8Studio kind="results" eventId={selectedEvent} tournament={tournamentName} gameName={gameName} players={exportData} hashtags={post.hashtags} notes={post.notes} />
        </div>
      )}
    </div>
  );
}
