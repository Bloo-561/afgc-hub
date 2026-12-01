// src/renderer/studio/SaveButton.tsx
//
// "Save image" saves the PNG only. The small arrow beside it saves an SVG too, for the times
// a graphic has to be opened in Affinity.
import { ActionIcon, Button, Group, Menu } from '@mantine/core';
import { IconChevronDown, IconDownload, IconVectorBezier2 } from '@tabler/icons-react';

export default function SaveButton({ label, loading, disabled, onSave }: { label: string; loading?: boolean; disabled?: boolean; onSave: (withSvg: boolean) => void }) {
  return (
    <Group gap={0} wrap="nowrap">
      <Button size="xs" leftSection={<IconDownload size={15} />} onClick={() => onSave(false)} loading={loading} disabled={disabled} style={{ borderTopRightRadius: 0, borderBottomRightRadius: 0 }}>
        {label}
      </Button>
      <Menu position="bottom-end" withinPortal shadow="md">
        <Menu.Target>
          <ActionIcon variant="filled" size={30} disabled={disabled || loading} aria-label="More ways to save" style={{ borderTopLeftRadius: 0, borderBottomLeftRadius: 0, borderLeft: '1px solid rgba(255,255,255,0.25)' }}>
            <IconChevronDown size={14} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item leftSection={<IconVectorBezier2 size={14} />} onClick={() => onSave(true)}>
            Save with an SVG too (for Affinity)
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </Group>
  );
}
