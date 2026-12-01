// src/renderer/pages/settings/parts.tsx
//
// Layout pieces shared by the settings sections.
import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Group, NumberInput, Text } from '@mantine/core';
import { IconCheck } from '@tabler/icons-react';

/** One setting: what it is on the left, the control on the right. */
export function SettingRow({ label, description, children, first }: { label: ReactNode; description?: ReactNode; children?: ReactNode; first?: boolean }) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) auto',
        alignItems: 'center',
        gap: 24,
        padding: '12px 0',
        borderTop: first ? undefined : '1px solid var(--afgc-line-soft)',
      }}
    >
      <div style={{ minWidth: 0 }}>
        <Text fw={600} size="sm">
          {label}
        </Text>
        {description && (
          <Text size="xs" c="dimmed" mt={2} maw={560} style={{ lineHeight: 1.5 }}>
            {description}
          </Text>
        )}
      </div>
      {children !== undefined && <div style={{ justifySelf: 'end' }}>{children}</div>}
    </div>
  );
}

/** A small "Saved" note that shows for a moment after a change is stored. */
export function useSavedFlash(): [boolean, () => void] {
  const [shown, setShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const flash = useCallback(() => {
    setShown(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setShown(false), 1800);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [shown, flash];
}

export function SavedNote({ shown }: { shown: boolean }) {
  return (
    <Group gap={4} style={{ opacity: shown ? 1 : 0, transition: 'opacity 200ms ease', color: 'var(--afgc-mint)' }} aria-live="polite">
      <IconCheck size={14} />
      <Text size="xs" c="mint.4" fw={600}>
        {shown ? 'Saved' : ''}
      </Text>
    </Group>
  );
}

/** Number field that saves when you leave it or press Enter, not on every keystroke. */
export function CommitNumberInput({
  value,
  onCommit,
  min,
  max,
  suffix,
  width = 120,
}: {
  value: number;
  onCommit: (v: number) => void;
  min: number;
  max: number;
  suffix?: string;
  width?: number;
}) {
  const [draft, setDraft] = useState<string | number>(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const n = Math.round(Number(draft));
    if (!Number.isFinite(n)) return setDraft(value);
    const clamped = Math.max(min, Math.min(max, n));
    setDraft(clamped);
    if (clamped !== value) onCommit(clamped);
  };
  return (
    <NumberInput
      value={draft}
      onChange={setDraft}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
      }}
      min={min}
      max={max}
      allowDecimal={false}
      clampBehavior="none"
      w={width}
      rightSection={suffix ? <Text size="xs" c="dimmed" pr={8}>{suffix}</Text> : undefined}
      rightSectionWidth={suffix ? 64 : undefined}
      hideControls={!!suffix}
    />
  );
}
