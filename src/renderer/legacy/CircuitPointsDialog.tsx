// @ts-nocheck — kept from the previous version; typed checks are relaxed for these screens.
// src/components/CircuitPointsDialog.tsx
import React, { useState, useEffect } from 'react';
import { colors, spacing, borderRadius, fontSize } from './styles';
import { IconX } from '@tabler/icons-react';
import { useApp } from '../lib/app-context';

interface PointsConfig {
  id?: number;
  tier_name: string;
  tier_group?: string;
  best_limit: number;
  placement: string;
  points: number;
  tier_order: number;
  placement_order: number;
}

interface TierAutoQualifyInfo {
  enabled: boolean;
  cascadeDepth: number | null;
  slots?: number;
}

/** Stored pass-down depth that means "no limit". */
const NO_LIMIT = 999;
const ordinal = (n: number) => {
  const v = n % 100;
  return `${n}${v >= 11 && v <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] || 'th'}`;
};

interface CircuitPointsDialogProps {
  isOpen: boolean;
  onClose: () => void;
  circuitId: number;
  circuitName: string;
  onSave: () => void;
}

export function CircuitPointsDialog({
  isOpen,
  onClose,
  circuitId,
  circuitName,
  onSave
}: CircuitPointsDialogProps) {
  const app = useApp();
  const [configs, setConfigs] = useState<PointsConfig[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState({ type: 'idle', message: '' });

  // ── Tier auto-qualify settings (loaded from backend) ──
  const [tierAutoQualify, setTierAutoQualify] = useState<{ [tier: string]: TierAutoQualifyInfo }>({});

  // ── New tier form state ──
  const [newTierName, setNewTierName] = useState('');
  const [newTierGroup, setNewTierGroup] = useState('');
  const [newBestLimit, setNewBestLimit] = useState(1);
  const [newPlacements, setNewPlacements] = useState<{ placement: string; points: number }[]>([]);
  const [newAutoQualifier, setNewAutoQualifier] = useState(false);
  const [newCascadeDepth, setNewCascadeDepth] = useState<number | ''>('');
  const [showAddTier, setShowAddTier] = useState(false);

  // ── Direct qualifier tier (no points): spots per event and how far a spot passes down ──
  const [qualForm, setQualForm] = useState<null | { oldName: string | null; name: string; slots: number; limited: boolean; passTo: number }>(null);

  // ── Edit tier state ──
  const [editingTier, setEditingTier] = useState<string | null>(null);
  const [editTierName, setEditTierName] = useState('');
  const [editTierGroup, setEditTierGroup] = useState('');
  const [editBestLimit, setEditBestLimit] = useState(1);
  const [editPlacements, setEditPlacements] = useState<{ placement: string; points: number; placement_order: number }[]>([]);
  const [editAutoQualifier, setEditAutoQualifier] = useState(false);
  const [editCascadeDepth, setEditCascadeDepth] = useState<number | ''>('');

  useEffect(() => {
    if (isOpen && circuitId) {
      loadAll();
    }
  }, [isOpen, circuitId]);

  const loadAll = async () => {
    setLoading(true);
    try {
      // @ts-ignore
      const result = await window.electronAPI.circuit.getPointsConfig(circuitId);
      setConfigs(result || []);

      // @ts-ignore
      const aq = await window.electronAPI.circuit.getTierAutoQualify(circuitId);
      setTierAutoQualify(aq || {});
    } catch (err) {
      console.error('Error loading config:', err);
    } finally {
      setLoading(false);
    }
  };

  /** A tier whose spots qualify players straight to the Finals and give no points. */
  const isQualifierTier = (tierName: string) =>
    !!tierAutoQualify[tierName]?.enabled && configs.filter((c) => c.tier_name === tierName).every((c) => !c.points);

  const qualifierSummary = (tierName: string) => {
    const aq = tierAutoQualify[tierName];
    const slots = aq?.slots || 1;
    const depth = aq?.cascadeDepth || slots;
    return `${slots} Finals spot${slots === 1 ? '' : 's'} per event · ${depth >= NO_LIMIT ? 'passes down with no limit' : depth > slots ? `passes down to ${ordinal(depth)}` : 'no pass-down'}`;
  };

  const startEditQualifier = (tierName: string) => {
    const aq = tierAutoQualify[tierName];
    const slots = aq?.slots || 1;
    const depth = aq?.cascadeDepth || slots;
    setQualForm({ oldName: tierName, name: tierName, slots, limited: depth < NO_LIMIT, passTo: depth < NO_LIMIT ? depth : Math.max(3, slots) });
  };

  const saveQualifier = async () => {
    if (!qualForm) return;
    setLoading(true);
    try {
      // @ts-ignore
      const res = await window.electronAPI.circuit.saveQualifierTier({
        circuit_id: circuitId,
        old_name: qualForm.oldName,
        tier_name: qualForm.name,
        slots: qualForm.slots,
        pass_down_to: qualForm.limited ? qualForm.passTo : null,
      });
      setStatus({ type: res?.success ? 'success' : 'error', message: res?.message || 'Could not save' });
      if (res?.success) {
        setQualForm(null);
        await loadAll();
        onSave();
        setTimeout(() => setStatus({ type: 'idle', message: '' }), 3000);
      }
    } catch (err: any) {
      setStatus({ type: 'error', message: `Error: ${err.message}` });
    } finally {
      setLoading(false);
    }
  };

  const renderQualifierForm = () => {
    if (!qualForm) return null;
    const input = { padding: '8px 10px', backgroundColor: colors.surface, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: fontSize.sm, outline: 'none' };
    const set = (patch: any) => setQualForm({ ...qualForm, ...patch });
    return (
      <div style={{ backgroundColor: colors.background, borderRadius: borderRadius.md, padding: spacing.md, border: `1px solid ${colors.azureLine}`, marginBottom: spacing.md }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm }}>
          <h4 style={{ color: colors.text, margin: 0 }}>{qualForm.oldName ? `Edit ${qualForm.oldName}` : 'New qualifier tier'}</h4>
          <button className="legacy-icon-btn" aria-label="Close" style={{ background: 'none', border: 'none', color: colors.textDim, cursor: 'pointer', display: 'flex', padding: '4px' }} onClick={() => setQualForm(null)}>
            <IconX size={16} stroke={1.8} />
          </button>
        </div>
        <div style={{ color: colors.textDim, fontSize: fontSize.xs, lineHeight: 1.5, marginBottom: spacing.md }}>
          Direct qualification, no points: each event in this tier sends its top finishers to the Finals. If a player is already qualified, the spot goes to the next player down.
        </div>
        <label style={{ display: 'block', color: colors.textDim, fontSize: fontSize.xs, marginBottom: '4px' }}>Tier name</label>
        <input style={{ ...input, width: '100%', boxSizing: 'border-box', marginBottom: spacing.md }} value={qualForm.name} placeholder="e.g. Qualifier, Platinum" onChange={(e) => set({ name: e.target.value })} />
        <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md, color: colors.text, fontSize: fontSize.sm }}>
          Finals spots per event
          <input type="number" min="1" max="16" style={{ ...input, width: '64px', textAlign: 'center' }} value={qualForm.slots} onChange={(e) => set({ slots: Math.max(1, parseInt(e.target.value) || 1) })} />
        </div>
        <div style={{ color: colors.text, fontSize: fontSize.sm, marginBottom: '6px' }}>When a player is already qualified</div>
        <label style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, color: colors.text, fontSize: fontSize.sm, cursor: 'pointer', marginBottom: '6px' }}>
          <input type="radio" checked={!qualForm.limited} onChange={() => set({ limited: false })} style={{ accentColor: colors.primary }} />
          Pass the spot down with no limit
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, color: colors.text, fontSize: fontSize.sm, cursor: 'pointer', flexWrap: 'wrap' }}>
          <input type="radio" checked={qualForm.limited} onChange={() => set({ limited: true })} style={{ accentColor: colors.primary }} />
          Pass it down to
          <input type="number" min={qualForm.slots} style={{ ...input, width: '64px', textAlign: 'center', opacity: qualForm.limited ? 1 : 0.5 }} value={qualForm.passTo} disabled={!qualForm.limited} onChange={(e) => set({ passTo: Math.max(1, parseInt(e.target.value) || 1) })} />
          place, then it goes to the last chance qualifier
        </label>
        <button
          style={{ marginTop: spacing.md, padding: '10px 24px', backgroundColor: colors.primary, color: colors.textBright, border: 'none', borderRadius: borderRadius.md, cursor: loading ? 'default' : 'pointer', fontSize: fontSize.sm, fontWeight: 600, opacity: loading ? 0.6 : 1, width: '100%' }}
          onClick={saveQualifier}
          disabled={loading}
        >{loading ? 'Saving…' : 'Save qualifier tier'}</button>
      </div>
    );
  };

  // ── Start editing a tier ──
  const startEditTier = (tierName: string) => {
    const tierConfigs = configs.filter(c => c.tier_name === tierName);
    if (tierConfigs.length === 0) return;

    const aq = tierAutoQualify[tierName];

    setEditingTier(tierName);
    setEditTierName(tierConfigs[0].tier_name);
    setEditTierGroup(tierConfigs[0].tier_group || '');
    setEditBestLimit(tierConfigs[0].best_limit || 1);
    setEditPlacements(
      tierConfigs
        .sort((a, b) => (a.placement_order || 0) - (b.placement_order || 0))
        .map(c => ({
          placement: c.placement,
          points: c.points,
          placement_order: c.placement_order || 0,
        }))
    );
    setEditAutoQualifier(!!aq?.enabled);
    setEditCascadeDepth(aq?.cascadeDepth ?? '');
  };

  const cancelEdit = () => {
    setEditingTier(null);
    setEditTierName('');
    setEditTierGroup('');
    setEditBestLimit(1);
    setEditPlacements([]);
    setEditAutoQualifier(false);
    setEditCascadeDepth('');
  };

  const updateEditPlacement = (index: number, field: string, value: any) => {
    const updated = [...editPlacements];
    updated[index] = { ...updated[index], [field]: value };
    setEditPlacements(updated);
  };

  const addEditPlacement = () => {
    setEditPlacements([
      ...editPlacements,
      { placement: '', points: 0, placement_order: editPlacements.length }
    ]);
  };

  const removeEditPlacement = (index: number) => {
    const updated = editPlacements.filter((_, i) => i !== index);
    setEditPlacements(updated);
  };

  // 0 points is fine on a tier that sends its top finishers straight to the Finals (the spot is the prize).
  const validatePlacements = (
    placements: { placement: string; points: number }[],
    directSpots = false
  ): string | null => {
    if (placements.length === 0) return 'At least one placement is required';
    for (const p of placements) {
      if (!p.placement.trim()) return 'All placements must have a name';
      if (p.points < 0) return 'Points cannot be negative';
      if (p.points === 0 && !directSpots) {
        return `Placement "${p.placement}" must have points > 0 (or turn on direct qualification for this tier: then 0 means "the Finals spot, no points")`;
      }
    }
    return null;
  };

  // ── Save edited tier ──
  const saveEditTier = async () => {
    if (!editTierName.trim()) {
      setStatus({ type: 'error', message: 'Tier name is required' });
      return;
    }
    const validErr = validatePlacements(editPlacements, editAutoQualifier);
    if (validErr) {
      setStatus({ type: 'error', message: `${validErr}` });
      return;
    }
    if (editAutoQualifier && editCascadeDepth !== '' && editCascadeDepth < 1) {
      setStatus({ type: 'error', message: 'Cascade depth must be at least 1' });
      return;
    }

    setLoading(true);
    setStatus({ type: 'loading', message: 'Saving tier changes…' });

    try {
      const oldTierName = editingTier!;
      const newTierNameTrim = editTierName.trim();

      // Delete all existing configs for this tier
      const tierConfigs = configs.filter(c => c.tier_name === oldTierName);
      for (const config of tierConfigs) {
        if (config.id) {
          // @ts-ignore
          await window.electronAPI.circuit.deletePointsConfig(config.id);
        }
      }

      // If tier was renamed, clear auto-qual for the old name
      if (oldTierName !== newTierNameTrim) {
        // @ts-ignore
        await window.electronAPI.circuit.setTierAutoQualify({
          circuit_id: circuitId,
          tier_group: oldTierName,
          enabled: false,
        });
      }

      // Save new configs
      for (let i = 0; i < editPlacements.length; i++) {
        const p = editPlacements[i];
        // @ts-ignore
        await window.electronAPI.circuit.addPointsConfig({
          circuit_id: circuitId,
          tier_name: newTierNameTrim,
          tier_group: editTierGroup.trim() || null,
          best_limit: editBestLimit,
          placement: p.placement,
          points: p.points,
          tier_order: tierConfigs[0]?.tier_order || 0,
          placement_order: i,
        });
      }

      // Set tier-level auto-qualify
      // @ts-ignore
      await window.electronAPI.circuit.setTierAutoQualify({
        circuit_id: circuitId,
        tier_group: newTierNameTrim,
        enabled: editAutoQualifier,
        cascade_depth:
          editAutoQualifier && typeof editCascadeDepth === 'number' && editCascadeDepth > 0
            ? editCascadeDepth
            : null,
      });

      setStatus({ type: 'success', message: `Tier "${newTierNameTrim}" updated` });
      cancelEdit();
      await loadAll();
      onSave();

      setTimeout(() => setStatus({ type: 'idle', message: '' }), 3000);
    } catch (err: any) {
      setStatus({ type: 'error', message: `Error: ${err.message}` });
    } finally {
      setLoading(false);
    }
  };

  // ── New tier ──
  const addPlacementField = () => {
    setNewPlacements([...newPlacements, { placement: '', points: 0 }]);
  };

  const updatePlacement = (index: number, field: string, value: any) => {
    const updated = [...newPlacements];
    updated[index] = { ...updated[index], [field]: value };
    setNewPlacements(updated);
  };

  const removePlacement = (index: number) => {
    const updated = newPlacements.filter((_, i) => i !== index);
    setNewPlacements(updated);
  };

  const saveTierConfig = async () => {
    if (!newTierName.trim()) {
      setStatus({ type: 'error', message: 'Tier name is required' });
      return;
    }
    const validErr = validatePlacements(newPlacements, newAutoQualifier);
    if (validErr) {
      setStatus({ type: 'error', message: `${validErr}` });
      return;
    }
    if (newAutoQualifier && newCascadeDepth !== '' && newCascadeDepth < 1) {
      setStatus({ type: 'error', message: 'Cascade depth must be at least 1' });
      return;
    }

    setLoading(true);
    setStatus({ type: 'loading', message: 'Saving tier configuration…' });

    try {
      const maxOrder = configs.reduce((max, c) => Math.max(max, c.tier_order || 0), 0);
      const tierNameTrim = newTierName.trim();

      for (let i = 0; i < newPlacements.length; i++) {
        const p = newPlacements[i];
        // @ts-ignore
        await window.electronAPI.circuit.addPointsConfig({
          circuit_id: circuitId,
          tier_name: tierNameTrim,
          tier_group: newTierGroup.trim() || null,
          best_limit: newBestLimit,
          placement: p.placement,
          points: p.points,
          tier_order: maxOrder + 1,
          placement_order: i,
        });
      }

      // @ts-ignore
      await window.electronAPI.circuit.setTierAutoQualify({
        circuit_id: circuitId,
        tier_group: tierNameTrim,
        enabled: newAutoQualifier,
        cascade_depth:
          newAutoQualifier && typeof newCascadeDepth === 'number' && newCascadeDepth > 0
            ? newCascadeDepth
            : null,
      });

      setStatus({
        type: 'success',
        message: `Tier "${tierNameTrim}" saved with ${newPlacements.length} placements${newAutoQualifier ? ' (auto-qualifier)' : ''}`
      });

      setNewTierName('');
      setNewTierGroup('');
      setNewBestLimit(1);
      setNewPlacements([]);
      setNewAutoQualifier(false);
      setNewCascadeDepth('');
      setShowAddTier(false);

      await loadAll();
      onSave();

      setTimeout(() => setStatus({ type: 'idle', message: '' }), 3000);
    } catch (err: any) {
      setStatus({ type: 'error', message: `Error: ${err.message}` });
    } finally {
      setLoading(false);
    }
  };

  const deleteConfig = async (id: number) => {
    const { confirmed } = await app.confirm({ title: 'Delete this placement?', message: 'Its points stop counting in this circuit.', confirmLabel: 'Delete', danger: true });
    if (!confirmed) return;
    try {
      // @ts-ignore
      await window.electronAPI.circuit.deletePointsConfig(id);
      await loadAll();
      onSave();
    } catch (err) {
      console.error('Error deleting config:', err);
    }
  };

  const deleteWholeTier = async (tierName: string) => {
    const { confirmed } = await app.confirm({ title: `Delete the ${tierName} tier?`, message: 'This removes every placement and its points for the tier.', confirmLabel: 'Delete tier', danger: true });
    if (!confirmed) return;
    const tierConfigs = configs.filter(c => c.tier_name === tierName);
    for (const c of tierConfigs) {
      if (c.id) {
        // @ts-ignore
        await window.electronAPI.circuit.deletePointsConfig(c.id);
      }
    }
    // Also remove auto-qualifier flag for this tier
    // @ts-ignore
    await window.electronAPI.circuit.setTierAutoQualify({
      circuit_id: circuitId,
      tier_group: tierName,
      enabled: false,
    });
    await loadAll();
    onSave();
  };

  if (!isOpen) return null;

  const groupedConfigs: { [key: string]: PointsConfig[] } = {};
  for (const config of configs) {
    if (!groupedConfigs[config.tier_name]) {
      groupedConfigs[config.tier_name] = [];
    }
    groupedConfigs[config.tier_name].push(config);
  }

  // ── Render Edit Form ──
  const renderEditForm = () => (
    <div style={{
      backgroundColor: colors.background,
      borderRadius: borderRadius.md,
      padding: spacing.md,
      border: `1px solid ${colors.primaryLine}`,
      marginBottom: spacing.md,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md }}>
        <h4 style={{ color: colors.text, margin: 0 }}>Edit {editingTier}</h4>
        <button className="legacy-icon-btn" aria-label="Close"
          style={{ background: 'none', border: 'none', color: colors.textDim, cursor: 'pointer', fontSize: fontSize.lg, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '4px', borderRadius: borderRadius.sm }}
          onClick={cancelEdit}
        ><IconX size={18} stroke={1.8} /></button>
      </div>

      <div style={{ display: 'flex', gap: spacing.md, marginBottom: spacing.md }}>
        <div style={{ flex: 2 }}>
          <label style={{ color: colors.textDim, fontSize: fontSize.xs, display: 'block', marginBottom: '4px' }}>
            Tier name <span style={{ color: colors.error }}>*</span>
          </label>
          <input
            style={{ width: '100%', padding: '8px 12px', backgroundColor: colors.surface, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: fontSize.sm, outline: 'none' }}
            type="text"
            value={editTierName}
            onChange={(e) => setEditTierName(e.target.value)}
          />
        </div>
        <div style={{ flex: 1 }}>
          <label style={{ color: colors.textDim, fontSize: fontSize.xs, display: 'block', marginBottom: '4px' }}>Events counted</label>
          <input
            style={{ width: '100%', padding: '8px 12px', backgroundColor: colors.surface, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: fontSize.sm, outline: 'none' }}
            type="number" min="1" value={editBestLimit}
            onChange={(e) => setEditBestLimit(parseInt(e.target.value) || 1)}
          />
        </div>
        <div style={{ flex: 1 }}>
          <label style={{ color: colors.textDim, fontSize: fontSize.xs, display: 'block', marginBottom: '4px' }}>Tier group (optional)</label>
          <input
            style={{ width: '100%', padding: '8px 12px', backgroundColor: colors.surface, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: fontSize.sm, outline: 'none' }}
            type="text"
            placeholder="e.g. 'S-Tier'"
            value={editTierGroup}
            onChange={(e) => setEditTierGroup(e.target.value)}
          />
        </div>
      </div>

      {/* Placements */}
      <div style={{ marginBottom: spacing.md }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm }}>
          <label style={{ color: colors.textDim, fontSize: fontSize.xs }}>
            Placements <span style={{ color: colors.error }}>*</span>
          </label>
          <button
            style={{ padding: '4px 12px', backgroundColor: colors.surfaceLight, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, cursor: 'pointer', fontSize: fontSize.xs }}
            onClick={addEditPlacement}
          >Add placement</button>
        </div>

        {editPlacements.length === 0 ? (
          <div style={{ color: colors.textDim, fontSize: fontSize.sm, textAlign: 'center', padding: spacing.md }}>
            No placements added yet.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: spacing.xs }}>
            {editPlacements.map((p, index) => (
              <div key={index} style={{ display: 'flex', gap: spacing.sm, alignItems: 'center', backgroundColor: colors.surface, padding: spacing.sm, borderRadius: borderRadius.sm, border: `1px solid ${colors.borderLight}` }}>
                <input
                  style={{ flex: 1, padding: '6px 10px', backgroundColor: colors.background, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: fontSize.sm, outline: 'none' }}
                  type="text"
                  placeholder="e.g. '1st', '2nd', 'Top 8'"
                  value={p.placement}
                  onChange={(e) => updateEditPlacement(index, 'placement', e.target.value)}
                />
                <input
                  style={{ width: '80px', padding: '6px 10px', backgroundColor: colors.background, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: fontSize.sm, outline: 'none' }}
                  type="number" min="0" placeholder="Points"
                  value={p.points}
                  onChange={(e) => updateEditPlacement(index, 'points', parseInt(e.target.value) || 0)}
                />
                <button
                  style={{ padding: '4px 8px', backgroundColor: 'transparent', color: colors.error, border: `1px solid ${colors.dangerLine}`, borderRadius: borderRadius.sm, cursor: 'pointer', fontSize: fontSize.xs, display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                  onClick={() => removeEditPlacement(index)}
                ><IconX size={14} stroke={2} /></button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Auto-Qualifier Tier */}
      <div style={{
        marginBottom: spacing.md,
        padding: spacing.sm,
        backgroundColor: colors.azureSoft,
        borderRadius: borderRadius.sm,
        border: `1px solid ${colors.azureLine}`,
      }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', color: colors.azureText, fontSize: fontSize.sm, fontWeight: '600', cursor: 'pointer', marginBottom: editAutoQualifier ? spacing.sm : 0 }}>
          <input
            type="checkbox"
            checked={editAutoQualifier}
            onChange={(e) => setEditAutoQualifier(e.target.checked)}
            style={{ accentColor: colors.primary, width: '16px', height: '16px' }}
          />
          This tier is an auto-qualifier
        </label>

        {editAutoQualifier && (
          <>
            <div style={{ color: colors.textDim, fontSize: fontSize.xs, lineHeight: 1.5, marginBottom: spacing.sm, paddingLeft: '24px' }}>
              The 1st place finisher of each event in this tier earns an auto-qualification. If they're already qualified, the slot cascades down.
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, paddingLeft: '24px' }}>
              <span style={{ color: colors.textDim, fontSize: fontSize.xs }}>
                Cascade down to placement:
              </span>
              <input
                style={{ width: '70px', padding: '6px 10px', backgroundColor: colors.surface, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: fontSize.sm, outline: 'none', textAlign: 'center' }}
                type="number"
                min="1"
                placeholder="e.g. 8"
                value={editCascadeDepth}
                onChange={(e) => {
                  const v = e.target.value;
                  setEditCascadeDepth(v === '' ? '' : parseInt(v) || '');
                }}
              />
              <span style={{ color: colors.textDim, fontSize: fontSize.xs }}>
                (blank = only 1st place)
              </span>
            </div>
          </>
        )}
      </div>

      <button
        style={{ padding: '10px 24px', backgroundColor: colors.primary, color: colors.textBright, border: 'none', borderRadius: borderRadius.md, cursor: loading ? 'default' : 'pointer', fontSize: fontSize.sm, fontWeight: 600, opacity: loading ? 0.6 : 1, width: '100%' }}
        onClick={saveEditTier}
        disabled={loading}
      >
        {loading ? 'Saving…' : 'Save changes'}
      </button>
    </div>
  );

  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
      backgroundColor: colors.overlay, backdropFilter: 'blur(2px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 180, padding: spacing.lg,
    }}>
      <div style={{
        backgroundColor: colors.surface,
        borderRadius: borderRadius.lg,
        maxWidth: '900px', width: '100%',
        maxHeight: '90vh',
        display: 'flex', flexDirection: 'column',
        overflow: 'hidden',
        border: `1px solid ${colors.border}`,
        boxShadow: '0 24px 64px rgba(0, 0, 0, 0.5)',
      }}>
        <div style={{
          padding: spacing.lg,
          borderBottom: `1px solid ${colors.borderLight}`,
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        }}>
          <div>
            <h2 style={{ fontSize: fontSize.xl, color: colors.text, margin: 0 }}>
              Points
            </h2>
            <p style={{ color: colors.textDim, fontSize: fontSize.sm, margin: '4px 0 0 0' }}>
              {circuitName}
            </p>
          </div>
          <button className="legacy-icon-btn" aria-label="Close"
            style={{ background: 'none', border: 'none', color: colors.textDim, fontSize: fontSize.xl, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '4px', borderRadius: borderRadius.sm }}
            onClick={onClose}
          ><IconX size={18} stroke={1.8} /></button>
        </div>

        <div style={{ padding: spacing.lg, overflowY: 'auto', flex: 1 }}>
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

          {editingTier && renderEditForm()}
          {!editingTier && renderQualifierForm()}

          {/* Existing Tiers */}
          {Object.keys(groupedConfigs).length > 0 && !editingTier && (
            <div style={{ marginBottom: spacing.lg }}>
              <h4 style={{ color: colors.text, marginBottom: spacing.md }}>Tiers</h4>
              {Object.entries(groupedConfigs).map(([tierName, tierConfigs]) => {
                const aq = tierAutoQualify[tierName];
                const direct = isQualifierTier(tierName);
                return (
                  <div
                    key={tierName}
                    style={{
                      backgroundColor: colors.background,
                      borderRadius: borderRadius.md,
                      padding: spacing.md,
                      marginBottom: spacing.md,
                      border: `1px solid ${colors.borderLight}`,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm }}>
                      <div>
                        <span style={{ color: colors.text, fontWeight: '600' }}>{tierName}</span>
                        {direct ? (
                          <span style={{ marginLeft: spacing.sm, padding: '2px 8px', backgroundColor: colors.mintSoft, color: colors.mint, borderRadius: borderRadius.sm, fontSize: fontSize.xs }}>
                            Direct qualifier
                          </span>
                        ) : (
                        <span style={{ color: colors.textDim, fontSize: fontSize.xs, marginLeft: spacing.sm }}>
                          Best {tierConfigs[0]?.best_limit || 1} events
                        </span>
                        )}
                        {aq?.enabled && !direct && (
                          <span style={{
                            marginLeft: spacing.sm,
                            padding: '2px 8px',
                            backgroundColor: colors.azureSoft,
                            color: colors.azureText,
                            borderRadius: borderRadius.sm,
                            fontSize: fontSize.xs,
                          }}>
                            Auto-qualifier{aq.cascadeDepth ? `, cascades to ${aq.cascadeDepth}` : ''}
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: spacing.sm }}>
                        <button
                          style={{ padding: '4px 12px', backgroundColor: colors.surfaceLight, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, cursor: 'pointer', fontSize: fontSize.xs }}
                          onClick={() => (direct ? startEditQualifier(tierName) : startEditTier(tierName))}
                        >Edit</button>
                        <button
                          style={{ padding: '4px 12px', backgroundColor: 'transparent', color: colors.error, border: `1px solid ${colors.dangerLine}`, borderRadius: borderRadius.sm, cursor: 'pointer', fontSize: fontSize.xs, display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                          onClick={() => deleteWholeTier(tierName)}
                        >Delete</button>
                      </div>
                    </div>
                    {direct ? (
                      <div style={{ color: colors.textDim, fontSize: fontSize.sm }}>{qualifierSummary(tierName)}</div>
                    ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: spacing.sm }}>
                      <div style={{ color: colors.textDim, fontSize: fontSize.xs, fontWeight: '600' }}>Placement</div>
                      <div style={{ color: colors.textDim, fontSize: fontSize.xs, fontWeight: '600' }}>Points</div>
                      {tierConfigs.sort((a, b) => (a.placement_order || 0) - (b.placement_order || 0)).map((config) => (
                        <React.Fragment key={config.id}>
                          <div style={{ color: colors.text, fontSize: fontSize.sm }}>{config.placement}</div>
                          <div style={{ color: colors.text, fontSize: fontSize.sm, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{config.points}</div>
                        </React.Fragment>
                      ))}
                    </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Add New Tier */}
          {!editingTier && !showAddTier ? (
            qualForm ? null : (
            <div style={{ display: 'flex', gap: spacing.sm }}>
              <button
                style={{ flex: 1, padding: '10px 24px', backgroundColor: colors.primary, color: colors.textBright, border: 'none', borderRadius: borderRadius.md, cursor: 'pointer', fontSize: fontSize.sm, fontWeight: 600 }}
                onClick={() => setShowAddTier(true)}
              >Add points tier</button>
              <button
                title="For tours where events send players straight to the Finals (Pro-Bending Circuit, Arc World Tour Tokon)"
                style={{ flex: 1, padding: '10px 24px', backgroundColor: colors.surfaceLight, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.md, cursor: 'pointer', fontSize: fontSize.sm, fontWeight: 600 }}
                onClick={() => setQualForm({ oldName: null, name: Object.keys(groupedConfigs).length ? '' : 'Qualifier', slots: 1, limited: false, passTo: 3 })}
              >Add qualifier tier</button>
            </div>
            )
          ) : !editingTier && showAddTier ? (
            <div style={{
              backgroundColor: colors.background,
              borderRadius: borderRadius.md,
              padding: spacing.md,
              border: `1px solid ${colors.borderLight}`,
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md }}>
                <h4 style={{ color: colors.text, margin: 0 }}>New tier</h4>
                <button className="legacy-icon-btn" aria-label="Close"
                  style={{ background: 'none', border: 'none', color: colors.textDim, cursor: 'pointer', fontSize: fontSize.lg, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '4px', borderRadius: borderRadius.sm }}
                  onClick={() => {
                    setShowAddTier(false);
                    setNewTierName('');
                    setNewTierGroup('');
                    setNewBestLimit(1);
                    setNewPlacements([]);
                    setNewAutoQualifier(false);
                    setNewCascadeDepth('');
                  }}
                ><IconX size={18} stroke={1.8} /></button>
              </div>

              <div style={{ display: 'flex', gap: spacing.md, marginBottom: spacing.md }}>
                <div style={{ flex: 2 }}>
                  <label style={{ color: colors.textDim, fontSize: fontSize.xs, display: 'block', marginBottom: '4px' }}>
                    Tier name <span style={{ color: colors.error }}>*</span>
                  </label>
                  <input
                    style={{ width: '100%', padding: '8px 12px', backgroundColor: colors.surface, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: fontSize.sm, outline: 'none' }}
                    type="text"
                    placeholder="e.g. 'Premier', 'Major', 'Regional'"
                    value={newTierName}
                    onChange={(e) => setNewTierName(e.target.value)}
                  />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ color: colors.textDim, fontSize: fontSize.xs, display: 'block', marginBottom: '4px' }}>Events counted</label>
                  <input
                    style={{ width: '100%', padding: '8px 12px', backgroundColor: colors.surface, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: fontSize.sm, outline: 'none' }}
                    type="number" min="1" value={newBestLimit}
                    onChange={(e) => setNewBestLimit(parseInt(e.target.value) || 1)}
                  />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ color: colors.textDim, fontSize: fontSize.xs, display: 'block', marginBottom: '4px' }}>Tier group (optional)</label>
                  <input
                    style={{ width: '100%', padding: '8px 12px', backgroundColor: colors.surface, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: fontSize.sm, outline: 'none' }}
                    type="text"
                    placeholder="e.g. 'S-Tier'"
                    value={newTierGroup}
                    onChange={(e) => setNewTierGroup(e.target.value)}
                  />
                </div>
              </div>

              <div style={{ marginBottom: spacing.md }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm }}>
                  <label style={{ color: colors.textDim, fontSize: fontSize.xs }}>
                    Placements <span style={{ color: colors.error }}>*</span>
                  </label>
                  <button
                    style={{ padding: '4px 12px', backgroundColor: colors.surfaceLight, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, cursor: 'pointer', fontSize: fontSize.xs }}
                    onClick={addPlacementField}
                  >Add placement</button>
                </div>

                {newPlacements.length === 0 ? (
                  <div style={{ color: colors.textDim, fontSize: fontSize.sm, textAlign: 'center', padding: spacing.md }}>
                    No placements yet. Use Add placement to start.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: spacing.xs }}>
                    {newPlacements.map((p, index) => (
                      <div key={index} style={{ display: 'flex', gap: spacing.sm, alignItems: 'center', backgroundColor: colors.surface, padding: spacing.sm, borderRadius: borderRadius.sm, border: `1px solid ${colors.borderLight}` }}>
                        <input
                          style={{ flex: 1, padding: '6px 10px', backgroundColor: colors.background, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: fontSize.sm, outline: 'none' }}
                          type="text"
                          placeholder="e.g. '1st', '2nd', 'Top 8'"
                          value={p.placement}
                          onChange={(e) => updatePlacement(index, 'placement', e.target.value)}
                        />
                        <input
                          style={{ width: '80px', padding: '6px 10px', backgroundColor: colors.background, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: fontSize.sm, outline: 'none' }}
                          type="number" min="0" placeholder="Points"
                          value={p.points}
                          onChange={(e) => updatePlacement(index, 'points', parseInt(e.target.value) || 0)}
                        />
                        <button
                          style={{ padding: '4px 8px', backgroundColor: 'transparent', color: colors.error, border: `1px solid ${colors.dangerLine}`, borderRadius: borderRadius.sm, cursor: 'pointer', fontSize: fontSize.xs, display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                          onClick={() => removePlacement(index)}
                        ><IconX size={14} stroke={2} /></button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Auto-Qualifier Tier */}
              <div style={{
                marginBottom: spacing.md,
                padding: spacing.sm,
                backgroundColor: colors.azureSoft,
                borderRadius: borderRadius.sm,
                border: `1px solid ${colors.azureLine}`,
              }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', color: colors.azureText, fontSize: fontSize.sm, fontWeight: '600', cursor: 'pointer', marginBottom: newAutoQualifier ? spacing.sm : 0 }}>
                  <input
                    type="checkbox"
                    checked={newAutoQualifier}
                    onChange={(e) => setNewAutoQualifier(e.target.checked)}
                    style={{ accentColor: colors.primary, width: '16px', height: '16px' }}
                  />
                  This tier is an auto-qualifier
                </label>

                {newAutoQualifier && (
                  <>
                    <div style={{ color: colors.textDim, fontSize: fontSize.xs, lineHeight: 1.5, marginBottom: spacing.sm, paddingLeft: '24px' }}>
                      The 1st place finisher of each event in this tier earns an auto-qualification. If they're already qualified, the slot cascades down.
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, paddingLeft: '24px' }}>
                      <span style={{ color: colors.textDim, fontSize: fontSize.xs }}>
                        Cascade down to placement:
                      </span>
                      <input
                        style={{ width: '70px', padding: '6px 10px', backgroundColor: colors.surface, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: fontSize.sm, outline: 'none', textAlign: 'center' }}
                        type="number"
                        min="1"
                        placeholder="e.g. 8"
                        value={newCascadeDepth}
                        onChange={(e) => {
                          const v = e.target.value;
                          setNewCascadeDepth(v === '' ? '' : parseInt(v) || '');
                        }}
                      />
                      <span style={{ color: colors.textDim, fontSize: fontSize.xs }}>
                        (blank = only 1st place)
                      </span>
                    </div>
                  </>
                )}
              </div>

              <button
                style={{ padding: '10px 24px', backgroundColor: colors.primary, color: colors.textBright, border: 'none', borderRadius: borderRadius.md, cursor: loading ? 'default' : 'pointer', fontSize: fontSize.sm, fontWeight: 600, opacity: loading ? 0.6 : 1, width: '100%' }}
                onClick={saveTierConfig}
                disabled={loading}
              >
                {loading ? 'Saving…' : 'Save tier'}
              </button>
            </div>
          ) : null}
        </div>

        <div style={{
          padding: spacing.lg,
          borderTop: `1px solid ${colors.borderLight}`,
          display: 'flex',
          justifyContent: 'flex-end',
          gap: spacing.md,
        }}>
          <button
            style={{ padding: '10px 24px', backgroundColor: colors.surfaceLight, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.md, cursor: 'pointer', fontSize: fontSize.sm }}
            onClick={onClose}
          >Close</button>
        </div>
      </div>
    </div>
  );
}