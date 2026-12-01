// @ts-nocheck — kept from the previous version; typed checks are relaxed for these screens.
// src/components/Top8Maker.tsx
import React, { useState, useEffect } from 'react';
import { Button } from '@mantine/core';
import { IconCopy, IconDownload, IconRefresh } from '@tabler/icons-react';
import { colors, spacing, borderRadius, fontSize, display } from './styles';
import Bracket, { BracketSlotData, Character } from './Bracket';
import { useApp } from '../lib/app-context';
import { PhasePicker, defaultPhase } from './PhasePicker';
import { PostPreview, top8Announcement, usePostSettings, withFlags } from './posts';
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

interface Phase {
  phase_name: string;
  phase_group: string;
  label: string;
}

const SLOT_LABELS = [
  'Winners Semi 1 P1', 'Winners Semi 1 P2',
  'Winners Semi 2 P1', 'Winners Semi 2 P2',
  'Losers Semi 1 P1', 'Losers Semi 1 P2',
  'Losers Semi 2 P1', 'Losers Semi 2 P2',
];

const isCustomTournament = (t: Tournament): boolean => {
  return t.slug?.startsWith('custom_') || false;
};

const emptySlotData = (): BracketSlotData => ({
  playerId: null,
  playerName: '',
  characterId: null,
  characterName: '',
  country: '',
});

