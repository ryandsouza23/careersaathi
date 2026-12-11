/**
 * Background jobs (imports, syncs, report-card reading). An in-process queue for now: jobs with the
 * same key (e.g. one school's sync) never overlap. The JobRunner interface is the seam for BullMQ
 * (or any Redis-backed queue) later: implement enqueue/runNow and swap it in with setJobRunner.
 */
import { logger } from '../utils/logger';

export type JobHandler<P = any, R = unknown> = (payload: P) => Promise<R>;

export interface JobRunner {
  register<P, R>(name: string, handler: JobHandler<P, R>): void;
  /** Fire and forget. */
  enqueue<P>(name: string, payload: P, key?: string): void;
  /** Runs now (queued behind any job with the same key) and returns the result. */
  runNow<P, R>(name: string, payload: P, key?: string): Promise<R>;
  idle(): Promise<void>;
}

class InProcessRunner implements JobRunner {
  private handlers = new Map<string, JobHandler>();
  private chains = new Map<string, Promise<unknown>>();
  private pending = new Set<Promise<unknown>>();

  register<P, R>(name: string, handler: JobHandler<P, R>) {
    this.handlers.set(name, handler as JobHandler);
  }

  runNow<P, R>(name: string, payload: P, key = name): Promise<R> {
    const handler = this.handlers.get(name);
    if (!handler) return Promise.reject(new Error(`No job handler for ${name}`));
    const prev = this.chains.get(key) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(() => handler(payload));
    this.chains.set(key, next);
    this.pending.add(next);
    void next.finally(() => {
      this.pending.delete(next);
      if (this.chains.get(key) === next) this.chains.delete(key);
    }).catch(() => undefined);
    return next as Promise<R>;
  }

  enqueue<P>(name: string, payload: P, key?: string) {
    this.runNow(name, payload, key).catch((err) => logger.error({ job: name, err: (err as Error).message }, 'Background job failed'));
  }

  async idle() {
    while (this.pending.size) await Promise.allSettled([...this.pending]);
  }
}

let runner: JobRunner = new InProcessRunner();
export const jobs = {
  register: <P, R>(name: string, h: JobHandler<P, R>) => runner.register(name, h),
  enqueue: <P>(name: string, p: P, key?: string) => runner.enqueue(name, p, key),
  runNow: <P, R>(name: string, p: P, key?: string) => runner.runNow<P, R>(name, p, key),
  idle: () => runner.idle(),
};

export function setJobRunner(r: JobRunner) {
  runner = r;
}
