// @ts-nocheck — kept from the previous version; typed checks are relaxed for these screens.
// src/components/CircuitEditGamesDialog.tsx
import React, { useState, useEffect } from 'react';
import { colors, spacing, borderRadius, fontSize } from './styles';
import { IconX } from '@tabler/icons-react';

interface CircuitEditGamesDialogProps {
  isOpen: boolean;
  onClose: () => void;
  circuitId: number;
  circuitName: string;
  currentGames: number[];
  onSaved: () => void;
}

interface Game {
  startgg_id: number;
  name: string;
}

export function CircuitEditGamesDialog({
  isOpen,
  onClose,
  circuitId,
  circuitName,
  currentGames,
  onSaved,
}: CircuitEditGamesDialogProps) {
  const [games, setGames] = useState<Game[]>([]);
  const [selectedGames, setSelectedGames] = useState<Set<number>>(new Set(currentGames));
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState({ type: 'idle', message: '' });

  useEffect(() => {
    if (isOpen) {
      loadGames();
      setSelectedGames(new Set(currentGames));
    }
  }, [isOpen, currentGames]);

  const loadGames = async () => {
    try {
      // @ts-ignore
      const result = await window.electronAPI.tournament.getActiveGames();
      if (result && result.length > 0) {
        setGames(result);
      }
    } catch (err) {
      console.error('Error loading games:', err);
    }
  };

  const toggleGame = (gameId: number) => {
    const newSelected = new Set(selectedGames);
    if (newSelected.has(gameId)) {
      newSelected.delete(gameId);
    } else {
      newSelected.add(gameId);
    }
    setSelectedGames(newSelected);
  };

  const handleSave = async () => {
    if (selectedGames.size === 0) {
      setStatus({ type: 'error', message: 'Please select at least one game' });
      return;
    }

    setLoading(true);
    setStatus({ type: 'loading', message: 'Saving…' });

    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.editGames({
        circuit_id: circuitId,
        games: Array.from(selectedGames),
      });

      if (result.success) {
        setStatus({ type: 'success', message: 'Games updated' });
        setTimeout(() => {
          onSaved();
          onClose();
        }, 1000);
      } else {
        setStatus({ type: 'error', message: `${result.message}` });
      }
    } catch (err) {
      setStatus({ type: 'error', message: `${err.message}` });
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
        maxWidth: '500px',
        width: '100%',
        maxHeight: '80vh',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        border: `1px solid ${colors.border}`,
        boxShadow: '0 24px 64px rgba(0, 0, 0, 0.5)',
      }}>
        <div style={{
          padding: spacing.lg,
          borderBottom: `1px solid ${colors.borderLight}`,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
          <div>
            <h2 style={{ fontSize: fontSize.xl, color: colors.text, margin: 0 }}>
              Circuit games
            </h2>
            <p style={{ color: colors.textDim, fontSize: fontSize.sm, margin: '4px 0 0 0' }}>
              {circuitName}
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
                             status.type === 'success' ? colors.mintSoft : colors.azureSoft,
              color: status.type === 'error' ? colors.error : 
                     status.type === 'success' ? colors.mint : colors.azureText,
              border: `1px solid ${status.type === 'error' ? colors.dangerLine : 
                                   status.type === 'success' ? colors.mintLine : colors.azureLine}`,
            }}>
              {status.message}
            </div>
          )}

          <div style={{ marginBottom: spacing.md }}>
            <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
              Games <span style={{ color: colors.error }}>*</span>
            </label>
            <div style={{
              maxHeight: '300px',
              overflow: 'auto',
              backgroundColor: colors.background,
              borderRadius: borderRadius.md,
              padding: spacing.sm,
              border: `1px solid ${colors.border}`,
            }}>
              {games.length === 0 ? (
                <div style={{ color: colors.textDim, fontSize: fontSize.sm, textAlign: 'center', padding: spacing.md }}>
                  No games yet. Import a tournament first.
                </div>
              ) : (
                games.map((game) => {
                  const isSelected = selectedGames.has(game.startgg_id);
                  return (
                    <div
                      key={game.startgg_id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        padding: `${spacing.xs} ${spacing.sm}`,
                        borderRadius: borderRadius.sm,
                        cursor: 'pointer',
                        transition: 'background 0.15s ease',
                        backgroundColor: isSelected ? colors.surfaceLight : 'transparent',
                      }}
                      onClick={() => toggleGame(game.startgg_id)}
                      onMouseEnter={(e) => {
                        if (!isSelected) {
                          e.currentTarget.style.backgroundColor = colors.surfaceLight;
                        }
                      }}
                      onMouseLeave={(e) => {
                        if (!isSelected) {
                          e.currentTarget.style.backgroundColor = 'transparent';
                        }
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleGame(game.startgg_id)}
                        style={{ accentColor: colors.primary, width: '16px', height: '16px', cursor: 'pointer' }}
                        onClick={(e) => e.stopPropagation()}
                      />
                      <span style={{ color: colors.text, marginLeft: spacing.sm, fontSize: fontSize.sm }}>
                        {game.name}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
            {selectedGames.size > 0 && (
              <div style={{ color: colors.textDim, fontSize: fontSize.xs, marginTop: '4px' }}>
                {selectedGames.size} game{selectedGames.size > 1 ? 's' : ''} selected
              </div>
            )}
          </div>
        </div>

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
            {loading ? 'Saving…' : 'Save games'}
          </button>
        </div>
      </div>
    </div>
  );
}