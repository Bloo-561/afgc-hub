// src/main/jobs.ts
//
// Background jobs (imports, rating rebuilds, profile refreshes). The UI shows
// them in the task tray; they keep running while you use other screens.
// Jobs in the "startgg" lane run one at a time so they share the API budget.
import { randomUUID } from 'crypto';
import type { Job } from '../shared/api';

export interface JobContext {
  signal: AbortSignal;
  progress(current: number, total: number, message?: string): void;
  log(line: string): void;
  isCancelled(): boolean;
}

type Lane = 'startgg' | 'local';
type Scope = 'tournaments' | 'players' | 'games' | 'rankings' | 'circuits' | 'settings' | 'all';

interface InternalJob extends Job {
  lane: Lane;
  controller: AbortController;
  run: (ctx: JobContext) => Promise<unknown>;
  changes: Scope[];
}

type Broadcast = (channel: string, payload: unknown) => void;

class JobManager {
  private jobs = new Map<string, InternalJob>();
  private lanes: Record<Lane, InternalJob[]> = { startgg: [], local: [] };
  private busy: Record<Lane, boolean> = { startgg: false, local: false };
  private broadcast: Broadcast = () => undefined;
  private pending: NodeJS.Timeout | null = null;
  private afterHooks: Array<(job: Job) => void | Promise<void>> = [];
  private closed = false;

  setBroadcaster(fn: Broadcast) {
    this.broadcast = fn;
  }

  /** Called after every job finishes (used e.g. to auto-rebuild ratings). */
  onFinished(fn: (job: Job) => void | Promise<void>) {
    this.afterHooks.push(fn);
  }

  list(): Job[] {
    return [...this.jobs.values()]
      .map(({ controller, run, lane, changes, ...pub }) => pub)
      .sort((a, b) => (b.startedAt || Number.MAX_SAFE_INTEGER) - (a.startedAt || Number.MAX_SAFE_INTEGER));
  }

  get(id: string) {
    return this.jobs.get(id);
  }

  private emit() {
    if (this.pending) return;
    this.pending = setTimeout(() => {
      this.pending = null;
      this.broadcast('jobs:update', this.list());
    }, 150);
  }

  start(opts: { kind: string; title: string; lane?: Lane; changes?: Scope[] }, run: (ctx: JobContext) => Promise<unknown>): Job {
    const job: InternalJob = {
      id: randomUUID(),
      kind: opts.kind,
      title: opts.title,
      status: 'queued',
      current: 0,
      total: 0,
      message: 'Waiting…',
      log: [],
      startedAt: null,
      finishedAt: null,
      lane: opts.lane || 'local',
      controller: new AbortController(),
      run,
      changes: opts.changes || [],
    };
    this.jobs.set(job.id, job);
    if (this.closed) {
      // Shutting down: never start new work.
      job.status = 'cancelled';
      job.message = 'Cancelled';
      const { controller: _c, run: _run, lane: _l, changes: _ch, ...closedPub } = job;
      return closedPub;
    }
    this.lanes[job.lane].push(job);
    this.emit();
    void this.pump(job.lane);
    const { controller, run: _r, lane, changes, ...pub } = job;
    return pub;
  }

  /** Same as start() but resolves when the job is done. */
  async runAndWait(opts: { kind: string; title: string; lane?: Lane; changes?: Scope[] }, run: (ctx: JobContext) => Promise<unknown>) {
    const job = this.start(opts, run);
    return new Promise<Job>((resolve) => {
      const check = () => {
        const j = this.jobs.get(job.id);
        if (!j || ['done', 'failed', 'cancelled'].includes(j.status)) resolve(j ? this.list().find((x) => x.id === j.id)! : job);
        else setTimeout(check, 200);
      };
      check();
    });
  }

  private async pump(lane: Lane) {
    if (this.busy[lane]) return;
    const job = this.lanes[lane].shift();
    if (!job) return;
    this.busy[lane] = true;
    if (job.status === 'cancelled') {
      this.busy[lane] = false;
      void this.pump(lane);
      return;
    }
    job.status = 'running';
    job.startedAt = Math.floor(Date.now() / 1000);
    job.message = 'Starting…';
    this.emit();
    const ctx: JobContext = {
      signal: job.controller.signal,
      progress: (current, total, message) => {
        job.current = current;
        job.total = total;
        if (message) job.message = message;
        this.emit();
      },
      log: (line) => {
        job.log.push(line);
        if (job.log.length > 400) job.log.splice(0, job.log.length - 400);
        job.message = line;
        this.emit();
      },
      isCancelled: () => job.controller.signal.aborted,
    };
    try {
      job.result = await job.run(ctx);
      job.status = job.controller.signal.aborted ? 'cancelled' : 'done';
      if (job.status === 'done' && job.total && job.current < job.total) job.current = job.total;
      if (job.status === 'done' && (!job.message || job.message === 'Starting…')) job.message = 'Done';
    } catch (err: any) {
      if (job.controller.signal.aborted || err?.kind === 'cancelled') {
        job.status = 'cancelled';
        job.message = 'Cancelled';
      } else {
        job.status = 'failed';
        job.error = err?.message || String(err);
        job.message = job.error!;
        job.log.push(`✖ ${job.error}`);
      }
    } finally {
      job.finishedAt = Math.floor(Date.now() / 1000);
      this.busy[lane] = false;
      this.emit();
      if (job.changes.length && !this.closed) this.broadcast('data:changed', { scope: job.changes });
      const pub = this.list().find((x) => x.id === job.id);
      for (const hook of this.afterHooks) {
        try {
          if (pub) await hook(pub);
        } catch {
          /* hooks must not break the queue */
        }
      }
      void this.pump(lane);
    }
  }

  cancel(id: string) {
    const job = this.jobs.get(id);
    if (!job) return;
    if (job.status === 'queued') {
      job.status = 'cancelled';
      job.message = 'Cancelled';
      job.finishedAt = Math.floor(Date.now() / 1000);
    }
    job.controller.abort();
    this.emit();
  }

  clearFinished() {
    for (const [id, job] of this.jobs) {
      if (['done', 'failed', 'cancelled'].includes(job.status)) this.jobs.delete(id);
    }
    this.emit();
  }

  /**
   * Stops everything before the app quits: queued jobs are dropped, running
   * ones are cancelled, and this waits (up to timeoutMs) for them to stop so
   * the database can close cleanly.
   */
  async shutdown(timeoutMs = 5000) {
    this.closed = true;
    for (const lane of Object.keys(this.lanes) as Lane[]) {
      for (const j of this.lanes[lane]) {
        j.status = 'cancelled';
        j.message = 'Cancelled';
      }
      this.lanes[lane] = [];
    }
    for (const j of this.jobs.values()) if (j.status === 'running') j.controller.abort();
    const until = Date.now() + timeoutMs;
    while ((this.busy.startgg || this.busy.local) && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  hasActive(kind?: string) {
    return [...this.jobs.values()].some((j) => (j.status === 'running' || j.status === 'queued') && (!kind || j.kind === kind));
  }
}

export const jobs = new JobManager();
