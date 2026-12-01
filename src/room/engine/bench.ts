import type { RoomHandle } from './engine';
import type { LoadStage } from './events';

/**
 * ?bench=1: load stage timings, bytes (PerformanceResourceTiming), draw calls and
 * triangles at the home view, and frame-time median/p95 over 10 s.
 * Shows a plain table and exposes the numbers as window.__roomBench.
 */

interface StageTiming {
  startMs: number | null;
  endMs: number | null;
  loaded: number | null;
  total: number | null;
  unit: 'bytes' | 'items' | null;
}

interface ByteSum {
  count: number;
  transfer: number;
  encoded: number;
  decoded: number;
}

export interface BenchResult {
  done: boolean;
  error: string | null;
  url: string;
  userAgent: string;
  renderer: string | null;
  softwareRenderer: boolean;
  source: 'glb' | 'placeholder' | null;
  /** ms since navigation start */
  stages: Record<LoadStage, StageTiming>;
  readyMs: number | null;
  bytes: {
    roomAssets: ByteSum;
    all: ByteSum;
    files: Array<{ name: string; transfer: number; encoded: number; decoded: number }>;
  };
  home: {
    sceneCalls: number;
    sceneTriangles: number;
    totalCalls: number;
    totalTriangles: number;
    programs: number;
    geometries: number;
    textures: number;
    meshesBefore: number;
    meshesAfter: number;
    merged: number;
  } | null;
  frames: {
    seconds: number;
    count: number;
    medianMs: number;
    p95Ms: number;
    maxMs: number;
    cpuMedianMs: number;
    cpuP95Ms: number;
  } | null;
  quality: {
    tierStart: string;
    capStart: number;
    pixelRatioStart: number;
    capEnd: number;
    pixelRatioEnd: number;
    samplesEnd: number;
    width: number;
    height: number;
  } | null;
  note: string;
}

declare global {
  interface Window {
    __roomBench?: BenchResult;
  }
}

const STAGES: LoadStage[] = ['manifest', 'glb', 'lightmaps', 'compile', 'first-frame'];

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i]!;
}

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

function sumBytes(entries: PerformanceResourceTiming[]): ByteSum {
  return entries.reduce<ByteSum>(
    (s, e) => ({
      count: s.count + 1,
      transfer: s.transfer + (e.transferSize || 0),
      encoded: s.encoded + (e.encodedBodySize || 0),
      decoded: s.decoded + (e.decodedBodySize || 0),
    }),
    { count: 0, transfer: 0, encoded: 0, decoded: 0 },
  );
}

function collectBytes(): BenchResult['bytes'] {
  const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
  const nav = performance.getEntriesByType('navigation') as PerformanceResourceTiming[];
  const room = resources.filter((e) => {
    try {
      return new URL(e.name).pathname.startsWith('/room/');
    } catch {
      return false;
    }
  });
  return {
    roomAssets: sumBytes(room),
    all: sumBytes([...nav, ...resources]),
    files: room.map((e) => ({
      name: new URL(e.name).pathname,
      transfer: e.transferSize || 0,
      encoded: e.encodedBodySize || 0,
      decoded: e.decodedBodySize || 0,
    })),
  };
}

const kb = (n: number) => `${round(n / 1024, 1)} KB`;

function render(host: HTMLElement, r: BenchResult): void {
  const rows: Array<[string, string]> = [
    ['status', r.done ? (r.error ? `failed: ${r.error}` : 'done') : 'running…'],
    ['source', r.source ?? '-'],
    ['renderer', r.renderer ?? 'unknown'],
  ];
  for (const s of STAGES) {
    const t = r.stages[s];
    const span = t.startMs !== null && t.endMs !== null ? `${round(t.endMs - t.startMs, 0)} ms (ends ${round(t.endMs, 0)} ms)` : '-';
    const amount = t.unit === 'bytes' && t.loaded !== null ? `, ${kb(t.loaded)}` : '';
    rows.push([`stage ${s}`, span + amount]);
  }
  rows.push(['ready (since navigation)', r.readyMs !== null ? `${round(r.readyMs, 0)} ms` : '-']);
  rows.push(['room asset bytes', `${kb(r.bytes.roomAssets.transfer)} transfer, ${kb(r.bytes.roomAssets.decoded)} decoded, ${r.bytes.roomAssets.count} files`]);
  rows.push(['all bytes', `${kb(r.bytes.all.transfer)} transfer, ${r.bytes.all.count} requests`]);
  if (r.home) {
    rows.push(['draw calls (scene / total)', `${r.home.sceneCalls} / ${r.home.totalCalls}`]);
    rows.push(['triangles (scene)', `${r.home.sceneTriangles}`]);
    rows.push(['meshes (before / after merge)', `${r.home.meshesBefore} / ${r.home.meshesAfter} (${r.home.merged} merged)`]);
    rows.push(['programs / textures', `${r.home.programs} / ${r.home.textures}`]);
  }
  if (r.frames) {
    rows.push([`frame ms over ${r.frames.seconds}s`, `median ${r.frames.medianMs}, p95 ${r.frames.p95Ms}, max ${r.frames.maxMs} (${r.frames.count} frames)`]);
    rows.push(['cpu ms per frame', `median ${r.frames.cpuMedianMs}, p95 ${r.frames.cpuP95Ms}`]);
  }
  if (r.quality) {
    rows.push(['quality', `${r.quality.tierStart}; cap ${r.quality.capStart} → ${r.quality.capEnd}; pixel ratio ${round(r.quality.pixelRatioStart)} → ${round(r.quality.pixelRatioEnd)}; ${r.quality.width}×${r.quality.height}`]);
  }
  if (r.note) rows.push(['note', r.note]);

  const table = document.createElement('table');
  const caption = document.createElement('caption');
  caption.textContent = 'Room bench';
  table.appendChild(caption);
  for (const [k, v] of rows) {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = k;
    const td = document.createElement('td');
    td.textContent = v;
    tr.append(th, td);
    table.appendChild(tr);
  }
  host.replaceChildren(table);
}

