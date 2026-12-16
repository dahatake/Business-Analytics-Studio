export interface ModelRate {
  concurrent: number;
  tpm?: number;
  rpm?: number;
}

export const DEFAULT_MODEL_RATE: ModelRate = { concurrent: 2 };
const WINDOW_MS = 60_000;
const MAX_RETRY_WAIT_MS = 60_000;
const DEFAULT_RETRY_WAIT_MS = 5_000;

export class ModelRateError extends Error {
  constructor(readonly code: 'rateBudgetTooSmall') { super(code); }
}

interface Waiting {
  tokens: number;
  signal: AbortSignal;
  start: () => void;
}

/** Per provider quota scope. Reservations are charged at dispatch, not at completion or by billed usage. */
export class ModelRateGate {
  private readonly queue: Waiting[] = [];
  private readonly starts: { at: number; tokens: number }[] = [];
  private active = 0;
  private blockedUntil = 0;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly rate: ModelRate) {}

  private pump() {
    clearTimeout(this.timer);
    this.timer = undefined;
    while (this.queue.length && this.active < this.rate.concurrent) {
      const now = Date.now();
      while (this.starts.length && this.starts[0]!.at <= now - WINDOW_MS) this.starts.shift();
      const next = this.queue[0]!;
      const total = this.starts.reduce((n, start) => n + start.tokens, 0);
      const atLimit = (this.rate.rpm !== undefined && this.starts.length >= this.rate.rpm)
        || (this.rate.tpm !== undefined && total + next.tokens > this.rate.tpm);
      const until = this.blockedUntil > now ? this.blockedUntil : atLimit ? this.starts[0]!.at + WINDOW_MS : now;
      if (until > now) {
        this.timer = setTimeout(() => this.pump(), until - now);
        return;
      }
      this.queue.shift();
      if (next.signal.aborted) continue;
      if (this.rate.tpm !== undefined || this.rate.rpm !== undefined) this.starts.push({ at: now, tokens: next.tokens });
      this.active++;
      next.start();
    }
  }

  private acquire(tokens: number, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    if (this.rate.tpm !== undefined && tokens > this.rate.tpm) throw new ModelRateError('rateBudgetTooSmall');
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        const i = this.queue.indexOf(entry);
        if (i !== -1) this.queue.splice(i, 1);
        reject(signal.reason);
        this.pump();
      };
      const entry: Waiting = { tokens, signal, start: () => { signal.removeEventListener('abort', onAbort); resolve(); } };
      signal.addEventListener('abort', onAbort, { once: true });
      this.queue.push(entry);
      this.pump();
    });
  }

  async run<T>(tokens: number, signal: AbortSignal, send: () => Promise<T>, throttled: (result: T) => { waitMs?: number } | null, discard?: (result: T) => Promise<void>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      await this.acquire(tokens, signal);
      let delay: number | null;
      let result: T;
      try {
        signal.throwIfAborted();
        result = await send();
        const busy = throttled(result);
        delay = busy ? Math.max(1000, busy.waitMs ?? DEFAULT_RETRY_WAIT_MS) : null;
        if (delay !== null) this.blockedUntil = Math.max(this.blockedUntil, Date.now() + delay);
      } finally {
        this.active--;
        this.pump();
      }
      if (delay === null || attempt >= 1 || delay > MAX_RETRY_WAIT_MS) return result;
      await discard?.(result);
    }
  }
}
