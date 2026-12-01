// src/renderer/lib/hooks.ts
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AfgcEvents, Job } from '../../shared/api';
import { api, onEvent } from './api';

type Scope = AfgcEvents['data:changed']['scope'][number];

export interface Query<T> {
  data: T | undefined;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

/**
 * Loads data and keeps it fresh: re-runs when deps change and whenever the
 * main process reports a change in one of the given scopes.
 */
export function useQuery<T>(fn: () => Promise<T>, deps: unknown[], scopes: Scope[] = []): Query<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const run = useCallback(() => {
    const id = ++seq.current;
    setLoading(true);
    fnRef
      .current()
      .then((d) => {
        if (id === seq.current) {
          setData(d);
          setError(null);
        }
      })
      .catch((e) => {
        if (id === seq.current) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (id === seq.current) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    run();
  }, [run]);

  const scopeKey = scopes.join(',');
  useEffect(() => {
    if (!scopeKey) return;
    const wanted = scopeKey.split(',');
    return onEvent('data:changed', ({ scope }) => {
      if (scope.includes('all') || scope.some((s) => wanted.includes(s))) run();
    });
  }, [scopeKey, run]);

  return { data, error, loading, reload: run };
}

/** Live list of background jobs. */
export function useJobs(): Job[] {
  const [jobs, setJobs] = useState<Job[]>([]);
  useEffect(() => {
    let alive = true;
    api.jobs.list().then((j) => alive && setJobs(j));
    const off = onEvent('jobs:update', (j) => setJobs(j));
    return () => {
      alive = false;
      off();
    };
  }, []);
  return jobs;
}

/** Debounced copy of a value. */
export function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