export function runBench(
  handle: RoomHandle,
  container: HTMLElement,
  opts: { seconds?: number; renderer: string | null; softwareRenderer: boolean },
): () => void {
  const seconds = opts.seconds ?? 10;
  const host = document.createElement('section');
  host.className = 'room-overlay room-bench';
  host.setAttribute('aria-label', 'Benchmark');
  container.appendChild(host);

  const stages = Object.fromEntries(
    STAGES.map((s) => [s, { startMs: null, endMs: null, loaded: null, total: null, unit: null }]),
  ) as Record<LoadStage, StageTiming>;
  const result: BenchResult = {
    done: false,
    error: null,
    url: location.href,
    userAgent: navigator.userAgent,
    renderer: opts.renderer,
    softwareRenderer: opts.softwareRenderer,
    source: null,
    stages,
    readyMs: null,
    bytes: collectBytes(),
    home: null,
    frames: null,
    quality: null,
    note: opts.softwareRenderer ? 'software renderer: frame times are not performance numbers' : '',
  };
  window.__roomBench = result;
  render(host, result);

  let cancelled = false;
  const offs: Array<() => void> = [];

  offs.push(
    handle.events.on('progress', (p) => {
      const s = stages[p.stage];
      s.startMs ??= p.at;
      s.loaded = p.loaded;
      s.total = p.total;
      s.unit = p.unit;
      if (p.done) s.endMs = p.at;
    }),
  );

  const finish = (error: string | null) => {
    if (cancelled) return;
    result.error = error;
    result.done = true;
    result.bytes = collectBytes();
    render(host, result);
    for (const off of offs) off();
  };

  void handle.ready.then(async (ok) => {
    if (cancelled) return;
    if (!ok) return finish('room did not load');
    result.readyMs = performance.now();
    await handle.home();
    if (cancelled) return;

    // Let the home view settle for a few frames, then read renderer.info.
    await new Promise<void>((resolve) => {
      let n = 0;
      const off = handle.onFrame(() => {
        if (++n >= 3) {
          off();
          resolve();
        }
      });
      offs.push(off);
    });
    if (cancelled) return;
    const s = handle.stats();
    result.source = s.source;
    result.home = {
      sceneCalls: s.sceneCalls,
      sceneTriangles: s.sceneTriangles,
      totalCalls: s.totalCalls,
      totalTriangles: s.totalTriangles,
      programs: s.programs,
      geometries: s.geometries,
      textures: s.textures,
      meshesBefore: s.meshesBefore,
      meshesAfter: s.meshesAfter,
      merged: s.merged,
    };
    const q0 = handle.quality();
    render(host, result);

    const frameMs: number[] = [];
    const cpuMs: number[] = [];
    const t0 = performance.now();
    await new Promise<void>((resolve) => {
      const off = handle.onFrame((f, c) => {
        frameMs.push(f);
        cpuMs.push(c);
        if (performance.now() - t0 >= seconds * 1000) {
          off();
          resolve();
        }
      });
      offs.push(off);
    });
    if (cancelled) return;
    const fs = [...frameMs].sort((a, b) => a - b);
    const cs = [...cpuMs].sort((a, b) => a - b);
    result.frames = {
      seconds,
      count: fs.length,
      medianMs: round(percentile(fs, 50)),
      p95Ms: round(percentile(fs, 95)),
      maxMs: round(fs[fs.length - 1] ?? 0),
      cpuMedianMs: round(percentile(cs, 50)),
      cpuP95Ms: round(percentile(cs, 95)),
    };
    const q1 = handle.quality();
    const st = handle.stats();
    result.quality = {
      tierStart: q0.tier,
      capStart: q0.cap,
      pixelRatioStart: q0.pixelRatio,
      capEnd: q1.cap,
      pixelRatioEnd: q1.pixelRatio,
      samplesEnd: q1.samples,
      width: st.width,
      height: st.height,
    };
    finish(null);
  });

  return () => {
    cancelled = true;
    for (const off of offs) off();
    host.remove();
  };
}
