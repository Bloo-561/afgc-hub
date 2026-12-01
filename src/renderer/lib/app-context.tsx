// src/renderer/lib/app-context.tsx
import { createContext, ReactNode, useCallback, useContext, useRef, useState } from 'react';
import { Button, Checkbox, Group, Modal, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconAlertTriangle, IconCheck, IconX } from '@tabler/icons-react';

export type Page = 'dashboard' | 'tournaments' | 'players' | 'games' | 'rankings' | 'circuits' | 'graphics' | 'top8' | 'upcoming' | 'leaderboards' | 'settings' | 'health';

export interface ImportIntent {
  tab?: 'link' | 'discover' | 'seed' | 'follow';
  url?: string;
}

export interface ConfirmOptions {
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  checkbox?: { label: string; defaultChecked?: boolean };
}

interface AppContextValue {
  page: Page;
  params: Record<string, any>;
  go(page: Page, params?: Record<string, any>): void;
  openPlayer(discriminator: string, gameId?: number): void;
  openTournament(id: number): void;
  openImport(intent?: ImportIntent): void;
  confirm(opts: ConfirmOptions): Promise<{ confirmed: boolean; checked: boolean }>;
}

const Ctx = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
}

export interface Overlays {
  player: { discriminator: string; gameId?: number } | null;
  tournament: number | null;
  importIntent: ImportIntent | null;
}

export function AppProvider({ children, render }: { children?: ReactNode; render: (ctx: AppContextValue, overlays: Overlays, close: (k: keyof Overlays) => void) => ReactNode }) {
  const [page, setPage] = useState<Page>('dashboard');
  const [params, setParams] = useState<Record<string, any>>({});
  const [overlays, setOverlays] = useState<Overlays>({ player: null, tournament: null, importIntent: null });
  const [confirmState, setConfirmState] = useState<(ConfirmOptions & { checked: boolean }) | null>(null);
  const resolver = useRef<((v: { confirmed: boolean; checked: boolean }) => void) | null>(null);

  const go = useCallback((p: Page, prm: Record<string, any> = {}) => {
    setPage(p);
    setParams(prm);
    setOverlays((o) => ({ ...o, player: null, tournament: null }));
  }, []);
  const openPlayer = useCallback((discriminator: string, gameId?: number) => setOverlays((o) => ({ ...o, player: { discriminator, gameId } })), []);
  const openTournament = useCallback((id: number) => setOverlays((o) => ({ ...o, tournament: id })), []);
  const openImport = useCallback((intent: ImportIntent = {}) => setOverlays((o) => ({ ...o, importIntent: intent })), []);
  const close = useCallback((k: keyof Overlays) => setOverlays((o) => ({ ...o, [k]: null })), []);
  const confirm = useCallback((opts: ConfirmOptions) => {
    setConfirmState({ ...opts, checked: !!opts.checkbox?.defaultChecked });
    return new Promise<{ confirmed: boolean; checked: boolean }>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const finish = (confirmed: boolean) => {
    resolver.current?.({ confirmed, checked: !!confirmState?.checked });
    resolver.current = null;
    setConfirmState(null);
  };

  const value: AppContextValue = { page, params, go, openPlayer, openTournament, openImport, confirm };
  return (
    <Ctx.Provider value={value}>
      {render(value, overlays, close)}
      {children}
      <Modal
        opened={!!confirmState}
        onClose={() => finish(false)}
        title={
          <Group gap={8}>
            {confirmState?.danger && <IconAlertTriangle size={18} color="var(--afgc-burst)" />}
            <Text fw={650} className="display" size="lg">
              {confirmState?.title}
            </Text>
          </Group>
        }
        size="md"
      >
        <Stack gap="md">
          <div style={{ fontSize: 14, lineHeight: 1.55, color: 'var(--afgc-text)' }}>{confirmState?.message}</div>
          {confirmState?.checkbox && (
            <Checkbox
              label={confirmState.checkbox.label}
              checked={confirmState.checked}
              onChange={(e) => {
                const checked = e.currentTarget.checked;
                setConfirmState((s) => (s ? { ...s, checked } : s));
              }}
            />
          )}
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={() => finish(false)}>
              Cancel
            </Button>
            <Button color={confirmState?.danger ? 'red' : 'burst'} onClick={() => finish(true)} data-autofocus>
              {confirmState?.confirmLabel || 'Confirm'}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Ctx.Provider>
  );
}

export function notifyOk(message: string, title?: string) {
  notifications.show({ message, title, color: 'mint', icon: <IconCheck size={16} />, autoClose: 3500 });
}

export function notifyError(error: unknown, title = 'That didn’t work') {
  const message = error instanceof Error ? error.message : String(error);
  notifications.show({ message, title, color: 'red', icon: <IconX size={16} />, autoClose: 7000 });
}

export function notifyInfo(message: string, title?: string) {
  notifications.show({ message, title, color: 'azure', autoClose: 3500 });
}