export default function Top8Maker() {
  const app = useApp();
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [selectedTournament, setSelectedTournament] = useState<number | null>(null);
  const [games, setGames] = useState<Game[]>([]);
  const [selectedGame, setSelectedGame] = useState<number | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<number | null>(null);
  const [phases, setPhases] = useState<Phase[]>([]);
  const [selectedPhase, setSelectedPhase] = useState<string | null>(null);
  const [players, setPlayers] = useState<{ discriminator: string; gamertag: string }[]>([]);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [inputs, setInputs] = useState<BracketSlotData[]>(Array(8).fill(null).map(emptySlotData));
  const [exportData, setExportData] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState({ type: 'idle', message: '' });
  const [tournamentName, setTournamentName] = useState('');
  const [gameName, setGameName] = useState('');
  const [autoFilled, setAutoFilled] = useState(false);

  const [showPastTournaments, setShowPastTournaments] = useState(false);
  const [showCustomTournaments, setShowCustomTournaments] = useState(false);

  useEffect(() => {
    loadTournaments();
    loadGames();
  }, []);

  const loadTournaments = async () => {
    try {
      // @ts-ignore
      const result = await window.electronAPI.tournament.getTournaments({ limit: 200 });
      if (result) setTournaments(result);
    } catch (err) {
      console.error('Error loading tournaments:', err);
    }
  };

  const loadGames = async () => {
    try {
      // @ts-ignore
      const result = await window.electronAPI.tournament.getActiveGames();
      if (result) setGames(result);
    } catch (err) {
      console.error('Error loading games:', err);
    }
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
      resetAll();
    }
  }, [showPastTournaments, showCustomTournaments]);

  const resetAll = () => {
    setSelectedTournament(null);
    setSelectedEvent(null);
    setSelectedPhase(null);
    setPhases([]);
    setPlayers([]);
    setInputs(Array(8).fill(null).map(emptySlotData));
    setAutoFilled(false);
    setExportData([]);
  };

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
    } catch (err) {
      console.error('Error loading events:', err);
    }
  };

  useEffect(() => {
    if (selectedEvent) loadPhases(selectedEvent);
  }, [selectedEvent]);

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
    } catch (err) {
      console.error('Error loading phases:', err);
      setPhases([]);
    }
  };

  useEffect(() => {
    if (selectedEvent && selectedPhase && selectedGame) {
      loadPlayersAndCharacters();
    }
  }, [selectedEvent, selectedPhase, selectedGame]);

  useEffect(() => {
    if (selectedEvent && selectedPhase && !autoFilled) {
      autoFillFromStandings();
    }
  }, [selectedEvent, selectedPhase]);

  const loadPlayersAndCharacters = async () => {
    setLoading(true);
    try {
      const [phaseName, phaseGroup] = (selectedPhase || '|').split('|');
      // @ts-ignore
      const playersResult = await window.electronAPI.top8.getPlayersForPhase(selectedEvent, phaseName, phaseGroup);
      if (playersResult) setPlayers(playersResult);
      // @ts-ignore
      const charsResult = await window.electronAPI.top8.getCharacters(selectedGame);
      if (charsResult) setCharacters(charsResult);
    } catch (err) {
      console.error('Error loading players/characters:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadCharacters = async (gameId: number) => {
    try {
      // @ts-ignore
      const result = await window.electronAPI.top8.getCharacters(gameId);
      if (result) setCharacters(result);
    } catch (err) {
      console.error('Error loading characters:', err);
    }
  };

  // Fills the bracket from the chosen start.gg bracket's matches (works
  // before it is played); falls back to the event's standings.
  const fillFromBracket = async (): Promise<boolean> => {
    if (!selectedEvent || !selectedPhase) return false;
    const [phaseName, phaseGroup] = selectedPhase.split('|');
    // @ts-ignore
    const slots = await window.electronAPI.top8.getBracketSlots(selectedEvent, phaseName, phaseGroup);
    if (!slots || slots.length !== 8 || slots.some((x: any) => !x)) return false;
    const newInputs: BracketSlotData[] = [];
    for (const player of slots) {
      let charId: number | null = null;
      let charName = '';
      try {
        // @ts-ignore
        const char = await window.electronAPI.top8.getPlayerCharacterForEvent(player.discriminator, selectedEvent, selectedGame);
        if (char) {
          charId = char.id;
          charName = char.name;
        }
      } catch (e) { /* ignore */ }
      newInputs.push({ playerId: player.discriminator, playerName: player.gamertag, characterId: charId, characterName: charName, country: '' });
    }
    setPlayers((current) => {
      const known = new Set(current.map((p) => p.discriminator));
      return [...current, ...slots.filter((p: any) => !known.has(p.discriminator))];
    });
    setInputs(newInputs);
    setAutoFilled(true);
    setStatus({ type: 'success', message: `Top 8 placed from ${phaseName} ${phaseGroup} on start.gg.` });
    return true;
  };

  const autoFillFromStandings = async () => {
    if (!selectedEvent || !selectedGame) return;

    setLoading(true);
    setStatus({ type: 'loading', message: 'Loading Top 8…' });

    try {
      if (await fillFromBracket()) return;
      // @ts-ignore
      const result = await window.electronAPI.top8.getEventStandings(selectedEvent);

      if (!result || result.length < 8) {
        setStatus({
          type: 'error',
          message: `Only ${result?.length || 0} players found. Need 8.`,
        });
        setLoading(false);
        return;
      }

      // Standings come 1st..8th; bracket slots are 1v4, 2v3, 5v7, 5v7.
      const STANDING_FOR_SLOT = [0, 3, 1, 2, 4, 6, 5, 7];
      const newInputs: BracketSlotData[] = [];
      for (let i = 0; i < 8; i++) {
        const player = result[STANDING_FOR_SLOT[i]];
        let charId: number | null = null;
        let charName = '';
        try {
          // @ts-ignore
          const char = await window.electronAPI.top8.getPlayerCharacterForEvent(
            player.discriminator,
            selectedEvent,
            selectedGame
          );
          if (char) {
            charId = char.id;
            charName = char.name;
          }
        } catch (e) { /* ignore */ }

        newInputs.push({
          playerId: player.discriminator,
          playerName: player.gamertag || player.discriminator,
          characterId: charId,
          characterName: charName,
          country: player.country || '',
        });
      }

      setInputs(newInputs);
      setAutoFilled(true);
      setStatus({ type: 'success', message: 'start.gg bracket unavailable, Top 8 filled from standings instead.' });
    } catch (err: any) {
      setStatus({ type: 'error', message: `Error: ${err.message}` });
    } finally {
      setLoading(false);
    }
  };

  const handlePlayerChange = (idx: number, playerId: string) => {
    const player = players.find(p => p.discriminator === playerId);
    const newInputs = [...inputs];
    newInputs[idx] = {
      ...newInputs[idx],
      playerId: playerId || null,
      playerName: player?.gamertag || '',
    };
    setInputs(newInputs);
  };

  const handleCharacterChange = async (idx: number, character: Character | null) => {
    const newInputs = [...inputs];
    newInputs[idx] = {
      ...newInputs[idx],
      characterId: character?.id ?? null,
      characterName: character?.name || '',
    };
    setInputs(newInputs);

    const slot = newInputs[idx];
    if (slot.playerId && selectedGame && character) {
      try {
        // @ts-ignore
        await window.electronAPI.player.saveCharacter(slot.playerId, selectedGame, character.name);
      } catch (err) { /* silent */ }
    }
  };

  const clearAll = async () => {
    const { confirmed } = await app.confirm({ title: 'Clear all 8 slots?', message: 'Players and characters in the bracket are removed. Characters already saved to players stay saved.', confirmLabel: 'Clear slots', danger: true });
    if (!confirmed) return;
    setInputs(Array(8).fill(null).map(emptySlotData));
    setAutoFilled(false);
    setExportData([]);
    setStatus({ type: 'idle', message: 'Slots cleared' });
  };

  const loadPlayerData = async () => {
    for (const slot of inputs) {
      if (!slot.playerId) {
        setStatus({ type: 'error', message: 'Please select all 8 players first.' });
        return;
      }
    }

    setLoading(true);
    setStatus({ type: 'loading', message: 'Loading player data…' });

    try {
      const playerData: any[] = [];
      for (const slot of inputs) {
        // @ts-ignore
        const player = await window.electronAPI.player.getPlayer(slot.playerId);
        const country = player?.custom_country || player?.country || '';
        const char = characters.find(c => c.id === slot.characterId);
        const social = player?.custom_twitter || player?.twitter || '';
        playerData.push({
          name: slot.playerName,
          social: social ? `@${social}` : '',
          country,
          flag: '',
          character: char?.name || '',
          character_image: char?.full_image_path || char?.image_url || '',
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
      const result = await window.electronAPI.top8.exportTop8({
        players: data,
        tournamentName,
        gameName,
        logoPath: '',
        slots: SLOT_LABELS,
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

  const post = usePostSettings(selectedEvent);

  // Writes Top 8 - Matchups.csv and Top 8 - Event.csv for the Affinity v2 file.
  const sendToAffinity = async () => {
    const data = exportData.length === 8 ? exportData : await loadPlayerData();
    if (!data || data.length !== 8) return;
    try {
      // @ts-ignore
      const r = await window.electronAPI.top8.writeGraphics({ kind: 'matchups', eventId: selectedEvent, tournament: tournamentName, gameName, hashtags: post.hashtags, players: data });
      if (r?.success && r.warning) setStatus({ type: 'error', message: r.warning });
      else if (r?.success) setStatus({ type: 'success', message: `Sent to Affinity: ${r.files.join(', ')}. Refresh then Generate.` });
      else setStatus({ type: 'error', message: `Could not write the files: ${r?.message}` });
    } catch (err: any) {
      setStatus({ type: 'error', message: `Could not write the files: ${err?.message || err}` });
    }
  };
  const announcement =
    exportData.length === 8 ? top8Announcement({ game: gameName, tournament: tournamentName, hashtags: post.hashtags, players: exportData }) : '';

  // Slots come in match order (winners semis, then losers round 1), so each
  // pair of slots is one match.
  const copyTop8Text = () => {
    if (!announcement) return;
    navigator.clipboard.writeText(announcement);
    setStatus({ type: 'success', message: 'Copied to clipboard' });
  };

  // Loads fresh player data and exports it in one go. (The old version read
  // the previous state right after loading, so the first click never exported.)
  const autoExport = async () => {
    const data = await loadPlayerData();
    if (data && data.length === 8) await handleExport(data);
  };

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
      {/* Filter row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: spacing.md, marginBottom: spacing.sm, flexWrap: 'wrap' }}>
        <label style={{ color: colors.textDim, fontSize: fontSize.sm, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px', backgroundColor: colors.background, borderRadius: borderRadius.md, border: `1px solid ${colors.border}` }}>
          <input type="checkbox" checked={showPastTournaments} onChange={(e) => setShowPastTournaments(e.target.checked)} style={{ accentColor: colors.primary }} />
          Include past tournaments
        </label>
        <label style={{ color: colors.textDim, fontSize: fontSize.sm, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px', backgroundColor: colors.background, borderRadius: borderRadius.md, border: `1px solid ${colors.border}` }}>
          <input type="checkbox" checked={showCustomTournaments} onChange={(e) => setShowCustomTournaments(e.target.checked)} style={{ accentColor: colors.primary }} />
          Include custom tournaments
        </label>
        <span style={{ color: colors.textDim, fontSize: fontSize.xs }}>
          {filteredTournaments.length} tournament{filteredTournaments.length === 1 ? '' : 's'} shown
        </span>
      </div>

      {/* Tournament / Event / Phase selectors */}
      <div style={{ display: 'flex', gap: spacing.md, marginBottom: spacing.md, flexWrap: 'wrap' }}>
        <div style={{ flex: 2, minWidth: '200px' }}>
          <label style={{ color: colors.textDim, fontSize: fontSize.xs, display: 'block', marginBottom: '4px' }}>Tournament</label>
          <select
            style={{ width: '100%', padding: '10px 12px', backgroundColor: colors.background, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.md, fontSize: fontSize.sm, outline: 'none' }}
            value={selectedTournament || ''}
            onChange={(e) => {
              setSelectedTournament(parseInt(e.target.value));
              setSelectedEvent(null);
              setSelectedPhase(null);
              setPhases([]);
              setPlayers([]);
              setInputs(Array(8).fill(null).map(emptySlotData));
              setAutoFilled(false);
              setExportData([]);
            }}
          >
            <option value="">Select a tournament</option>
            {filteredTournaments.map(t => (
              <option key={t.tournament_id} value={t.tournament_id}>{t.name}{isCustomTournament(t) ? ' (Custom)' : ''}</option>
            ))}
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
              setSelectedPhase(null);
              setPhases([]);
              setPlayers([]);
              setInputs(Array(8).fill(null).map(emptySlotData));
              setAutoFilled(false);
              setExportData([]);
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

      {/* The bracket */}
      <div style={{ overflowX: 'auto', marginBottom: spacing.md }}>
        <Bracket
          inputs={inputs}
          characters={characters}
          players={players}
          editable={true}
          onPlayerChange={handlePlayerChange}
          onCharacterChange={handleCharacterChange}
          showPoints={false}
        />
      </div>

      {selectedEvent && post.fields}

      {/* Action buttons */}
      <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center', marginBottom: spacing.md }}>
        <Button leftSection={<IconDownload size={16} />} onClick={sendToAffinity} loading={loading} disabled={!selectedEvent} title="Write Top 8 - Matchups.csv and Top 8 - Event.csv to Pictures\AFGC 2026 v2\csv\v2">
          Send to Affinity
        </Button>
        <Button variant="default" leftSection={<IconDownload size={16} />} onClick={autoExport} loading={loading} disabled={!selectedEvent}>
          Export CSV
        </Button>
        <Button variant="default" onClick={loadPlayerData} disabled={loading}>
          Load player data
        </Button>
        <Button variant="default" leftSection={<IconCopy size={16} />} onClick={copyTop8Text} disabled={exportData.length !== 8}>
          Copy announcement
        </Button>
        <div style={{ flex: 1 }} />
        <Button variant="subtle" color="gray" leftSection={<IconRefresh size={16} />} onClick={autoFillFromStandings} disabled={loading || !selectedEvent}>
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
                <div style={{ color: colors.textFaint, fontSize: '11px' }}>{SLOT_LABELS[i]}</div>
                <span style={{ ...display, fontWeight: 600 }}>{p.name}</span>
                {p.character && <span style={{ color: colors.textDim }}> ({p.character})</span>}
                {p.country && <span style={{ color: colors.textFaint }}> {p.country}</span>}
              </div>
            ))}
          </div>
          <PostPreview text={announcement} players={exportData} />
        </div>
      )}

      {/* The app-drawn graphic, in your themes */}
      {exportData.length === 8 && (
        <div style={{ marginTop: spacing.md }}>
          <Top8Studio kind="matchups" eventId={selectedEvent} tournament={tournamentName} gameName={gameName} players={exportData} hashtags={post.hashtags} />
        </div>
      )}
    </div>
  );
}