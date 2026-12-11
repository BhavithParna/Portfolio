// Turns the About section's scroll progress (0..1) into the state of its fixed stage. Pure: no React, GSAP or DOM.

export const FIELDS = ["devices", "wearables", "BCIs", "software", "research", "dashboards"] as const;

export type PhaseId = "arrival" | "who" | "range" | "atOnce" | "fact" | "handoff";

export const PHASES: readonly { id: PhaseId; start: number; end: number }[] = [
  { id: "arrival", start: 0, end: 0.12 },
  { id: "who", start: 0.12, end: 0.24 },
  { id: "range", start: 0.24, end: 0.64 },
  { id: "atOnce", start: 0.64, end: 0.8 },
  { id: "fact", start: 0.8, end: 0.86 },
  { id: "handoff", start: 0.86, end: 1 },
];

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);

const phase = (id: PhaseId) => PHASES.find((x) => x.id === id)!;

/** The phase at progress p. A boundary belongs to the later phase; p = 1 is the last phase. */
export function phaseAt(p: number): PhaseId {
  const c = clamp01(p);
  for (let i = PHASES.length - 1; i > 0; i--) if (c >= PHASES[i].start) return PHASES[i].id;
  return PHASES[0].id;
}

/** 0..1 progress within the given phase, clamped. */
export function phaseLocal(p: number, id: PhaseId): number {
  const { start, end } = phase(id);
  return clamp01((p - start) / (end - start));
}

/** the share of the range phase that "I don't stay in one field." holds before the roll */
const FIELD_LINE = 0.2;

/** -1 while the "I don't stay in one field." line shows; then 0..5 into FIELDS; 5 after the range phase. */
export function rangeStep(p: number): number {
  const l = phaseLocal(p, "range");
  if (l < FIELD_LINE) return -1;
  const n = FIELDS.length;
  return Math.min(n - 1, Math.floor(((l - FIELD_LINE) / (1 - FIELD_LINE)) * n));
}

/** 0 to 1 linearly across arrival, 1 afterwards. */
export function openAmount(p: number): number {
  return phaseLocal(p, "arrival");
}

/** 0 outside atOnce; inside, up over the first 35%, held until 65%, down by the end. */
export function splitAmount(p: number): number {
  if (phaseAt(p) !== "atOnce") return 0;
  const l = phaseLocal(p, "atOnce");
  if (l < 0.35) return l / 0.35;
  if (l <= 0.65) return 1;
  return (1 - l) / 0.35;
}
