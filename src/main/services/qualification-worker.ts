// src/main/services/qualification-worker.ts
//
// Runs the qualification simulation on its own thread, so the app stays responsive
// while thousands of seasons are played out.
import { parentPort } from 'worker_threads';
import { simulate } from './qualification-sim';

parentPort?.on('message', (msg: { id: number; args: Parameters<typeof simulate> }) => {
  try {
    const result = simulate(...msg.args);
    // The points lines ride alongside (an array's extra fields don't survive the message).
    parentPort!.postMessage({ id: msg.id, result: [...result], lines: result.lines });
  } catch (err: any) {
    parentPort!.postMessage({ id: msg.id, error: err?.message || String(err) });
  }
});
