// @ts-nocheck — kept from the previous version; typed checks are relaxed for these screens.
// src/components/CircuitRegionRulesDialog.tsx
import React, { useState, useEffect } from 'react';
import { colors, spacing, borderRadius, fontSize } from './styles';
import { IconX } from '@tabler/icons-react';
import { useApp } from '../lib/app-context';

interface RegionRule {
  id?: number;
  circuit_id: number;
  region_name: string;
  max_events: number;
  tier_group?: string;
}

interface CircuitRegionRulesDialogProps {
  isOpen: boolean;
  onClose: () => void;
  circuitId: number;
  circuitName: string;
  regions: string[];
  tiers: string[];
  onSave: () => void;
}

export function CircuitRegionRulesDialog({
  isOpen,
  onClose,
  circuitId,
  circuitName,
  regions,
  tiers,
  onSave,
}: CircuitRegionRulesDialogProps) {
  const app = useApp();
  const [rules, setRules] = useState<RegionRule[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState({ type: 'idle', message: '' });

  // New rule form
  const [newRegion, setNewRegion] = useState('');
  const [newMax, setNewMax] = useState(2);
  const [newTier, setNewTier] = useState('4★');

  useEffect(() => {
    if (isOpen && circuitId) {
      loadRules();
      setNewRegion(regions[0] || '');
      setNewMax(2);
      // Default to the first tier that looks like a star tier, else first tier
      const starTier = tiers.find(t => t.includes('★'));
      setNewTier(starTier || tiers[0] || '');
      setStatus({ type: 'idle', message: '' });
    }
  }, [isOpen, circuitId]);

  const loadRules = async () => {
    setLoading(true);
    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.getRegionRules(circuitId);
      if (result) {
        setRules(result);
      }
    } catch (err) {
      console.error('Error loading region rules:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleAddRule = async () => {
    if (!newRegion) {
      setStatus({ type: 'error', message: 'Please select a region' });
      return;
    }
    if (!newTier) {
      setStatus({ type: 'error', message: 'Please select a tier' });
      return;
    }
    if (newMax < 1) {
      setStatus({ type: 'error', message: 'Max events must be at least 1' });
      return;
    }

    setLoading(true);
    setStatus({ type: 'loading', message: 'Saving rule…' });

    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.addRegionRule({
        circuit_id: circuitId,
        region_name: newRegion,
        max_events: newMax,
        tier_group: newTier,
      });

      if (result.success) {
        setStatus({ type: 'success', message: `${result.message}` });
        await loadRules();
        onSave();
        setTimeout(() => setStatus({ type: 'idle', message: '' }), 2000);
      } else {
        setStatus({ type: 'error', message: `${result.message}` });
      }
    } catch (err) {
      setStatus({ type: 'error', message: `Error: ${err.message}` });
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteRule = async (id: number, regionName: string, tier: string) => {
    const { confirmed } = await app.confirm({ title: 'Remove this cap?', message: `${regionName} events in ${tier === '*' ? 'every tier' : tier} will all count again.`, confirmLabel: 'Remove cap', danger: true });
    if (!confirmed) return;

    setLoading(true);
    try {
      // @ts-ignore
      await window.electronAPI.circuit.deleteRegionRule(id);
      await loadRules();
      onSave();
      setStatus({ type: 'success', message: `Removed rule for ${regionName} (${tier})` });
      setTimeout(() => setStatus({ type: 'idle', message: '' }), 2000);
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
      top: 0, left: 0, right: 0, bottom: 0,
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
        maxWidth: '700px',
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
              Region rules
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
          {/* Explanation */}
          <div style={{
            padding: spacing.sm,
            backgroundColor: colors.background,
            borderRadius: borderRadius.md,
            border: `1px solid ${colors.borderLight}`,
            marginBottom: spacing.md,
            color: colors.textDim,
            fontSize: fontSize.xs,
            lineHeight: '1.5',
          }}>
            <strong style={{ color: colors.text }}>How it works:</strong> Rules are <strong style={{ color: colors.text }}>tier-scoped</strong>. A rule only applies to events in that tier. Within a tier, for each region, only the top N scoring events count.
            <br /><br />
            Example matching the GBVSR rule: create a rule for tier <strong style={{ color: colors.text }}>4★</strong>, region <strong style={{ color: colors.text }}>Europe</strong>, max <strong style={{ color: colors.text }}>2</strong>. Then a second rule for tier <strong style={{ color: colors.text }}>4★</strong>, region <strong style={{ color: colors.text }}>North America</strong>, max <strong style={{ color: colors.text }}>2</strong>. Etc. 5★, 3★, 2★ events are unaffected.
          </div>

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

          {/* Existing rules */}
          <div style={{ marginBottom: spacing.lg }}>
            <h4 style={{ color: colors.text, marginBottom: spacing.sm, fontSize: fontSize.sm }}>
              Active caps ({rules.length})
            </h4>

            {rules.length === 0 ? (
              <div style={{
                padding: spacing.md,
                textAlign: 'center',
                backgroundColor: colors.background,
                borderRadius: borderRadius.md,
                border: `1px solid ${colors.borderLight}`,
                color: colors.textDim,
                fontSize: fontSize.sm,
              }}>
                No region caps configured. All events count by tier limits only.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: spacing.xs }}>
                {rules.map((rule) => (
                  <div
                    key={rule.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: `${spacing.sm} ${spacing.md}`,
                      backgroundColor: colors.background,
                      borderRadius: borderRadius.sm,
                      border: `1px solid ${colors.borderLight}`,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
                      <span style={{
                        padding: '2px 8px',
                        backgroundColor: colors.goldSoft,
                        color: colors.gold,
                        borderRadius: borderRadius.sm,
                        fontSize: fontSize.xs,
                        fontWeight: '600',
                      }}>
                        {rule.tier_group || '*'}
                      </span>
                      <span style={{ color: colors.text, fontWeight: '500' }}>
                        {rule.region_name}
                      </span>
                      <span style={{
                        padding: '2px 10px',
                        backgroundColor: colors.azureSoft,
                        color: colors.azureText,
                        borderRadius: borderRadius.sm,
                        fontSize: fontSize.xs,
                        fontWeight: '600',
                      }}>
                        Max {rule.max_events} event{rule.max_events === 1 ? '' : 's'}
                      </span>
                    </div>
                    <button
                      style={{
                        padding: '4px 12px',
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
                      onClick={() => rule.id && handleDeleteRule(rule.id, rule.region_name, rule.tier_group || '*')}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Add new rule */}
          <div style={{
            backgroundColor: colors.background,
            borderRadius: borderRadius.md,
            padding: spacing.md,
            border: `1px solid ${colors.borderLight}`,
          }}>
            <h4 style={{ color: colors.text, marginTop: 0, marginBottom: spacing.md, fontSize: fontSize.sm }}>
              Add or update a cap
            </h4>

            <div style={{ display: 'flex', gap: spacing.md, marginBottom: spacing.md, flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: '110px' }}>
                <label style={{ color: colors.textDim, fontSize: fontSize.xs, display: 'block', marginBottom: '4px' }}>
                  Tier
                </label>
                <select
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    backgroundColor: colors.surface,
                    color: colors.text,
                    border: `1px solid ${colors.border}`,
                    borderRadius: borderRadius.sm,
                    fontSize: fontSize.sm,
                    outline: 'none',
                  }}
                  value={newTier}
                  onChange={(e) => setNewTier(e.target.value)}
                >
                  <option value="*">All tiers</option>
                  {tiers.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div style={{ flex: 2, minWidth: '140px' }}>
                <label style={{ color: colors.textDim, fontSize: fontSize.xs, display: 'block', marginBottom: '4px' }}>
                  Region
                </label>
                <select
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    backgroundColor: colors.surface,
                    color: colors.text,
                    border: `1px solid ${colors.border}`,
                    borderRadius: borderRadius.sm,
                    fontSize: fontSize.sm,
                    outline: 'none',
                  }}
                  value={newRegion}
                  onChange={(e) => setNewRegion(e.target.value)}
                >
                  <option value="">Select a region</option>
                  {regions.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div style={{ flex: 1, minWidth: '90px' }}>
                <label style={{ color: colors.textDim, fontSize: fontSize.xs, display: 'block', marginBottom: '4px' }}>
                  Max events
                </label>
                <input
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    backgroundColor: colors.surface,
                    color: colors.text,
                    border: `1px solid ${colors.border}`,
                    borderRadius: borderRadius.sm,
                    fontSize: fontSize.sm,
                    outline: 'none',
                  }}
                  type="number"
                  min="1"
                  max="50"
                  value={newMax}
                  onChange={(e) => setNewMax(parseInt(e.target.value) || 1)}
                />
              </div>
            </div>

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
                width: '100%',
              }}
              onClick={handleAddRule}
              disabled={loading}
            >
              {loading ? 'Saving…' : 'Save rule'}
            </button>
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
            Close
          </button>
        </div>
      </div>
    </div>
  );
}