// src/renderer/legacy/PhasePicker.tsx
//
// Two pickers for the Top 8 screens: the phase (Bracket, Top 48, Top 8…)
// and then the bracket inside it (B1, B2… or the single Top 8 bracket).
// Values use the "phase name|bracket" form the screens already work with.
import { colors, borderRadius, fontSize } from './styles';

export interface PhaseOption {
  phase_name: string;
  phase_group: string;
  label: string;
  phase_order?: number;
  live?: boolean;
}

const selectStyle = {
  width: '100%',
  padding: '10px 12px',
  backgroundColor: colors.background,
  color: colors.text,
  border: `1px solid ${colors.border}`,
  borderRadius: borderRadius.md,
  fontSize: fontSize.sm,
  outline: 'none',
};
const labelStyle = { color: colors.textDim, fontSize: fontSize.xs, display: 'block', marginBottom: '4px' } as const;

/** Phases in event order (start.gg's order when known). */
export function orderPhases(list: PhaseOption[]): PhaseOption[] {
  const score = (p: PhaseOption) => {
    if (p.phase_order != null && p.live) return p.phase_order;
    const t = `${p.phase_name} ${p.label}`.toLowerCase();
    if (t.includes('top 8')) return 1000;
    if (t.includes('top 12')) return 999;
    if (t.includes('top 16')) return 998;
    if (t.includes('final')) return 997;
    return 0;
  };
  return [...list].sort((a, b) => score(a) - score(b) || a.phase_group.localeCompare(b.phase_group, undefined, { numeric: true }));
}

/** The last phase (usually Top 8) and its first bracket. */
export function defaultPhase(list: PhaseOption[]): string | null {
  const ordered = orderPhases(list);
  const last = ordered[ordered.length - 1];
  if (!last) return null;
  const first = ordered.find((p) => p.phase_name === last.phase_name)!;
  return `${first.phase_name}|${first.phase_group}`;
}

export function PhasePicker({ phases, value, onChange }: { phases: PhaseOption[]; value: string | null; onChange: (v: string) => void }) {
  const ordered = orderPhases(phases);
  const names = [...new Set(ordered.map((p) => p.phase_name))];
  const [name, group] = (value || '|').split('|');
  const groups = ordered.filter((p) => p.phase_name === name);
  return (
    <>
      <div style={{ flex: 1, minWidth: '150px' }}>
        <label style={labelStyle}>Phase</label>
        <select
          style={selectStyle}
          value={name || ''}
          onChange={(e) => {
            const first = ordered.find((p) => p.phase_name === e.target.value);
            if (first) onChange(`${first.phase_name}|${first.phase_group}`);
          }}
        >
          <option value="">Select a phase</option>
          {names.map((n) => {
            const count = ordered.filter((p) => p.phase_name === n).length;
            return (
              <option key={n} value={n}>
                {n}
                {count > 1 ? ` (${count} brackets)` : ''}
              </option>
            );
          })}
        </select>
      </div>
      <div style={{ flex: 1, minWidth: '120px' }}>
        <label style={labelStyle}>Bracket</label>
        <select style={selectStyle} value={group || ''} disabled={groups.length < 2} onChange={(e) => onChange(`${name}|${e.target.value}`)}>
          {groups.length === 0 && <option value="">Pick a phase first</option>}
          {groups.map((p) => (
            <option key={p.phase_group} value={p.phase_group}>
              {groups.length > 1 ? `Pool ${p.phase_group}` : p.phase_group === '1' ? 'Only bracket' : `Pool ${p.phase_group}`}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}
