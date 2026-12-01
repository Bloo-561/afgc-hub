// @ts-nocheck — kept from the previous version; typed checks are relaxed for these screens.
// src/components/CircuitAddCustomEventDialog.tsx
import React, { useState, useEffect, useRef } from 'react';
import { colors, spacing, borderRadius, fontSize } from './styles';
import { IconX } from '@tabler/icons-react';
import PasteStandings from './PasteStandings';

interface CustomPlayer {
  discriminator: string;
  gamertag: string;
  placement: number;
}

interface PlayerSuggestion {
  discriminator: string;
  gamertag: string;
  prefix: string;
  country: string;
}

interface CircuitAddCustomEventDialogProps {
  isOpen: boolean;
  onClose: () => void;
  circuitId: number;
  circuitName: string;
  gameId?: number;
  tiers: string[];
  regions: string[];
  onEventAdded: () => void;
}

// ── Tier to placement mapping ──
const TIER_PLACEMENTS: { [key: string]: number } = {
  '5*': 8,
  '4*': 8,
  '3*': 8,
  '2*': 3,
  '1*': 1,
};

const DEFAULT_PLACEMENTS = 8;

export function CircuitAddCustomEventDialog({
  isOpen,
  onClose,
  circuitId,
  circuitName,
  gameId,
  tiers,
  regions,
  onEventAdded,
}: CircuitAddCustomEventDialogProps) {
  const [tournamentName, setTournamentName] = useState('');
  const [eventName, setEventName] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [selectedGame, setSelectedGame] = useState<number | null>(gameId || null);
  const [circuitGames, setCircuitGames] = useState<any[]>([]);
  const [players, setPlayers] = useState<CustomPlayer[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlayerSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedTier, setSelectedTier] = useState<string>(tiers[0] || '');
  const [selectedRegion, setSelectedRegion] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState({ type: 'idle', message: '' });
  const [sourceUrl, setSourceUrl] = useState('');
  const [maxPlacements, setMaxPlacements] = useState<number>(DEFAULT_PLACEMENTS);
  const inputRef = useRef<HTMLInputElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);

  // Load circuit games
  useEffect(() => {
    if (isOpen && circuitId) {
      loadCircuitGames();
      const today = new Date().toISOString().split('T')[0];
      setEventDate(today);
      if (tiers.length > 0) {
        setSelectedTier(tiers[0]);
        updateMaxPlacements(tiers[0]);
      }
      setPlayers([]);
      setSearchQuery('');
      setSuggestions([]);
      setShowSuggestions(false);
    }
  }, [isOpen, circuitId, tiers]);

  // Handle click outside suggestions
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (suggestionsRef.current && !suggestionsRef.current.contains(event.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const loadCircuitGames = async () => {
    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.getCircuitGames(circuitId);
      if (result && result.length > 0) {
        setCircuitGames(result);
        // If no game selected or selected game not in circuit, select first
        if (!selectedGame || !result.some(g => g.game_id === selectedGame)) {
          setSelectedGame(result[0].game_id);
        }
      } else {
        setCircuitGames([]);
        setStatus({ type: 'error', message: 'No games assigned to this circuit. Please add games first.' });
      }
    } catch (err) {
      console.error('Error loading circuit games:', err);
      setStatus({ type: 'error', message: 'Error loading circuit games' });
    }
  };

  const updateMaxPlacements = (tier: string) => {
    const placements = TIER_PLACEMENTS[tier] || DEFAULT_PLACEMENTS;
    setMaxPlacements(placements);
    if (players.length > placements) {
      setPlayers(players.slice(0, placements));
    }
  };

  const handleTierChange = (tier: string) => {
    setSelectedTier(tier);
    updateMaxPlacements(tier);
  };

  // ── Search players ──
  const searchPlayers = async (query: string) => {
    if (!query.trim() || query.trim().length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    try {
      // @ts-ignore
      const result = await window.electronAPI.player.search(query.trim());
      if (result && result.length > 0) {
        setSuggestions(result.slice(0, 10));
        setShowSuggestions(true);
      } else {
        setSuggestions([]);
        setShowSuggestions(false);
      }
    } catch (err) {
      console.error('Error searching players:', err);
      setSuggestions([]);
      setShowSuggestions(false);
    }
  };

  // ── Select a player from suggestions ──
  const selectPlayer = (player: PlayerSuggestion) => {
    if (players.some(p => p.discriminator === player.discriminator)) {
      setStatus({ type: 'error', message: `"${player.gamertag}" already added` });
      setShowSuggestions(false);
      setSearchQuery('');
      return;
    }

    if (players.length >= maxPlacements) {
      setStatus({ type: 'error', message: `Maximum ${maxPlacements} players for this tier` });
      setShowSuggestions(false);
      setSearchQuery('');
      return;
    }

    const newPlayer: CustomPlayer = {
      discriminator: player.discriminator,
      gamertag: player.gamertag,
      placement: players.length + 1,
    };

    setPlayers([...players, newPlayer]);
    setSearchQuery('');
    setSuggestions([]);
    setShowSuggestions(false);
    setStatus({ type: 'idle', message: '' });

    if (inputRef.current) {
      inputRef.current.focus();
    }
  };

  // ── Create a new custom player ──
  const createCustomPlayer = async (gamertag: string) => {
    if (!gamertag.trim()) return;

    if (players.some(p => p.gamertag.toLowerCase() === gamertag.trim().toLowerCase())) {
      setStatus({ type: 'error', message: `"${gamertag.trim()}" already added` });
      setSearchQuery('');
      setShowSuggestions(false);
      return;
    }

    if (players.length >= maxPlacements) {
      setStatus({ type: 'error', message: `Maximum ${maxPlacements} players for this tier` });
      setSearchQuery('');
      setShowSuggestions(false);
      return;
    }

    const discriminator = `custom_${gamertag.trim().replace(/\s/g, '_')}_${Date.now()}`;
    
    try {
      // @ts-ignore
      await window.electronAPI.player.createCustom({
        discriminator,
        gamertag: gamertag.trim(),
      });
    } catch (err) {
      const searchResult = await window.electronAPI.player.search(gamertag.trim());
      if (searchResult && searchResult.length > 0) {
        const existing = searchResult[0];
        const newPlayer: CustomPlayer = {
          discriminator: existing.discriminator,
          gamertag: existing.gamertag,
          placement: players.length + 1,
        };
        setPlayers([...players, newPlayer]);
        setSearchQuery('');
        setSuggestions([]);
        setShowSuggestions(false);
        return;
      }
    }

    const newPlayer: CustomPlayer = {
      discriminator,
      gamertag: gamertag.trim(),
      placement: players.length + 1,
    };

    setPlayers([...players, newPlayer]);
    setSearchQuery('');
    setSuggestions([]);
    setShowSuggestions(false);
    setStatus({ type: 'idle', message: '' });

    if (inputRef.current) {
      inputRef.current.focus();
    }
  };

  // ── Handle key presses in search input ──
  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      if (showSuggestions && suggestions.length > 0) {
        selectPlayer(suggestions[0]);
      } else if (searchQuery.trim()) {
        const exactMatch = suggestions.find(
          s => s.gamertag.toLowerCase() === searchQuery.trim().toLowerCase()
        );
        if (exactMatch) {
          selectPlayer(exactMatch);
        } else {
          createCustomPlayer(searchQuery.trim());
        }
      }
    }
    if (e.key === 'Escape') {
      setShowSuggestions(false);
    }
  };

  // ── Remove a player ──
  const removePlayer = (index: number) => {
    const updated = players.filter((_, i) => i !== index);
    updated.forEach((p, i) => p.placement = i + 1);
    setPlayers(updated);
  };

  const handleSave = async () => {
    if (!tournamentName.trim()) {
      setStatus({ type: 'error', message: 'Tournament name is required' });
      return;
    }
    if (!eventName.trim()) {
      setStatus({ type: 'error', message: 'Event name is required' });
      return;
    }
    if (!selectedGame) {
      setStatus({ type: 'error', message: 'Please select a game' });
      return;
    }
    if (!selectedTier) {
      setStatus({ type: 'error', message: 'Please select a tier' });
      return;
    }

    setLoading(true);
    setStatus({ type: 'loading', message: 'Creating custom event…' });

    try {
      const timestamp = eventDate ? Math.floor(new Date(eventDate).getTime() / 1000) : Math.floor(Date.now() / 1000);
      
      // @ts-ignore
      const result = await window.electronAPI.circuit.createCustomEvent({
        circuit_id: circuitId,
        tournament_name: tournamentName.trim(),
        event_name: eventName.trim(),
        game_id: selectedGame,
        start_at: timestamp,
        tier_name: selectedTier,
        region: selectedRegion || undefined,
        players: players,
        source_url: sourceUrl.trim() || undefined,
        max_placements: maxPlacements,
      });

      if (result.success) {
        setStatus({ type: 'success', message: players.length ? `Custom event "${eventName}" created` : `Placeholder "${eventName}" created: add its standings later from the tournament` });
        setTimeout(() => {
          onEventAdded();
          onClose();
          setTournamentName('');
          setEventName('');
          setPlayers([]);
          setSearchQuery('');
          setSourceUrl('');
        }, 1500);
      } else {
        setStatus({ type: 'error', message: `${result.message}` });
      }
    } catch (err) {
      setStatus({ type: 'error', message: `Error: ${err.message}` });
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: colors.overlay, backdropFilter: 'blur(2px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 181,
      padding: spacing.lg,
    }}>
      <div style={{
        backgroundColor: colors.surface,
        borderRadius: borderRadius.lg,
        maxWidth: '750px',
        width: '100%',
        maxHeight: '90vh',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        border: `1px solid ${colors.border}`,
        boxShadow: '0 24px 64px rgba(0, 0, 0, 0.5)',
      }}>
        {/* Header */}
        <div style={{
          padding: spacing.lg,
          borderBottom: `1px solid ${colors.borderLight}`,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
          <div>
            <h2 style={{ fontSize: fontSize.xl, color: colors.text, margin: 0 }}>
              Add a custom event
            </h2>
            <p style={{ color: colors.textDim, fontSize: fontSize.sm, margin: '4px 0 0 0' }}>
              {circuitName}: for tournaments that aren’t on start.gg
            </p>
          </div>
          <button className="legacy-icon-btn" aria-label="Close"
            style={{
              background: 'none',
              border: 'none',
              color: colors.textDim,
              fontSize: fontSize.xl,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '4px',
              borderRadius: borderRadius.sm,
            }}
            onClick={onClose}
          >
            <IconX size={18} stroke={1.8} />
          </button>
        </div>

        {/* Body */}
        <div style={{
          padding: spacing.lg,
          overflowY: 'auto',
          flex: 1,
        }}>
          {status.message && (
            <div style={{
              padding: spacing.sm,
              borderRadius: borderRadius.md,
              marginBottom: spacing.md,
              backgroundColor: status.type === 'error' ? colors.dangerSoft : 
                             status.type === 'success' ? colors.mintSoft : 
                             status.type === 'info' ? colors.azureSoft : colors.azureSoft,
              color: status.type === 'error' ? colors.error : 
                     status.type === 'success' ? colors.mint :
                     status.type === 'info' ? colors.azureText : colors.azureText,
              border: `1px solid ${status.type === 'error' ? colors.dangerLine : 
                                   status.type === 'success' ? colors.mintLine : 
                                   status.type === 'info' ? colors.azureLine : colors.azureLine}`,
            }}>
              {status.message}
            </div>
          )}

          {/* Tournament Info */}
          <div style={{ display: 'flex', gap: spacing.md, marginBottom: spacing.md }}>
            <div style={{ flex: 2 }}>
              <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
                Tournament name <span style={{ color: colors.error }}>*</span>
              </label>
              <input
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  backgroundColor: colors.background,
                  color: colors.text,
                  border: `1px solid ${colors.border}`,
                  borderRadius: borderRadius.md,
                  fontSize: fontSize.sm,
                  outline: 'none',
                }}
                type="text"
                placeholder="e.g. 'Local Weekly #5'"
                value={tournamentName}
                onChange={(e) => setTournamentName(e.target.value)}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
                Event name <span style={{ color: colors.error }}>*</span>
              </label>
              <input
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  backgroundColor: colors.background,
                  color: colors.text,
                  border: `1px solid ${colors.border}`,
                  borderRadius: borderRadius.md,
                  fontSize: fontSize.sm,
                  outline: 'none',
                }}
                type="text"
                placeholder="e.g. 'Singles'"
                value={eventName}
                onChange={(e) => setEventName(e.target.value)}
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: spacing.md, marginBottom: spacing.md }}>
            <div style={{ flex: 1 }}>
              <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
                Date
              </label>
              <input
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  backgroundColor: colors.background,
                  color: colors.text,
                  border: `1px solid ${colors.border}`,
                  borderRadius: borderRadius.md,
                  fontSize: fontSize.sm,
                  outline: 'none',
                }}
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
                Game <span style={{ color: colors.error }}>*</span>
              </label>
              {circuitGames.length === 0 ? (
                <div style={{
                  padding: '10px 12px',
                  backgroundColor: colors.background,
                  color: colors.textDim,
                  border: `1px solid ${colors.error}`,
                  borderRadius: borderRadius.md,
                  fontSize: fontSize.sm,
                }}>
                  No games in this circuit
                </div>
              ) : (
                <select
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    backgroundColor: colors.background,
                    color: colors.text,
                    border: `1px solid ${colors.border}`,
                    borderRadius: borderRadius.md,
                    fontSize: fontSize.sm,
                    outline: 'none',
                  }}
                  value={selectedGame || ''}
                  onChange={(e) => setSelectedGame(parseInt(e.target.value))}
                >
                  {circuitGames.map(game => (
                    <option key={game.game_id} value={game.game_id}>{game.name}</option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', gap: spacing.md, marginBottom: spacing.md }}>
            <div style={{ flex: 1 }}>
              <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
                Tier <span style={{ color: colors.error }}>*</span>
                <span style={{ color: colors.textDim, fontSize: fontSize.xs, marginLeft: '4px' }}>
                  ({maxPlacements} placements)
                </span>
              </label>
              <select
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  backgroundColor: colors.background,
                  color: colors.text,
                  border: `1px solid ${colors.border}`,
                  borderRadius: borderRadius.md,
                  fontSize: fontSize.sm,
                  outline: 'none',
                }}
                value={selectedTier}
                onChange={(e) => handleTierChange(e.target.value)}
              >
                {tiers.map(tier => (
                  <option key={tier} value={tier}>{tier}</option>
                ))}
              </select>
            </div>
            <div style={{ flex: 1 }}>
              <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
                Region
              </label>
              <select
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  backgroundColor: colors.background,
                  color: colors.text,
                  border: `1px solid ${colors.border}`,
                  borderRadius: borderRadius.md,
                  fontSize: fontSize.sm,
                  outline: 'none',
                }}
                value={selectedRegion}
                onChange={(e) => setSelectedRegion(e.target.value)}
              >
                <option value="">None</option>
                {regions.map(region => (
                  <option key={region} value={region}>{region}</option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ marginBottom: spacing.md }}>
            <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
              Source link (optional)
            </label>
            <input
              style={{
                width: '100%',
                padding: '10px 12px',
                backgroundColor: colors.background,
                color: colors.text,
                border: `1px solid ${colors.border}`,
                borderRadius: borderRadius.md,
                fontSize: fontSize.sm,
                outline: 'none',
              }}
              type="url"
              placeholder="https://example.com/tournament-results"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
            />
          </div>

          {/* Players Section */}
          <div style={{ marginBottom: spacing.md }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm }}>
              <label style={{ color: colors.textDim, fontSize: fontSize.sm }}>
                Standings <span style={{ color: colors.textFaint, fontSize: fontSize.xs }}>(optional: leave empty for a placeholder; add them later from the tournament)</span>
                <span style={{ color: colors.textDim, fontSize: fontSize.xs, marginLeft: '4px' }}>
                  ({players.length}/{maxPlacements})
                </span>
              </label>
            </div>

            <PasteStandings
              gameId={selectedGame}
              max={maxPlacements}
              onUse={(list) => setPlayers(list.slice(0, maxPlacements))}
              onDetails={(d) => {
                if (d.title && !tournamentName.trim()) setTournamentName(d.title);
                if (d.url && !sourceUrl.trim()) setSourceUrl(d.url);
                if (d.startAt && !eventDate) setEventDate(new Date(d.startAt * 1000).toISOString().slice(0, 10));
              }}
            />

            {/* ── Player Search Input ── */}
            <div style={{ position: 'relative' }} ref={suggestionsRef}>
              <div style={{ display: 'flex', gap: spacing.sm }}>
                <input
                  ref={inputRef}
                  style={{
                    flex: 1,
                    padding: '10px 12px',
                    backgroundColor: colors.background,
                    color: colors.text,
                    border: `1px solid ${colors.border}`,
                    borderRadius: borderRadius.md,
                    fontSize: fontSize.sm,
                    outline: 'none',
                  }}
                  type="text"
                  placeholder="Type a name to find a player, or a new name to add one"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    searchPlayers(e.target.value);
                  }}
                  onKeyDown={handleKeyPress}
                  onFocus={() => {
                    if (searchQuery.trim().length >= 2) {
                      searchPlayers(searchQuery);
                    }
                  }}
                  disabled={players.length >= maxPlacements}
                />
                <button
                  style={{
                    padding: '10px 16px',
                    backgroundColor: colors.surfaceLight,
                    color: players.length >= maxPlacements ? colors.textDim : colors.text,
                    border: `1px solid ${colors.border}`,
                    borderRadius: borderRadius.md,
                    cursor: players.length >= maxPlacements ? 'default' : 'pointer',
                    fontSize: fontSize.sm,
                    opacity: players.length >= maxPlacements ? 0.6 : 1,
                  }}
                  onClick={() => {
                    if (searchQuery.trim()) {
                      const exactMatch = suggestions.find(
                        s => s.gamertag.toLowerCase() === searchQuery.trim().toLowerCase()
                      );
                      if (exactMatch) {
                        selectPlayer(exactMatch);
                      } else {
                        createCustomPlayer(searchQuery.trim());
                      }
                    }
                  }}
                  disabled={players.length >= maxPlacements}
                >
                  {players.length >= maxPlacements ? 'Full' : 'Add'}
                </button>
              </div>

              {/* ── Suggestions Dropdown ── */}
              {showSuggestions && suggestions.length > 0 && (
                <div style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  right: 0,
                  backgroundColor: colors.surface,
                  border: `1px solid ${colors.border}`,
                  borderRadius: borderRadius.md,
                  maxHeight: '200px',
                  overflow: 'auto',
                  zIndex: 10,
                  marginTop: '4px',
                  boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
                }}>
                  {suggestions.map((player) => (
                    <div
                      key={player.discriminator}
                      style={{
                        padding: `${spacing.sm} ${spacing.md}`,
                        cursor: 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        borderBottom: `1px solid ${colors.borderLight}`,
                        transition: 'background 0.15s ease',
                      }}
                      onClick={() => selectPlayer(player)}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = colors.surfaceLight;
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = 'transparent';
                      }}
                    >
                      <span style={{ color: colors.text }}>
                        {player.prefix ? `[${player.prefix}] ` : ''}{player.gamertag}
                      </span>
                      {player.country && (
                        <span style={{ color: colors.textDim, fontSize: fontSize.xs }}>
                          {player.country}
                        </span>
                      )}
                    </div>
                  ))}
                  {searchQuery.trim() && !suggestions.some(s => s.gamertag.toLowerCase() === searchQuery.trim().toLowerCase()) && (
                    <div
                      style={{
                        padding: `${spacing.sm} ${spacing.md}`,
                        cursor: 'pointer',
                        borderBottom: `1px solid ${colors.borderLight}`,
                        color: colors.primary,
                        fontSize: fontSize.sm,
                        transition: 'background 0.15s ease',
                      }}
                      onClick={() => createCustomPlayer(searchQuery.trim())}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = colors.surfaceLight;
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = 'transparent';
                      }}
                    >
                      Create “{searchQuery.trim()}” as a new player
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* ── Player List ── */}
            {players.length > 0 ? (
              <div style={{
                marginTop: spacing.sm,
                maxHeight: '200px',
                overflow: 'auto',
                backgroundColor: colors.background,
                borderRadius: borderRadius.md,
                border: `1px solid ${colors.border}`,
              }}>
                {players.map((player, index) => (
                  <div
                    key={index}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: `${spacing.sm} ${spacing.md}`,
                      borderBottom: index < players.length - 1 ? `1px solid ${colors.borderLight}` : 'none',
                    }}
                  >
                    <div style={{ display: 'flex', gap: spacing.md, alignItems: 'center' }}>
                      <span style={{ color: colors.textDim, fontSize: fontSize.xs, minWidth: '30px' }}>
                        #{player.placement}
                      </span>
                      <span style={{ color: colors.text }}>{player.gamertag}</span>
                      {player.discriminator.startsWith('custom_') && (
                        <span style={{
                          padding: '1px 6px',
                          backgroundColor: colors.azureSoft,
                          color: colors.azureText,
                          borderRadius: borderRadius.sm,
                          fontSize: fontSize.xs,
                        }}>
                          New
                        </span>
                      )}
                    </div>
                    <button
                      style={{
                        padding: '2px 8px',
                        backgroundColor: 'transparent',
                        color: colors.error,
                        border: `1px solid ${colors.dangerLine}`,
                        borderRadius: borderRadius.sm,
                        cursor: 'pointer',
                        fontSize: fontSize.xs,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                      onClick={() => removePlayer(index)}
                    >
                      <IconX size={14} stroke={2} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{
                marginTop: spacing.sm,
                padding: spacing.md,
                textAlign: 'center',
                backgroundColor: colors.background,
                borderRadius: borderRadius.md,
                border: `1px solid ${colors.border}`,
                color: colors.textDim,
                fontSize: fontSize.sm,
              }}>
                No players yet. Type a name above to find or add a player.
                {maxPlacements > 0 && (
                  <div style={{ fontSize: fontSize.xs, marginTop: '4px', color: colors.textDim }}>
                    This {selectedTier} tier event supports up to {maxPlacements} placements.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div style={{
          padding: spacing.lg,
          borderTop: `1px solid ${colors.borderLight}`,
          display: 'flex',
          justifyContent: 'flex-end',
          gap: spacing.md,
        }}>
          <button
            style={{
              padding: '10px 24px',
              backgroundColor: colors.surfaceLight,
              color: colors.text,
              border: `1px solid ${colors.border}`,
              borderRadius: borderRadius.md,
              cursor: 'pointer',
              fontSize: fontSize.sm,
            }}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            style={{
              padding: '10px 24px',
              backgroundColor: colors.primary,
              color: colors.textBright,
              border: 'none',
              borderRadius: borderRadius.md,
              cursor: loading ? 'default' : 'pointer',
              fontSize: fontSize.sm,
              fontWeight: 600,
              opacity: loading ? 0.6 : 1,
            }}
            onClick={handleSave}
            disabled={loading}
          >
            {loading ? 'Creating…' : players.length ? 'Create event' : 'Create placeholder'}
          </button>
        </div>
      </div>
    </div>
  );
}