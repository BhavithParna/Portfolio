/**
 * Capability gate (plan 4.4) and Room/Pages view choice.
 * Imports nothing from three so the Pages bundle can use it.
 */

export type ViewChoice = 'room' | 'pages';

export const VIEW_KEY = 'bp.view';

const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|lavapipe|software|basic render/i;

export interface CapabilityReport {
  webgl2: boolean;
  /** WebGL2 exists but only without failIfMajorPerformanceCaveat. */
  majorPerformanceCaveat: boolean;
  renderer: string | null;
  softwareRenderer: boolean;
  reducedMotion: boolean;
  /** v1 sends phones to Pages (plan 4.4, K8). */
  phone: boolean;
  ok: boolean;
  reasons: string[];
}

export interface ViewDecision {
  view: ViewChoice;
  reason: string;
  capability: CapabilityReport;
  bench: boolean;
  debug: string | null;
}

function releaseContext(gl: WebGL2RenderingContext | null): void {
  try {
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    /* nothing to release */
  }
}

function readRendererString(gl: WebGL2RenderingContext): string | null {
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const value = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

function matches(query: string): boolean {
  try {
    return window.matchMedia(query).matches;
  } catch {
    return false;
  }
}

let cached: CapabilityReport | null = null;

export function probeCapability(): CapabilityReport {
  if (cached) return cached;
  const reasons: string[] = [];
  let webgl2 = false;
  let caveat = false;
  let renderer: string | null = null;

  try {
    const strict = document.createElement('canvas').getContext('webgl2', {
      failIfMajorPerformanceCaveat: true,
      antialias: false,
      depth: false,
      stencil: false,
    });
    if (strict) {
      webgl2 = true;
      renderer = readRendererString(strict);
      releaseContext(strict);
    } else {
      const loose = document.createElement('canvas').getContext('webgl2', {
        antialias: false,
        depth: false,
        stencil: false,
      });
      if (loose) {
        webgl2 = true;
        caveat = true;
        renderer = readRendererString(loose);
        releaseContext(loose);
      }
    }
  } catch {
    webgl2 = false;
  }

  const softwareRenderer = renderer !== null && SOFTWARE_RENDERER.test(renderer);
  const reducedMotion = matches('(prefers-reduced-motion: reduce)');
  const shortSide = Math.min(window.screen?.width ?? 1024, window.screen?.height ?? 1024);
  const phone = matches('(hover: none) and (pointer: coarse)') && shortSide < 500;

  if (!webgl2) reasons.push('no WebGL2');
  if (caveat) reasons.push('failIfMajorPerformanceCaveat');
  if (softwareRenderer) reasons.push(`software renderer (${renderer})`);
  if (reducedMotion) reasons.push('prefers-reduced-motion');
  if (phone) reasons.push('phone (v1 shows Pages)');

  cached = {
    webgl2,
    majorPerformanceCaveat: caveat,
    renderer,
    softwareRenderer,
    reducedMotion,
    phone,
    ok: reasons.length === 0,
    reasons,
  };
  return cached;
}

export function readStoredView(): ViewChoice | null {
  try {
    const v = window.localStorage.getItem(VIEW_KEY);
    return v === 'room' || v === 'pages' ? v : null;
  } catch {
    return null;
  }
}

export function rememberView(view: ViewChoice): void {
  try {
    window.localStorage.setItem(VIEW_KEY, view);
  } catch {
    /* storage blocked: the choice lasts for this page only */
  }
}

/**
 * Order: ?plain=1, then ?room=1, then the visitor's stored choice, then the gate.
 * Room always needs WebGL2; nothing can force it without.
 */
export function decideView(search: string = window.location.search): ViewDecision {
  const params = new URLSearchParams(search);
  const flag = (name: string) => params.get(name) === '1' || params.get(name) === 'true';
  const capability = probeCapability();
  const bench = flag('bench');
  const debug = params.get('debug');
  const base = { capability, bench, debug };

  if (flag('plain')) return { ...base, view: 'pages', reason: '?plain=1' };
  if (flag('room')) {
    return capability.webgl2
      ? { ...base, view: 'room', reason: '?room=1' }
      : { ...base, view: 'pages', reason: '?room=1 ignored: no WebGL2' };
  }
  const stored = readStoredView();
  if (stored === 'pages') return { ...base, view: 'pages', reason: `stored ${VIEW_KEY}=pages` };
  if (stored === 'room' && capability.webgl2) return { ...base, view: 'room', reason: `stored ${VIEW_KEY}=room` };
  if (capability.ok) return { ...base, view: 'room', reason: 'capability gate passed' };
  return { ...base, view: 'pages', reason: `capability gate: ${capability.reasons.join(', ')}` };
}
