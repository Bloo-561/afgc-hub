// src/main/preload.ts
//
// The only bridge between the UI and the main process. Kept tiny on purpose:
// the typed API is built in the renderer on top of `invoke` and `on`.
import { contextBridge, ipcRenderer } from 'electron';

const CHANNEL = /^[a-z0-9]+:[A-Za-z0-9]+$/;
const EVENTS = ['jobs:update', 'data:changed', 'progress'] as const;

// One IPC listener per event channel, fanned out to every subscriber here,
// so screens can subscribe as often as they like without piling listeners
// onto ipcRenderer (which warns past 10).
const subscribers = new Map<string, Set<(payload: unknown) => void>>();
for (const channel of EVENTS) {
  const set = new Set<(payload: unknown) => void>();
  subscribers.set(channel, set);
  ipcRenderer.on(channel, (_e, payload: unknown) => {
    for (const fn of [...set]) {
      try {
        fn(payload);
      } catch (err) {
        console.error(err);
      }
    }
  });
}

contextBridge.exposeInMainWorld('afgc', {
  invoke(channel: string, ...args: unknown[]) {
    if (!CHANNEL.test(channel)) return Promise.reject(new Error(`Blocked channel: ${channel}`));
    return ipcRenderer.invoke(channel, ...args);
  },
  on(channel: string, listener: (payload: unknown) => void) {
    const set = subscribers.get(channel);
    if (!set) return () => undefined;
    set.add(listener);
    // Remove only this listener (the old version removed everyone's).
    return () => {
      set.delete(listener);
    };
  },
});
