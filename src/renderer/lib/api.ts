// src/renderer/lib/api.ts
//
// Typed access to the main process. `api.rankings.list(q)` → IPC "rankings:list".
import type { AfgcApi, AfgcBridge, AfgcEvents } from '../../shared/api';

declare global {
  interface Window {
    afgc: AfgcBridge;
    /** Old-style API object used by the Circuits and Top 8 screens. */
    electronAPI: any;
  }
}

/** Electron wraps errors as "Error invoking remote method 'x': Error: msg". */
export function cleanError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Something went wrong');
  return raw.replace(/^Error invoking remote method '[^']+': /, '').replace(/^Error: /, '');
}

function namespace(ns: string) {
  return new Proxy(
    {},
    {
      get: (_t, method: string) =>
        async (...args: unknown[]) => {
          try {
            return await window.afgc.invoke(`${ns}:${method}`, ...args);
          } catch (err) {
            throw new Error(cleanError(err));
          }
        },
    }
  );
}

export const api: AfgcApi = new Proxy({} as AfgcApi, {
  get: (_t, ns: string) => namespace(ns),
});

export function onEvent<K extends keyof AfgcEvents>(channel: K, listener: (payload: AfgcEvents[K]) => void): () => void {
  return window.afgc.on(channel, listener);
}
