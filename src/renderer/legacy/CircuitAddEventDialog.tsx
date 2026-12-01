// @ts-nocheck — kept from the previous version; typed checks are relaxed for these screens.
// src/components/CircuitAddEventDialog.tsx
import React, { useState, useEffect, useRef } from 'react';
import { colors, spacing, borderRadius, fontSize } from './styles';
import { IconPlus, IconX } from '@tabler/icons-react';

interface CircuitAddEventDialogProps {
  isOpen: boolean;
  onClose: () => void;
  circuitId: number;
  circuitName: string;
  gameId?: number;
  onEventAdded: () => void;
}

interface AvailableEvent {
  event_id: number;
  event_name: string;
  tournament_name: string;
  tournament_id: number;
  start_at: number;
  game_name: string;
  num_entrants: number;
}

export function CircuitAddEventDialog({
  isOpen,
  onClose,
  circuitId,
  circuitName,
  gameId,
  onEventAdded,
}: CircuitAddEventDialogProps) {
  const [allEvents, setAllEvents] = useState<AvailableEvent[]>([]);
  const [filteredEvents, setFilteredEvents] = useState<AvailableEvent[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<number | null>(null);
  const [tiers, setTiers] = useState<string[]>([]);
  const [selectedTier, setSelectedTier] = useState<string>('');
  const [region, setRegion] = useState<string>('');
  const [regions, setRegions] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState({ type: 'idle', message: '' });
  const [showNewRegion, setShowNewRegion] = useState(false);
  const [newRegionName, setNewRegionName] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen && circuitId) {
      loadAvailableEvents();
      loadTiers();
      loadRegions();
      setTimeout(() => {
        if (searchInputRef.current) {
          searchInputRef.current.focus();
        }
      }, 100);
    }
  }, [isOpen, circuitId, gameId]);

  useEffect(() => {
    if (searchQuery.trim() === '') {
      setFilteredEvents(allEvents);
    } else {
      const query = searchQuery.toLowerCase();
      const filtered = allEvents.filter(
        (event) =>
          event.tournament_name.toLowerCase().includes(query) ||
          event.event_name.toLowerCase().includes(query) ||
          event.game_name.toLowerCase().includes(query)
      );
      setFilteredEvents(filtered);
    }
  }, [searchQuery, allEvents]);

  const loadAvailableEvents = async () => {
    setLoading(true);
    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.getAvailableEvents(circuitId, gameId);
      if (result) {
        setAllEvents(result);
        setFilteredEvents(result);
        if (result.length > 0) {
          setSelectedEvent(result[0].event_id);
        }
      }
    } catch (err) {
      console.error('Error loading available events:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadTiers = async () => {
    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.getTiers(circuitId);
      if (result && result.length > 0) {
        setTiers(result);
        setSelectedTier(result[0]);
      }
    } catch (err) {
      console.error('Error loading tiers:', err);
    }
  };

  const loadRegions = async () => {
    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.getRegions();
      if (result) {
        setRegions(result);
      }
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
    if (!selectedEvent) {
      setStatus({ type: 'error', message: 'Please select an event' });
      return;
    }
    if (!selectedTier) {
      setStatus({ type: 'error', message: 'Please select a tier' });
      return;
    }

    setLoading(true);
    setStatus({ type: 'loading', message: 'Adding event to circuit…' });

    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.addEvent({
        circuit_id: circuitId,
        event_id: selectedEvent,
        tier_name: selectedTier,
        region: region || undefined,
      });

      if (result.success) {
        setStatus({ type: 'success', message: 'Event added' });
        onEventAdded();
        setTimeout(() => {
          onClose();
        }, 1000);
      } else {
        setStatus({ type: 'error', message: `${result.message}` });
      }
    } catch (err) {
      setStatus({ type: 'error', message: `Error: ${err.message}` });
    } finally {
      setLoading(false);
    }
  };

  const formatDate = (timestamp?: number) => {
    if (!timestamp) return 'TBA';
    return new Date(timestamp * 1000).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  };

  const clearSearch = () => {
    setSearchQuery('');
    if (searchInputRef.current) {
      searchInputRef.current.focus();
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
      zIndex: 180,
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
              Add an event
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

          {/* ── Search Bar ── */}
          <div style={{ marginBottom: spacing.md }}>
            <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
              Search
            </label>
            <div style={{ display: 'flex', gap: spacing.sm }}>
              <input
                ref={searchInputRef}
                style={{
                  flex: 1,
                  padding: '10px 12px',
                  backgroundColor: colors.background,
                  color: colors.text,
                  border: `1px solid ${colors.border}`,
                  borderRadius: borderRadius.md,
                  fontSize: fontSize.sm,
                  outline: 'none',
                  cursor: 'text',
                }}
                type="text"
                placeholder="Search by tournament, event or game"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onClick={(e) => e.stopPropagation()}
              />
              {searchQuery && (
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
                  onClick={clearSearch}
                >
                  <IconX size={16} stroke={1.8} />
                </button>
              )}
            </div>
            <div style={{ color: colors.textDim, fontSize: fontSize.xs, marginTop: '4px' }}>
              {filteredEvents.length} of {allEvents.length} events available
              {searchQuery && ` (filtered by "${searchQuery}")`}
            </div>
          </div>

          {/* ── Event Selection ── */}
          <div style={{ marginBottom: spacing.md }}>
            <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
              Event <span style={{ color: colors.error }}>*</span>
            </label>
            {loading && allEvents.length === 0 ? (
              <div style={{ color: colors.textDim, textAlign: 'center', padding: spacing.md }}>
                Loading events…
              </div>
            ) : filteredEvents.length === 0 ? (
              <div style={{ 
                color: colors.textDim, 
                textAlign: 'center', 
                padding: spacing.md,
                backgroundColor: colors.background,
                borderRadius: borderRadius.md,
                border: `1px solid ${colors.borderLight}`,
              }}>
                {searchQuery ? (
                  <>No events match "<strong>{searchQuery}</strong>"</>
                ) : (
                  <>No events left to add. They may all be in this circuit already.</>
                )}
                <div style={{ fontSize: fontSize.xs, marginTop: spacing.xs }}>
                  {searchQuery ? 'Try a different search term.' : 'Import more tournaments to add them here.'}
                </div>
              </div>
            ) : (
              <div style={{
                maxHeight: '280px',
                overflow: 'auto',
                backgroundColor: colors.background,
                borderRadius: borderRadius.md,
                border: `1px solid ${colors.border}`,
              }}>
                {filteredEvents.map((event) => (
                  <div
                    key={event.event_id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      padding: `${spacing.sm} ${spacing.md}`,
                      cursor: 'pointer',
                      backgroundColor: selectedEvent === event.event_id ? colors.surfaceLight : 'transparent',
                      borderBottom: `1px solid ${colors.borderLight}`,
                      transition: 'background 0.15s ease',
                    }}
                    onClick={() => setSelectedEvent(event.event_id)}
                    onMouseEnter={(e) => {
                      if (selectedEvent !== event.event_id) {
                        e.currentTarget.style.backgroundColor = colors.surfaceLight;
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (selectedEvent !== event.event_id) {
                        e.currentTarget.style.backgroundColor = 'transparent';
                      }
                    }}
                  >
                    <input
                      type="radio"
                      checked={selectedEvent === event.event_id}
                      onChange={() => setSelectedEvent(event.event_id)}
                      style={{ accentColor: colors.primary, marginRight: spacing.sm, flexShrink: 0 }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ color: colors.text, fontSize: fontSize.sm, fontWeight: '500' }}>
                        {event.tournament_name}
                      </div>
                      <div style={{ color: colors.textDim, fontSize: fontSize.xs }}>
                        <span style={{ marginRight: '12px' }}>{event.event_name}</span>
                        <span style={{ marginRight: '12px', color: colors.textFaint }}>{formatDate(event.start_at)}</span>
                        {event.num_entrants ? <span style={{ color: colors.textFaint }}>{event.num_entrants} entrants</span> : null}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ── Tier Selection ── */}
          <div style={{ marginBottom: spacing.md }}>
            <label style={{ color: colors.textDim, fontSize: fontSize.sm, display: 'block', marginBottom: '4px' }}>
              Tier <span style={{ color: colors.error }}>*</span>
            </label>
            {tiers.length === 0 ? (
              <div style={{ 
                color: colors.textDim, 
                fontSize: fontSize.sm,
                padding: spacing.sm,
                backgroundColor: colors.background,
                borderRadius: borderRadius.md,
                border: `1px solid ${colors.borderLight}`,
              }}>
                No tiers yet. Set them up under Points first (for direct qualification, use "Add qualifier tier").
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
                {tiers.map((tier) => (
                  <option key={tier} value={tier}>{tier}</option>
                ))}
              </select>
            )}
          </div>

          {/* ── Region Selection ── */}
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
              cursor: loading || filteredEvents.length === 0 ? 'default' : 'pointer',
              fontSize: fontSize.sm,
              fontWeight: 600,
              opacity: loading || filteredEvents.length === 0 || !selectedTier ? 0.6 : 1,
            }}
            onClick={handleAddEvent}
            disabled={loading || filteredEvents.length === 0 || !selectedTier}
          >
            {loading ? 'Adding…' : 'Add event'}
          </button>
        </div>
      </div>
    </div>
  );
}