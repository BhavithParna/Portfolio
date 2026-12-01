/**
 * Quality tiers: Full, Auto, Smooth (plan 4.4).
 *
 * Auto walks a ladder of pixel-ratio caps (AUTO_STEPS). A step is only taken when it changes what is
 * rendered (pixel ratio or MSAA samples): on a DPR-1 screen the caps 1.5, 1.25 and 1 all give pixel
 * ratio 1, and only the MSAA change between 1.25 and 1 is a real step.
 *
 * Down: STEP_WINDOWS slow windows in a row for a step that keeps the pixel ratio at 1 or above, and
 * SUSTAIN_WINDOWS for a step BELOW 1 (look pass 3, review defect 11). Below 1 the engine adds SMAA.
 *
 * Up (engine pass 5, look-4 review defect 7): after CLIMB_WINDOWS good windows in a row (about 2 s
 * at vsync with no dropped frames) Auto climbs one step. Hysteresis against oscillation:
 *   - "good" is stricter than "not slow" (median at vsync AND the 90th percentile under the slow
 *     line), and a climb needs more windows than a step down;
 *   - a climb that is followed by a step down within PROBATION_SECONDS failed: the level it left
 *     becomes the session ceiling and Auto never climbs past it again.
 *
 * Frozen (setFrozen): while the engine runs a transition whose frames are not representative (the
 * lamp's light-map cross-fade, which also decodes, uploads and PMREM-filters the other state), no
 * samples are taken and no step happens; sampling resumes after a short hold.
 *
 * The ladder position and the ceiling are module state: they survive tier switches and remounts.
 */

export type QualityTier = 'full' | 'auto' | 'smooth';

export const QUALITY_KEY = 'bp.quality';
export const QUALITY_TIERS: readonly QualityTier[] = ['full', 'auto', 'smooth'];

const MAX_PIXELS = 4.2e6;
export const AUTO_STEPS = [1.5, 1.25, 1, 0.85, 0.75] as const;
/** Slow windows in a row before a step that keeps the pixel ratio at 1 or above. */
export const STEP_WINDOWS = 2;
/** Slow windows in a row before Auto drops below pixel ratio 1. */
export const SUSTAIN_WINDOWS = 4;
/** Good windows in a row before Auto climbs one step. */
export const CLIMB_WINDOWS = 2;
/** A step down this soon after a climb marks the climb as failed. */
export const PROBATION_SECONDS = 10;
/** Samples ignored after a step (render targets reallocate) and after a freeze ends. */
const STEP_HOLD_SECONDS = 1;
const THAW_HOLD_SECONDS = 0.5;
/** A window needs this many frames to count as good (a few fast frames prove nothing). */
const MIN_GOOD_FRAMES = 20;

/** Ladder position reached in this page session. Module scope on purpose. */
let sessionAutoStep = 0;
/** Auto never climbs to a step index below this (a climb from it failed). */
let sessionCeiling = 0;

/** Tests only: forget the session's ladder position and ceiling. */
export function resetQualitySession(): void {
  sessionAutoStep = 0;
  sessionCeiling = 0;
}

export interface QualitySettings {
  tier: QualityTier;
  cap: number;
  /** MSAA samples on the composer's scene target. */
  samples: number;
}

export function readStoredTier(): QualityTier {
  try {
    const v = window.localStorage.getItem(QUALITY_KEY);
    if (v === 'full' || v === 'auto' || v === 'smooth') return v;
  } catch {
    /* storage blocked */
  }
  return 'auto';
}

export function storeTier(tier: QualityTier): void {
  try {
    window.localStorage.setItem(QUALITY_KEY, tier);
  } catch {
    /* storage blocked */
  }
}

/** min(devicePixelRatio, cap, sqrt(4.2e6 / (w*h))) */
export function cappedPixelRatio(width: number, height: number, cap: number): number {
  const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  const area = Math.max(1, width * height);
  return Math.min(dpr, cap, Math.sqrt(MAX_PIXELS / area));
}

const autoSamples = (cap: number): number => (cap >= 1.25 ? 4 : 0);

export class QualityGovernor {
  private tierValue: QualityTier;
  private windowStart = -1;
  private samplesMs: number[] = [];
  private holdUntil = 0;
  private frozen = false;
  /** Slow / good windows in a row (reset by the other kind, a hold, a freeze or a tier change). */
  private slowRun = 0;
  private goodRun = 0;
  /** The last climb, for the probation check. */
  private climbedAt = -Infinity;
  private climbedFrom = -1;

  /** Frames slower than this median over a window make Auto step down. */
  readonly slowFrameMs = 20;
  /**
   * A window is good when its median is at most this (vsync at 60 Hz plus slack) and its 90th
   * percentile is under slowFrameMs (no run of dropped frames).
   */
  readonly goodFrameMs = 17.5;
  readonly windowSeconds = 1;

  private readonly onChange: (settings: QualitySettings) => void;
  /** The pixel ratio a cap gives on this screen and canvas size (cappedPixelRatio). */
  private readonly pixelRatioFor: (cap: number) => number;

  // plain fields, not parameter properties: scripts/room/quality.test.mjs runs this file through
  // Node's type stripping, which does not support them
  constructor(
    tier: QualityTier,
    onChange: (settings: QualitySettings) => void,
    pixelRatioFor: (cap: number) => number,
  ) {
    this.tierValue = tier;
    this.onChange = onChange;
    this.pixelRatioFor = pixelRatioFor;
  }

