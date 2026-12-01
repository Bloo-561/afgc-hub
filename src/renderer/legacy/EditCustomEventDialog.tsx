// @ts-nocheck — kept from the previous version; typed checks are relaxed for these screens.
// src/components/EditCustomEventDialog.tsx
import React, { useState, useEffect, useRef } from 'react';
import { colors, spacing, borderRadius, fontSize } from './styles';
import { IconX } from '@tabler/icons-react';

interface PlayerSuggestion {
  discriminator: string;
  gamertag: string;
  prefix: string;
  country: string;
}

interface EditingPlayer {
  discriminator: string;
  gamertag: string;
  placement: number;
}

interface EditCustomEventDialogProps {
  isOpen: boolean;
  onClose: () => void;
  eventId: number;
  eventName: string;
  tournamentName: string;
  gameName?: string;
  onSaved: () => void;
}

const PLACEMENT_OPTIONS = [
  { label: '1st', value: 1 },
  { label: '2nd', value: 2 },
  { label: '3rd', value: 3 },
  { label: '4th', value: 4 },
  { label: '5th', value: 5 },
  { label: '6th', value: 6 },
  { label: '7th', value: 7 },
  { label: '8th', value: 8 },
  { label: '9th', value: 9 },
  { label: '13th', value: 13 },
  { label: '17th', value: 17 },
  { label: '25th', value: 25 },
  { label: '33rd', value: 33 },
  { label: '49th', value: 49 },
  { label: '65th', value: 65 },
];

