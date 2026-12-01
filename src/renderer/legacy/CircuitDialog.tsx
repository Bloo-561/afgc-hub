// @ts-nocheck — kept from the previous version; typed checks are relaxed for these screens.
// src/components/CircuitDialog.tsx
import React, { useState, useEffect } from 'react';
import { colors, spacing, borderRadius, fontSize } from './styles';
import { IconX } from '@tabler/icons-react';

interface CircuitDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onCircuitCreated: () => void;
}

interface Game {
  startgg_id: number;
  name: string;
}

export function CircuitDialog({ isOpen, onClose, onCircuitCreated }: CircuitDialogProps) {
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [hasPoints, setHasPoints] = useState(true);
  const [selectedGames, setSelectedGames] = useState<Set<number>>(new Set());
  const [games, setGames] = useState<Game[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState({ type: 'idle', message: '' });

  useEffect(() => {
    if (isOpen) {
      loadGames();
      // Set default dates
      const today = new Date();
      const nextMonth = new Date();
      nextMonth.setMonth(nextMonth.getMonth() + 3);
      setStartDate(today.toISOString().split('T')[0]);
      setEndDate(nextMonth.toISOString().split('T')[0]);
    }
  }, [isOpen]);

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

  const handleCreateCircuit = async () => {
    if (!name.trim()) {
      setStatus({ type: 'error', message: 'Please enter a circuit name' });
      return;
    }

    if (selectedGames.size === 0) {
      setStatus({ type: 'error', message: 'Please select at least one game' });
      return;
    }

    setLoading(true);
    setStatus({ type: 'loading', message: 'Creating circuit…' });

    try {
      const startTimestamp = startDate ? Math.floor(new Date(startDate).getTime() / 1000) : undefined;
      const endTimestamp = endDate ? Math.floor(new Date(endDate).getTime() / 1000) : undefined;

      // @ts-ignore
      const result = await window.electronAPI.circuit.create({
        name: name.trim(),
        start_date: startTimestamp,
        end_date: endTimestamp,
        has_points: hasPoints ? 1 : 0,
        games: Array.from(selectedGames),
      });

      if (result.success) {
        setStatus({ type: 'success', message: `Circuit "${name}" created` });
        setTimeout(() => {
          onCircuitCreated();
          onClose();
          // Reset form
          setName('');
          setSelectedGames(new Set());
          setStatus({ type: 'idle', message: '' });
        }, 1500);
      } else {
        setStatus({ type: 'error', message: `Failed to create circuit: ${result.message}` });
      }
    } catch (err) {
      setStatus({ type: 'error', message: `Error: ${err.message}` });
    } finally {
      setLoading(false);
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
      zIndex: 180,
      padding: spacing.lg,
    }}>
      <div style={{
        backgroundColor: colors.surface,
        borderRadius: borderRadius.lg,
        maxWidth: '600px',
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
          <h2 style={{ fontSize: fontSize.xl, color: colors.text, margin: 0 }}>
            New circuit
          </h2>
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
          {/* Status */}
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

          {/* Circuit Name */}
          <div style={{ marginBottom: spacing.md }}>
            <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
              Circuit name <span style={{ color: colors.error }}>*</span>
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
              placeholder=""
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          {/* Dates */}
          <div style={{ display: 'flex', gap: spacing.md, marginBottom: spacing.md }}>
            <div style={{ flex: 1 }}>
              <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
                Start date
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
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
                End date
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
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
          </div>

          {/* Points System Toggle */}
          <div style={{ marginBottom: spacing.md }}>
            <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
              Points
            </label>
            <div style={{ display: 'flex', gap: spacing.md }}>
              <label style={{ color: colors.text, fontSize: fontSize.sm, cursor: 'pointer' }}>
                <input
                  type="radio"
                  checked={hasPoints}
                  onChange={() => setHasPoints(true)}
                  style={{ accentColor: colors.primary, marginRight: '4px' }}
                />
                On
              </label>
              <label style={{ color: colors.text, fontSize: fontSize.sm, cursor: 'pointer' }}>
                <input
                  type="radio"
                  checked={!hasPoints}
                  onChange={() => setHasPoints(false)}
                  style={{ accentColor: colors.primary, marginRight: '4px' }}
                />
                Off (standings only)
              </label>
            </div>
          </div>

          {/* Games Selection */}
          <div>
            <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
              Games <span style={{ color: colors.error }}>*</span>
            </label>
            <div style={{
              maxHeight: '200px',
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
                games.map((game) => (
                  <div
                    key={game.startgg_id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      padding: `${spacing.xs} ${spacing.sm}`,
                      borderRadius: borderRadius.sm,
                      cursor: 'pointer',
                      transition: 'background 0.15s ease',
                      backgroundColor: selectedGames.has(game.startgg_id) ? colors.surfaceLight : 'transparent',
                    }}
                    onClick={() => toggleGame(game.startgg_id)}
                    onMouseEnter={(e) => {
                      if (!selectedGames.has(game.startgg_id)) {
                        e.currentTarget.style.backgroundColor = colors.surfaceLight;
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!selectedGames.has(game.startgg_id)) {
                        e.currentTarget.style.backgroundColor = 'transparent';
                      }
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={selectedGames.has(game.startgg_id)}
                      onChange={() => toggleGame(game.startgg_id)}
                      style={{ accentColor: colors.primary, width: '16px', height: '16px', cursor: 'pointer' }}
                      onClick={(e) => e.stopPropagation()}
                    />
                    <span style={{ color: colors.text, marginLeft: spacing.sm, fontSize: fontSize.sm }}>
                      {game.name}
                    </span>
                  </div>
                ))
              )}
            </div>
            {selectedGames.size > 0 && (
              <div style={{ color: colors.textDim, fontSize: fontSize.xs, marginTop: '4px' }}>
                {selectedGames.size} game{selectedGames.size > 1 ? 's' : ''} selected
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
            onClick={handleCreateCircuit}
            disabled={loading}
          >
            {loading ? 'Creating…' : 'Create circuit'}
          </button>
        </div>
      </div>
    </div>
  );
}