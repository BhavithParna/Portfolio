/**
 * Pure state machine for the reaction timer. No three.js, no DOM, no clock of
 * its own: every call carries a timestamp in milliseconds (performance.now()
 * basis), so it can be driven deterministically from a test.
 */

export type Phase = 'idle' | 'waiting' | 'go' | 'result' | 'toosoon' | 'summary';

export interface ReactionTimerOptions {
  trials?: number;
  /** Random wait before the LED lights, seconds. */
  minDelay?: number;
  maxDelay?: number;
  /** How long a result / "Too soon!" stays up before moving on, ms. */
  hold?: number;
  /** A press during the first part of a result does not skip it (stops a double tap), ms. */
  skipAfter?: number;
  rand?: () => number;
}

export type LcdLines = readonly [string, string];

export class ReactionTimer {
  readonly trials: number;
  private readonly minDelay: number;
  private readonly maxDelay: number;
  private readonly hold: number;
  private readonly skipAfter: number;
  private readonly rand: () => number;

  phase: Phase = 'idle';
  /** 1-based trial in progress (or just finished). */
  trial = 0;
  results: number[] = [];
  lastMs = 0;
  /** Bumped on every visible change, so a renderer can redraw only when needed. */
  version = 0;

  private goAt = 0;
  private litAt = 0;
  private phaseAt = 0;

  constructor(opts: ReactionTimerOptions = {}) {
    this.trials = opts.trials ?? 5;
    this.minDelay = opts.minDelay ?? 1.5;
    this.maxDelay = opts.maxDelay ?? 4;
    this.hold = opts.hold ?? 1400;
    this.skipAfter = opts.skipAfter ?? 500;
    this.rand = opts.rand ?? Math.random;
  }

  get ledOn(): boolean {
    return this.phase === 'go';
  }

  get lines(): LcdLines {
    switch (this.phase) {
      case 'idle':
        return ['Reaction timer', 'Press to start'];
      case 'waiting':
        return [`Trial ${this.trial} of ${this.trials}`, 'Wait...'];
      case 'go':
        return ['NOW!', ''];
      case 'result':
        return [`Trial ${this.trial} of ${this.trials}`, `${this.lastMs} ms`];
      case 'toosoon':
        return ['Too soon!', 'Try again'];
      case 'summary': {
        const avg = Math.round(this.results.reduce((a, b) => a + b, 0) / Math.max(1, this.results.length));
        return [`Avg ${avg} ms`, `Best ${Math.min(...this.results)} ms`];
      }
    }
  }

  /** The user pressed the button (click, Space or Enter) at time `now`. */
  press(now: number): void {
    switch (this.phase) {
      case 'idle':
        this.results = [];
        this.trial = 1;
        this.beginWait(now);
        break;
      case 'waiting':
        this.set('toosoon', now);
        break;
      case 'go':
        this.lastMs = Math.max(0, Math.round(now - this.litAt));
        this.results.push(this.lastMs);
        this.set('result', now);
        break;
      case 'result':
        if (now - this.phaseAt >= this.skipAfter) this.advance(now);
        break;
      case 'toosoon':
        break;
      case 'summary':
        this.set('idle', now);
        break;
    }
  }

  /** Advance timers. Call once per rendered frame; `now` is that frame's time, which is when the LED lights. */
  tick(now: number): void {
    if (this.phase === 'waiting' && now >= this.goAt) {
      this.litAt = now;
      this.set('go', now);
    } else if ((this.phase === 'result' || this.phase === 'toosoon') && now - this.phaseAt >= this.hold) {
      this.advance(now);
    }
  }

  /** Focus left the prop: drop everything. */
  blur(): void {
    if (this.phase === 'idle' && this.results.length === 0 && this.trial === 0) return;
    this.results = [];
    this.trial = 0;
    this.set('idle', 0);
  }

  private advance(now: number): void {
    if (this.phase === 'toosoon') {
      this.beginWait(now); // same trial number
    } else if (this.results.length >= this.trials) {
      this.set('summary', now);
    } else {
      this.trial = this.results.length + 1;
      this.beginWait(now);
    }
  }

  private beginWait(now: number): void {
    this.goAt = now + (this.minDelay + this.rand() * (this.maxDelay - this.minDelay)) * 1000;
    this.set('waiting', now);
  }

  private set(phase: Phase, now: number): void {
    this.phase = phase;
    this.phaseAt = now;
    this.version += 1;
  }
}