export function EditCustomEventDialog({
  isOpen,
  onClose,
  eventId,
  eventName,
  tournamentName,
  gameName,
  onSaved,
}: EditCustomEventDialogProps) {
  const [players, setPlayers] = useState<EditingPlayer[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState({ type: 'idle', message: '' });
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlayerSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen && eventId) {
      loadPlayers();
      setSearchQuery('');
      setSuggestions([]);
      setShowSuggestions(false);
      setStatus({ type: 'idle', message: '' });
    }
  }, [isOpen, eventId]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (suggestionsRef.current && !suggestionsRef.current.contains(event.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const loadPlayers = async () => {
    setLoading(true);
    try {
      // @ts-ignore
      const result = await window.electronAPI.tournament.getCustomEventPlayers(eventId);
      if (Array.isArray(result)) {
        setPlayers(result.map((p: any) => ({
          discriminator: p.discriminator,
          gamertag: p.gamertag || p.discriminator,
          placement: Number(p.placement) || 1,
        })));
      }
    } catch (err) {
      setStatus({ type: 'error', message: `Failed to load: ${err.message}` });
    } finally {
      setLoading(false);
    }
  };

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
    }
  };

  const nextPlacement = (): number => {
    if (players.length === 0) return 1;
    const maxP = Math.max(...players.map(p => p.placement));
    return maxP + 1;
  };

  const addPlayer = (suggestion: PlayerSuggestion) => {
    if (players.some(p => p.discriminator === suggestion.discriminator)) {
      setStatus({ type: 'error', message: `"${suggestion.gamertag}" is already in the list` });
      setSearchQuery('');
      setShowSuggestions(false);
      return;
    }

    setPlayers([...players, {
      discriminator: suggestion.discriminator,
      gamertag: suggestion.gamertag,
      placement: nextPlacement(),
    }]);
    setSearchQuery('');
    setSuggestions([]);
    setShowSuggestions(false);
    setStatus({ type: 'idle', message: '' });
    if (inputRef.current) inputRef.current.focus();
  };

  const createCustomPlayer = async (gamertag: string) => {
    if (!gamertag.trim()) return;
    if (players.some(p => p.gamertag.toLowerCase() === gamertag.trim().toLowerCase())) {
      setStatus({ type: 'error', message: `"${gamertag.trim()}" is already in the list` });
      setSearchQuery('');
      setShowSuggestions(false);
      return;
    }

    const discriminator = `custom_${gamertag.trim().replace(/\s/g, '_')}_${Date.now()}`;

    try {
      // @ts-ignore
      await window.electronAPI.player.createCustom({ discriminator, gamertag: gamertag.trim() });
    } catch (err) {
      const searchResult = await window.electronAPI.player.search(gamertag.trim());
      if (searchResult && searchResult.length > 0) {
        addPlayer(searchResult[0]);
        return;
      }
    }

    setPlayers([...players, {
      discriminator,
      gamertag: gamertag.trim(),
      placement: nextPlacement(),
    }]);
    setSearchQuery('');
    setSuggestions([]);
    setShowSuggestions(false);
    setStatus({ type: 'idle', message: '' });
    if (inputRef.current) inputRef.current.focus();
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      if (showSuggestions && suggestions.length > 0) {
        addPlayer(suggestions[0]);
      } else if (searchQuery.trim()) {
        const exact = suggestions.find(
          s => s.gamertag.toLowerCase() === searchQuery.trim().toLowerCase()
        );
        if (exact) addPlayer(exact);
        else createCustomPlayer(searchQuery.trim());
      }
    }
    if (e.key === 'Escape') setShowSuggestions(false);
  };

  const removePlayer = (discriminator: string) => {
    setPlayers(players.filter(p => p.discriminator !== discriminator));
  };

  const updatePlacement = (discriminator: string, value: number) => {
    setPlayers(players.map(p =>
      p.discriminator === discriminator ? { ...p, placement: value } : p
    ));
  };

  const applyTop8Pattern = () => {
    const pattern = [1, 2, 3, 4, 5, 5, 7, 7];
    const sorted = [...players].sort((a, b) => a.placement - b.placement);
    const updated = sorted.map((p, i) => ({
      ...p,
      placement: i < pattern.length ? pattern[i] : (i + 1),
    }));
    setPlayers(updated);
    setStatus({ type: 'success', message: 'Placements set to 1, 2, 3, 4, 5, 5, 7, 7' });
    setTimeout(() => setStatus({ type: 'idle', message: '' }), 2000);
  };

  const applySequential = () => {
    const sorted = [...players].sort((a, b) => a.placement - b.placement);
    setPlayers(sorted.map((p, i) => ({ ...p, placement: i + 1 })));
    setStatus({ type: 'success', message: 'Placements numbered 1 to 8' });
    setTimeout(() => setStatus({ type: 'idle', message: '' }), 2000);
  };

  const handleSave = async () => {
    if (players.length === 0) {
      setStatus({ type: 'error', message: 'At least one player is required' });
      return;
    }
    for (const p of players) {
      if (!p.discriminator || !p.placement || p.placement < 1) {
        setStatus({ type: 'error', message: `"${p.gamertag}" has an invalid placement` });
        return;
      }
    }

    setLoading(true);
    setStatus({ type: 'loading', message: 'Saving standings…' });

    try {
      // @ts-ignore
      const result = await window.electronAPI.tournament.updateCustomEventStandings({
        eventId,
        players: players.map(p => ({
          discriminator: p.discriminator,
          gamertag: p.gamertag,
          placement: p.placement,
        })),
      });

      if (result.success) {
        setStatus({ type: 'success', message: `${result.message}` });
        onSaved();
        setTimeout(() => onClose(), 1200);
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

  const sortedPlayers = [...players].sort((a, b) => a.placement - b.placement);

  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
      backgroundColor: colors.overlay, backdropFilter: 'blur(2px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 1001, padding: spacing.lg,
    }}>
      <div style={{
        backgroundColor: colors.surface,
        borderRadius: borderRadius.lg,
        maxWidth: '750px', width: '100%',
        maxHeight: '90vh',
        display: 'flex', flexDirection: 'column',
        overflow: 'hidden',
        border: `1px solid ${colors.border}`,
        boxShadow: '0 24px 64px rgba(0, 0, 0, 0.5)',
      }}>
        {/* Header */}
        <div style={{
          padding: spacing.lg,
          borderBottom: `1px solid ${colors.borderLight}`,
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        }}>
          <div>
            <h2 style={{ fontSize: fontSize.xl, color: colors.text, margin: 0 }}>
              Edit standings
            </h2>
            <p style={{ color: colors.textDim, fontSize: fontSize.sm, margin: '4px 0 0 0' }}>
              {tournamentName}{gameName && `, ${gameName}`}
            </p>
          </div>
          <button className="legacy-icon-btn" aria-label="Close"
            style={{ background: 'none', border: 'none', color: colors.textDim, fontSize: fontSize.xl, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '4px', borderRadius: borderRadius.sm }}
            onClick={onClose}
          >
            <IconX size={18} stroke={1.8} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: spacing.lg, overflowY: 'auto', flex: 1 }}>
          <div style={{ marginBottom: spacing.md }}>
            <div style={{ color: colors.textDim, fontSize: fontSize.xs }}>Event</div>
            <div style={{ color: colors.text, fontSize: fontSize.sm, fontWeight: '600' }}>{eventName}</div>
          </div>

          {status.message && (
            <div style={{
              padding: spacing.sm, borderRadius: borderRadius.md, marginBottom: spacing.md,
              backgroundColor: status.type === 'error' ? colors.dangerSoft : status.type === 'success' ? colors.mintSoft : colors.azureSoft,
              color: status.type === 'error' ? colors.error : status.type === 'success' ? colors.mint : colors.azureText,
              border: `1px solid ${status.type === 'error' ? colors.dangerLine : status.type === 'success' ? colors.mintLine : colors.azureLine}`,
            }}>
              {status.message}
            </div>
          )}

          {/* Player search */}
          <div style={{ marginBottom: spacing.md }}>
            <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
              Add a player
            </label>
            <div style={{ position: 'relative' }} ref={suggestionsRef}>
              <div style={{ display: 'flex', gap: spacing.sm }}>
                <input
                  ref={inputRef}
                  style={{
                    flex: 1, padding: '10px 12px',
                    backgroundColor: colors.background, color: colors.text,
                    border: `1px solid ${colors.border}`, borderRadius: borderRadius.md,
                    fontSize: fontSize.sm, outline: 'none',
                  }}
                  type="text"
                  placeholder="Find a player, or type a new name"
                  value={searchQuery}
                  onChange={(e) => { setSearchQuery(e.target.value); searchPlayers(e.target.value); }}
                  onKeyDown={handleKeyPress}
                  onFocus={() => { if (searchQuery.trim().length >= 2) searchPlayers(searchQuery); }}
                />
                <button
                  style={{
                    padding: '10px 16px',
                    backgroundColor: colors.surfaceLight, color: colors.text,
                    border: `1px solid ${colors.border}`, borderRadius: borderRadius.md,
                    cursor: 'pointer', fontSize: fontSize.sm,
                  }}
                  onClick={() => {
                    if (searchQuery.trim()) {
                      const exact = suggestions.find(
                        s => s.gamertag.toLowerCase() === searchQuery.trim().toLowerCase()
                      );
                      if (exact) addPlayer(exact);
                      else createCustomPlayer(searchQuery.trim());
                    }
                  }}
                >
                  Add
                </button>
              </div>

              {showSuggestions && suggestions.length > 0 && (
                <div style={{
                  position: 'absolute', top: '100%', left: 0, right: 0,
                  backgroundColor: colors.surface,
                  border: `1px solid ${colors.border}`,
                  borderRadius: borderRadius.md,
                  maxHeight: '200px', overflow: 'auto',
                  zIndex: 10, marginTop: '4px',
                  boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
                }}>
                  {suggestions.map((p) => (
                    <div
                      key={p.discriminator}
                      style={{
                        padding: `${spacing.sm} ${spacing.md}`,
                        cursor: 'pointer',
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        borderBottom: `1px solid ${colors.borderLight}`,
                      }}
                      onClick={() => addPlayer(p)}
                      onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = colors.surfaceLight; }}
                      onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                    >
                      <span style={{ color: colors.text }}>
                        {p.prefix ? `[${p.prefix}] ` : ''}{p.gamertag}
                      </span>
                      {p.country && (
                        <span style={{ color: colors.textDim, fontSize: fontSize.xs }}>{p.country}</span>
                      )}
                    </div>
                  ))}
                  {searchQuery.trim() && !suggestions.some(s => s.gamertag.toLowerCase() === searchQuery.trim().toLowerCase()) && (
                    <div
                      style={{
                        padding: `${spacing.sm} ${spacing.md}`,
                        cursor: 'pointer', color: colors.primary, fontSize: fontSize.sm,
                        borderBottom: `1px solid ${colors.borderLight}`,
                      }}
                      onClick={() => createCustomPlayer(searchQuery.trim())}
                      onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = colors.surfaceLight; }}
                      onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                    >
                      Create “{searchQuery.trim()}” as a new player
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Current standings */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm, flexWrap: 'wrap', gap: spacing.sm }}>
              <label style={{ color: colors.textDim, fontSize: fontSize.sm }}>
                Standings ({players.length})
              </label>
              {players.length > 1 && (
                <div style={{ display: 'flex', gap: spacing.xs }}>
                  <button
                    style={{
                      padding: '4px 10px',
                      backgroundColor: colors.surfaceLight, color: colors.text,
                      border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm,
                      cursor: 'pointer', fontSize: fontSize.xs,
                    }}
                    onClick={applyTop8Pattern}
                    title="Set placements to 1, 2, 3, 4, 5, 5, 7, 7 (standard Top 8 with ties)"
                  >
                    Top 8 pattern
                  </button>
                  <button
                    style={{
                      padding: '4px 10px',
                      backgroundColor: colors.surfaceLight, color: colors.text,
                      border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm,
                      cursor: 'pointer', fontSize: fontSize.xs,
                    }}
                    onClick={applySequential}
                    title="Set placements to 1, 2, 3, 4, 5, 6, 7, 8"
                  >
                    Number 1 to 8
                  </button>
                </div>
              )}
            </div>

            {players.length === 0 ? (
              <div style={{
                padding: spacing.md, textAlign: 'center',
                backgroundColor: colors.background, borderRadius: borderRadius.md,
                border: `1px solid ${colors.border}`, color: colors.textDim, fontSize: fontSize.sm,
              }}>
                No players yet. Search or type a name above to add players.
              </div>
            ) : (
              <div style={{
                maxHeight: '400px', overflow: 'auto',
                backgroundColor: colors.background,
                borderRadius: borderRadius.md, border: `1px solid ${colors.border}`,
              }}>
                {sortedPlayers.map((player, index) => (
                  <div
                    key={player.discriminator}
                    style={{
                      display: 'flex', alignItems: 'center', gap: spacing.sm,
                      padding: `${spacing.sm} ${spacing.md}`,
                      borderBottom: index < sortedPlayers.length - 1 ? `1px solid ${colors.borderLight}` : 'none',
                    }}
                  >
                    <select
                      style={{
                        padding: '6px 8px',
                        backgroundColor: colors.surface, color: colors.text,
                        border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm,
                        fontSize: fontSize.sm, outline: 'none',
                        minWidth: '75px',
                      }}
                      value={player.placement}
                      onChange={(e) => updatePlacement(player.discriminator, parseInt(e.target.value))}
                    >
                      {PLACEMENT_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                      {!PLACEMENT_OPTIONS.some(o => o.value === player.placement) && (
                        <option value={player.placement}>#{player.placement}</option>
                      )}
                    </select>

                    <div style={{ flex: 1, color: colors.text, fontSize: fontSize.sm }}>
                      {player.gamertag}
                      {player.discriminator.startsWith('custom_') && (
                        <span style={{
                          marginLeft: '6px', padding: '1px 6px',
                          backgroundColor: colors.azureSoft, color: colors.azureText,
                          borderRadius: borderRadius.sm, fontSize: fontSize.xs,
                        }}>
                          New
                        </span>
                      )}
                    </div>

                    <button
                      title="Remove from the standings"
                      aria-label="Remove from the standings"
                      style={{
                        padding: '4px 10px',
                        backgroundColor: 'transparent', color: colors.error,
                        border: `1px solid ${colors.dangerLine}`, borderRadius: borderRadius.sm,
                        cursor: 'pointer', fontSize: fontSize.xs,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                      onClick={() => removePlayer(player.discriminator)}
                    >
                      <IconX size={14} stroke={2} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div style={{
          padding: spacing.lg,
          borderTop: `1px solid ${colors.borderLight}`,
          display: 'flex', justifyContent: 'flex-end', gap: spacing.md,
        }}>
          <button
            style={{
              padding: '10px 24px',
              backgroundColor: colors.surfaceLight, color: colors.text,
              border: `1px solid ${colors.border}`, borderRadius: borderRadius.md,
              cursor: 'pointer', fontSize: fontSize.sm,
            }}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            style={{
              padding: '10px 24px',
              backgroundColor: colors.primary, color: colors.textBright,
              border: 'none', borderRadius: borderRadius.md,
              cursor: loading || players.length === 0 ? 'default' : 'pointer',
              fontSize: fontSize.sm, fontWeight: 600,
              opacity: loading || players.length === 0 ? 0.6 : 1,
            }}
            onClick={handleSave}
            disabled={loading || players.length === 0}
          >
            {loading ? 'Saving…' : 'Save standings'}
          </button>
        </div>
      </div>
    </div>
  );
}