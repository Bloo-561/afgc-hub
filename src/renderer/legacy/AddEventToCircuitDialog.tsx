// @ts-nocheck — kept from the previous version; typed checks are relaxed for these screens.
// src/components/AddEventToCircuitDialog.tsx
import React, { useState, useEffect } from 'react';
import { colors, spacing, borderRadius, fontSize } from './styles';
import { IconPlus, IconX } from '@tabler/icons-react';

interface EventInfo {
  event_id: number;
  name: string;
  game_id: number;
  game_name?: string;
  tournament_id: number;
}

interface TournamentInfo {
  tournament_id: number;
  name: string;
}

interface CircuitInfo {
  id: number;
  name: string;
  start_date?: number;
  end_date?: number;
}

interface AddEventToCircuitDialogProps {
  isOpen: boolean;
  onClose: () => void;
  event: EventInfo | null;
  tournament: TournamentInfo | null;
  onAdded: () => void;
}

export function AddEventToCircuitDialog({
  isOpen,
  onClose,
  event,
  tournament,
  onAdded,
}: AddEventToCircuitDialogProps) {
  const [circuits, setCircuits] = useState<CircuitInfo[]>([]);
  const [selectedCircuit, setSelectedCircuit] = useState<number | null>(null);
  const [tiers, setTiers] = useState<string[]>([]);
  const [selectedTier, setSelectedTier] = useState<string>('');
  const [regions, setRegions] = useState<string[]>([]);
  const [region, setRegion] = useState<string>('');
  const [newRegionName, setNewRegionName] = useState('');
  const [showNewRegion, setShowNewRegion] = useState(false);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState({ type: 'idle', message: '' });

  // Reset when dialog opens
  useEffect(() => {
    if (isOpen && event) {
      setSelectedCircuit(null);
      setTiers([]);
      setSelectedTier('');
      setRegions([]);
      setRegion('');
      setNewRegionName('');
      setShowNewRegion(false);
      setStatus({ type: 'idle', message: '' });
      loadCircuits(event.game_id);
      loadRegions();
    }
  }, [isOpen, event?.event_id]);

  // Load tiers when circuit changes
  useEffect(() => {
    if (selectedCircuit) {
      loadTiers(selectedCircuit);
    } else {
      setTiers([]);
      setSelectedTier('');
    }
  }, [selectedCircuit]);

  const loadCircuits = async (gameId: number) => {
    if (!gameId || gameId === 0) {
      setStatus({ type: 'error', message: 'This event has no game assigned. Refresh the event first.' });
      setCircuits([]);
      return;
    }

    setLoading(true);
    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.getCircuitsForGame(gameId);
      if (result && result.length > 0) {
        setCircuits(result);
        setSelectedCircuit(result[0].id);
        setStatus({ type: 'idle', message: '' });
      } else {
        setCircuits([]);
        setStatus({
          type: 'error',
          message: 'No circuits use this game. Add the game to a circuit first.',
        });
      }
    } catch (err) {
      setStatus({ type: 'error', message: `Error: ${err.message}` });
    } finally {
      setLoading(false);
    }
  };

  const loadTiers = async (circuitId: number) => {
    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.getTiers(circuitId);
      if (result && result.length > 0) {
        setTiers(result);
        setSelectedTier(result[0]);
      } else {
        setTiers([]);
        setSelectedTier('');
      }
    } catch (err) {
      console.error('Error loading tiers:', err);
    }
  };

  // A "Qualifier" tier: the best player at each event who isn't qualified yet gets a Finals spot
  // (passed down with no limit). Change the spots or pass-down later under Points.
  const setUpDirectQualification = async () => {
    if (!selectedCircuit) return;
    setLoading(true);
    try {
      // @ts-ignore
      const res = await window.electronAPI.circuit.saveQualifierTier({
        circuit_id: selectedCircuit,
        tier_name: 'Qualifier',
        slots: 1,
        pass_down_to: null,
      });
      if (res?.success) {
        await loadTiers(selectedCircuit);
        setSelectedTier('Qualifier');
        setStatus({ type: 'success', message: `${res.message}. You can change this on the Circuits page under Points.` });
      } else {
        setStatus({ type: 'error', message: res?.message || 'Could not set up the circuit' });
      }
    } catch (err) {
      setStatus({ type: 'error', message: `Error: ${err.message}` });
    } finally {
      setLoading(false);
    }
  };

  const loadRegions = async () => {
    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.getRegions();
      if (result) setRegions(result);
    } catch (err) {
      console.error('Error loading regions:', err);
    }
  };

  const handleAddRegion = async () => {
    if (!newRegionName.trim()) {
      setStatus({ type: 'error', message: 'Please enter a region name' });
      return;
    }
    try {
      // @ts-ignore
      await window.electronAPI.circuit.addRegion(newRegionName.trim());
      await loadRegions();
      setRegion(newRegionName.trim());
      setNewRegionName('');
      setShowNewRegion(false);
      setStatus({ type: 'success', message: `Region "${newRegionName.trim()}" added` });
      setTimeout(() => setStatus({ type: 'idle', message: '' }), 2000);
    } catch (err) {
      setStatus({ type: 'error', message: `${err.message}` });
    }
  };

  const handleAddEvent = async () => {
    if (!event) return;
    if (!selectedCircuit) {
      setStatus({ type: 'error', message: 'Please select a circuit' });
      return;
    }
    if (!selectedTier) {
      setStatus({ type: 'error', message: 'Please select a tier' });
      return;
    }

    setLoading(true);
    setStatus({ type: 'loading', message: 'Adding the event…' });

    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.addEvent({
        circuit_id: selectedCircuit,
        event_id: event.event_id,
        tier_name: selectedTier,
        region: region || undefined,
      });

      if (result.success) {
        setStatus({ type: 'success', message: 'Event added' });
        onAdded();
        setTimeout(() => {
          onClose();
        }, 1200);
      } else {
        setStatus({ type: 'error', message: `${result.message}` });
      }
    } catch (err) {
      setStatus({ type: 'error', message: `Error: ${err.message}` });
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen || !event) return null;

  return (
    <div style={{
      position: 'fixed',
      top: 0, left: 0, right: 0, bottom: 0,
      backgroundColor: colors.overlay, backdropFilter: 'blur(2px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 1001,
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
          <div>
            <h2 style={{ fontSize: fontSize.xl, color: colors.text, margin: 0 }}>
              Add to a circuit
            </h2>
            <p style={{ color: colors.textDim, fontSize: fontSize.sm, margin: '4px 0 0 0' }}>
              {tournament?.name || 'Unknown tournament'}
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
          {/* Event info */}
          <div style={{
            backgroundColor: colors.background,
            borderRadius: borderRadius.md,
            padding: spacing.md,
            marginBottom: spacing.md,
          }}>
            <div style={{ color: colors.textDim, fontSize: fontSize.xs }}>Event</div>
            <div style={{ color: colors.text, fontWeight: '600', fontSize: fontSize.sm }}>
              {event.name}
            </div>
            <div style={{ color: colors.textDim, fontSize: fontSize.xs, marginTop: '4px' }}>
              {event.game_name || 'Unknown game'}
            </div>
          </div>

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

          {/* Circuit selection */}
          <div style={{ marginBottom: spacing.md }}>
            <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
              Circuit <span style={{ color: colors.error }}>*</span>
            </label>
            {circuits.length === 0 ? (
              <div style={{
                padding: spacing.md,
                backgroundColor: colors.background,
                borderRadius: borderRadius.md,
                border: `1px solid ${colors.borderLight}`,
                color: colors.textDim,
                fontSize: fontSize.sm,
                textAlign: 'center',
              }}>
                No circuit includes this game yet.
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
                value={selectedCircuit || ''}
                onChange={(e) => setSelectedCircuit(parseInt(e.target.value))}
              >
                {circuits.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            )}
          </div>

          {/* Tier selection */}
          {circuits.length > 0 && (
            <div style={{ marginBottom: spacing.md }}>
              <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
                Tier <span style={{ color: colors.error }}>*</span>
              </label>
              {tiers.length === 0 ? (
                <div style={{
                  padding: spacing.sm,
                  backgroundColor: colors.background,
                  borderRadius: borderRadius.md,
                  border: `1px solid ${colors.borderLight}`,
                  color: colors.textDim,
                  fontSize: fontSize.xs,
                }}>
                  <div style={{ marginBottom: spacing.sm }}>
                    This circuit has no tiers yet. If its events send players straight to the Finals
                    (no points), set it up here. Otherwise add points tiers on the Circuits page under Points.
                  </div>
                  <button
                    style={{
                      padding: '8px 14px',
                      backgroundColor: colors.surfaceLight,
                      color: colors.text,
                      border: `1px solid ${colors.border}`,
                      borderRadius: borderRadius.md,
                      cursor: loading ? 'default' : 'pointer',
                      fontSize: fontSize.sm,
                      fontWeight: 600,
                    }}
                    disabled={loading}
                    onClick={setUpDirectQualification}
                  >
                    Use direct qualification: 1 Finals spot per event, passed down
                  </button>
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
                  value={selectedTier}
                  onChange={(e) => setSelectedTier(e.target.value)}
                >
                  {tiers.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              )}
            </div>
          )}

          {/* Region selection */}
          {circuits.length > 0 && (
            <div style={{ marginBottom: spacing.md }}>
              <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
                Region
              </label>
              {!showNewRegion ? (
                <div style={{ display: 'flex', gap: spacing.sm }}>
                  <select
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
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                  >
                    <option value="">None</option>
                    {regions.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                  <button
                    style={{
                      padding: '10px 16px',
                      backgroundColor: colors.surfaceLight,
                      color: colors.text,
                      border: `1px solid ${colors.border}`,
                      borderRadius: borderRadius.md,
                      cursor: 'pointer',
                      fontSize: fontSize.sm,
                      display: 'flex',
                      alignItems: 'center',
                    }}
                    onClick={() => setShowNewRegion(true)}
                  >
                    <IconPlus size={16} stroke={2} />
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', gap: spacing.sm }}>
                  <input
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
                    placeholder="New region name"
                    value={newRegionName}
                    onChange={(e) => setNewRegionName(e.target.value)}
                  />
                  <button
                    style={{
                      padding: '10px 16px',
                      backgroundColor: colors.surfaceLight,
                      color: colors.text,
                      border: `1px solid ${colors.border}`,
                      borderRadius: borderRadius.md,
                      cursor: 'pointer',
                      fontSize: fontSize.sm,
                    }}
                    onClick={handleAddRegion}
                  >
                    Add
                  </button>
                  <button
                    style={{
                      padding: '10px 16px',
                      backgroundColor: colors.surfaceLight,
                      color: colors.text,
                      border: `1px solid ${colors.border}`,
                      borderRadius: borderRadius.md,
                      cursor: 'pointer',
                      fontSize: fontSize.sm,
                    }}
                    onClick={() => setShowNewRegion(false)}
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          )}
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
              cursor: loading || circuits.length === 0 || !selectedTier ? 'default' : 'pointer',
              fontSize: fontSize.sm,
              fontWeight: 600,
              opacity: loading || circuits.length === 0 || !selectedTier ? 0.6 : 1,
            }}
            onClick={handleAddEvent}
            disabled={loading || circuits.length === 0 || !selectedTier}
          >
            {loading ? 'Adding…' : 'Add to circuit'}
          </button>
        </div>
      </div>
    </div>
  );
}