  get tier(): QualityTier {
    return this.tierValue;
  }

  /** Auto's ladder position (0 = best) and ceiling, for tests and tooling. */
  get autoStep(): { step: number; ceiling: number } {
    return { step: sessionAutoStep, ceiling: sessionCeiling };
  }

  settings(): QualitySettings {
    switch (this.tierValue) {
      case 'full':
        return { tier: 'full', cap: 2, samples: 4 };
      case 'smooth':
        return { tier: 'smooth', cap: 1, samples: 0 };
      case 'auto': {
        const cap = AUTO_STEPS[sessionAutoStep] ?? AUTO_STEPS[AUTO_STEPS.length - 1];
        return { tier: 'auto', cap, samples: autoSamples(cap) };
      }
    }
  }

  setTier(tier: QualityTier, persist = true): void {
    if (persist) storeTier(tier);
    if (tier === this.tierValue) return;
    this.tierValue = tier;
    this.resetWindow();
    this.resetRuns();
    this.onChange(this.settings());
  }

  /** Ignore frame samples until `seconds` from now (after load, resize, tab show). */
  hold(nowSeconds: number, seconds: number): void {
    this.holdUntil = Math.max(this.holdUntil, nowSeconds + seconds);
    this.resetWindow();
    this.resetRuns();
  }

  /** While frozen no samples are taken and Auto never steps. Idempotent; call every frame. */
  setFrozen(frozen: boolean, nowSeconds: number): void {
    if (frozen === this.frozen) return;
    this.frozen = frozen;
    if (frozen) {
      this.resetWindow();
      this.resetRuns();
    } else {
      this.hold(nowSeconds, THAW_HOLD_SECONDS);
    }
  }

  get isFrozen(): boolean {
    return this.frozen;
  }

  /** Feed one frame interval with real (unclamped) seconds. Only Auto acts on it. */
  sample(frameMs: number, nowSeconds: number): void {
    if (this.tierValue !== 'auto' || this.frozen) return;
    if (nowSeconds < this.holdUntil) return;
    // Multi-second gaps are pauses (debugger, suspended tab), not a trend; the
    // window median already ignores ordinary one-off spikes.
    if (frameMs > 2000) return;
    if (this.windowStart < 0) this.windowStart = nowSeconds;
    this.samplesMs.push(frameMs);
    if (nowSeconds - this.windowStart < this.windowSeconds) return;

    const sorted = [...this.samplesMs].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
    const p90 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))] ?? 0;
    const count = sorted.length;
    this.resetWindow();

    if (median > this.slowFrameMs) {
      this.goodRun = 0;
      this.slowRun += 1;
      this.stepDown(nowSeconds);
    } else if (median <= this.goodFrameMs && p90 <= this.slowFrameMs && count >= MIN_GOOD_FRAMES) {
      this.slowRun = 0;
      this.goodRun += 1;
      this.climb(nowSeconds);
    } else {
      // in between: neither a reason to drop nor proof of headroom
      this.slowRun = 0;
      this.goodRun = 0;
    }
  }

  /** What a ladder step renders: equal keys mean the step changes nothing. */
  private key(step: number): string {
    const cap = AUTO_STEPS[step]!;
    return `${this.pixelRatioFor(cap).toFixed(3)}/${autoSamples(cap)}`;
  }

  private stepDown(nowSeconds: number): void {
    const last = AUTO_STEPS.length - 1;
    if (sessionAutoStep >= last) return;
    const here = this.key(sessionAutoStep);
    let next = sessionAutoStep + 1;
    while (next < last && this.key(next) === here) next += 1;
    if (this.key(next) === here) return; // nothing lower changes the picture
    const below1 = this.pixelRatioFor(AUTO_STEPS[next]!) < 0.999;
    if (this.slowRun < (below1 ? SUSTAIN_WINDOWS : STEP_WINDOWS)) return;
    if (nowSeconds - this.climbedAt < PROBATION_SECONDS && this.climbedFrom >= 0) {
      // the last climb did not hold: never climb past the level it came from again
      sessionCeiling = Math.max(sessionCeiling, this.climbedFrom);
    }
    this.climbedAt = -Infinity;
    this.climbedFrom = -1;
    this.apply(next, nowSeconds);
  }

  private climb(nowSeconds: number): void {
    if (this.goodRun < CLIMB_WINDOWS) return;
    if (sessionAutoStep <= sessionCeiling) return;
    const here = this.key(sessionAutoStep);
    let next = sessionAutoStep - 1;
    // the first step up that renders differently; steps that change nothing are skipped too
    while (next > sessionCeiling && this.key(next) === here) next -= 1;
    if (this.key(next) === here) return;
    this.climbedAt = nowSeconds;
    this.climbedFrom = sessionAutoStep;
    this.apply(next, nowSeconds);
  }

  private apply(step: number, nowSeconds: number): void {
    sessionAutoStep = step;
    this.resetRuns();
    this.resetWindow();
    this.holdUntil = nowSeconds + STEP_HOLD_SECONDS;
    this.onChange(this.settings());
  }

  private resetWindow(): void {
    this.windowStart = -1;
    this.samplesMs = [];
  }

  /** hold(), freezes, steps and tier changes forget the slow and good runs. */
  private resetRuns(): void {
    this.slowRun = 0;
    this.goodRun = 0;
  }
}
