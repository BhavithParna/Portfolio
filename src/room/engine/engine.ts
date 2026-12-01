import {
  AdditiveBlending,
  Box3,
  ClampToEdgeWrapping,
  Color,
  EquirectangularReflectionMapping,
  HemisphereLight,
  LinearMipmapLinearFilter,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PMREMGenerator,
  PerspectiveCamera,
  Raycaster,
  SRGBColorSpace,
  Scene,
  Texture,
  Vector2,
  Vector3,
  type Material,
  type Mesh,
  type MeshPhysicalMaterial,
  type Object3D,
  type WebGLRenderer,
} from 'three';
import { ZONES, fliesOnSelect, frameIdFor, manifest as defaultManifest, type Manifest, type Zone } from '../manifest';
import { registerAllProps } from '../props';
import { propDefinitionFor, type PropContext, type PropModule, type PropPointerEvent } from '../props/types';
import { RoomAudio } from './audio';
import { createAmbient, type Ambient } from './ambient';
import {
  CameraRig,
  HOME_FRAME,
  defaultHomeFor,
  effectiveFov,
  frameAround,
  normalizeCameras,
  type CameraFrame,
  type CamerasFile,
  type Vec3,
} from './camera';
import { Bookshelf, tagBooks, type BookLanding } from './books';
import { buildOccupancy } from './clearance';
import { addDevBooks } from './dev-books';
import { EventBus, type LoadStage, type RoomEventMap, type RoomEvents } from './events';
import { mountKeyboardList } from './keyboard';
import { Outside } from './outside';
import { Scare } from './scare';
import { LIGHT_STATES, LightMaps, fileAtlas, normalizeBakeManifest, type LightMapsHooks, type LightState } from './lightmap';
import { disposeObject3D, loadGLB, prepareRoom, releaseBitmaps, type PreparedRoom } from './loader';
import { planPath, type FreeTest, type Occupancy, type PathPlan, type V3 } from './flight';
import { focusOrder, type FocusItem } from './focus-order';
import { gradeEnabledFromUrl } from './grade';
import { fetchBytes, fetchJSON, isAbortError, mimeFromUrl } from './net';
import { HoverFx, Picker, resolvePropId, type PickResult } from './picking';
import { buildPlaceholder } from './placeholder';
import { QualityGovernor, cappedPixelRatio, readStoredTier, type QualityTier } from './quality';
import { RoomRenderer, type RendererOptions, type RenderStats } from './renderer';
import { addShaderPatch } from './shaderPatch';

export interface MountOptions {
  /** 'boxes' forces the code-built placeholder scene. */
  debug?: string | null;
  manifest?: Manifest;
  /** Where public/room/ is served. */
  assetBase?: string;
  exposure?: number;
  bloom?: RendererOptions['bloom'];
  quality?: QualityTier;
  reducedMotion?: boolean;
  /** Grade and grain of the output pass; default on unless the URL says `?grade=0`. */
  grade?: boolean;
  /**
   * Fetch, decode, upload and filter the lamp-off state in idle time after the first frame, so the
   * first lamp toggle is as fast as later ones. Default true; skipped on Save-Data and 2G links.
   */
  idlePreload?: boolean;
}

export interface RoomStats extends RenderStats {
  source: 'glb' | 'placeholder' | null;
  meshesBefore: number;
  meshesAfter: number;
  merged: number;
  lightMapped: number;
  tier: QualityTier;
  cap: number;
  samples: number;
}

export interface RoomHandle {
  readonly events: RoomEvents;
  /** Room sound: `enter()` on the entry click, `setEnabled()` from the switch. */
  readonly audio: RoomAudio;
  readonly canvas: HTMLCanvasElement;
  /** Resolves true after the first frame of the loaded room, false if disposed or failed first. */
  readonly ready: Promise<boolean>;
  flyTo(frameId: string): Promise<boolean>;
  home(): Promise<boolean>;
  /**
   * One step out: from an open prop back to where the visitor was (a zone or home, at the orbit
   * position they had); from a zone, home. This is what Escape and the sheet's Back do.
   */
  back(): Promise<boolean>;
  flyToZone(zone: Zone): Promise<boolean>;
  select(propId: string): void;
  /** One soft glint across the objects in view, left to right (the first-visit attract). No-op under reduced motion. */
  attract(): void;
  /** The prop's bounding box on screen now, in CSS pixels of the canvas; null when it is behind the camera. */
  screenBox(propId: string): { x0: number; y0: number; x1: number; y1: number } | null;
  /** The window: fly through the glass until the sky fills the picture (ui/outside.ts then opens the portfolio). False if it cannot. */
  lookOutside(): boolean;
  /** Back from the sky to where the visitor was; `instant` drops the move and goes home (a page restored by the browser's Back). */
  comeInside(instant?: boolean): boolean;
  /** The TV's red event. `start()` is what a click on the TV does. */
  readonly scare: { readonly active: boolean; start(): boolean; end(): void };
  setLightState(state: LightState): Promise<void>;
  /** Decodes, uploads and filters a light state ahead of a toggle (what hovering the lamp does). */
  preloadLightState(state: LightState): Promise<void>;
  setQuality(tier: QualityTier): void;
  quality(): { tier: QualityTier; cap: number; pixelRatio: number; samples: number };
  setExposure(exposure: number): void;
  stats(): RoomStats;
  /** Called after every rendered frame with the RAF interval and the CPU time of the frame. */
  onFrame(cb: (frameMs: number, cpuMs: number) => void): () => void;
  /** Test and tooling hooks; not for prop modules. */
  readonly debug: {
    scene: Scene;
    camera: PerspectiveCamera;
    renderer: WebGLRenderer;
    /** The post chain (bloom and SMAA passes), for look tuning from tests. */
    post: RoomRenderer;
    prepared(): PreparedRoom | null;
    /** The project books (books.ts); null when the asset set has none. */
    bookshelf(): Bookshelf | null;
    /** Arm length (m), red level and the hand's distance from the lens during the TV event. */
    scareState(): { phase: string; red: number; length: number };
    cameraState(): { frameId: string; flying: boolean; position: number[]; frame: CameraFrame | null };
    /** Scales the engine clock (camera, idle motion, hover easing) so captures can catch a move mid-way; 1 is real time. */
    setTimeScale(k: number): void;
    /** Object ids in Tab order. */
    focusOrder(): string[];
    /** Whether the prop can be seen from a frame's own pose (what keyboard focus uses to decide to move). */
    visibleFrom(frameId: string, propId: string): boolean;
    /**
     * Plans the move between every pair of frames and lists the ones with no clear path
     * (`cells` = filled voxels; null until the occupancy grid is built).
     */
    flightAudit(): { cells: number; pairs: number; detours: number; blocked: Array<{ from: string; to: string; samples: number }> } | null;
    /** The planned path between two frames. */
    flightPlan(from: string, to: string): PathPlan | null;
    loseContext(): boolean;
    restoreContext(): boolean;
  };
  dispose(): void;
}

export const DEFAULT_EXPOSURE = 1.0;
/** Reflection environment (tex/env.<state>.jpg, linear radiance seen from the desk): physical scale. */
const ENV_INTENSITY = 1.0;
/** Anisotropic filtering for base-colour maps (floor planks, desk grain seen at grazing angles). */
const MAP_ANISOTROPY = 8;

/** Live glass (window panes, acrylic): a thin transparent sheet that reflects the environment. */
function liveGlass(original: Material): Material | undefined {
  const p = original as MeshPhysicalMaterial;
  if (!p.isMeshPhysicalMaterial || !(p.transmission > 0)) return undefined;
  const g = new MeshStandardMaterial({
    color: p.color,
    roughness: 0.04,
    metalness: 0,
    transparent: true,
    opacity: 0.1,
    depthWrite: false,
  });
  g.name = original.name;
  return g;
}

/**
 * Look pass 4: the lamp reads as lit from home. room-src/props/lamp.py exports lamp__glow, a skin
 * just outside the shade's lower skirt and rim whose vertex colour runs 0 (mid-cone) to 1 (rim),
 * on a material named GLOW_MATERIAL. It is drawn additively in warm amber, before tone mapping,
 * at full strength with the lamp on and faded out with the light-map cross-fade (off: invisible).
 * GLOW_RADIANCE peaks above the bloom threshold (4.0) at the rim, so the edge glows a little.
 */
const GLOW_MATERIAL = 'lamp_glow';
const GLOW_RADIANCE = new Color(5.2, 2.0, 0.62);

function lampGlow(name: string): MeshBasicMaterial | undefined {
  if (name !== GLOW_MATERIAL) return undefined;
  const m = new MeshBasicMaterial({
    color: GLOW_RADIANCE,
    vertexColors: true,
    transparent: true,
    opacity: 1,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  m.name = name;
  return m;
}

/**
 * Engine pass 5 (look-4 review defect 6): the sky backdrop (room.py build_sky) is one upright quad
 * that runs well past the photo on every side (u about -1.1..2.1, v up to 1.9), and close-up
 * cameras look past the photo's edges (monitor ~50 % of its sky, the lamp all of it). Mirrored
 * repeat folded the clouds into a Rorschach line there, so the photo is now clamped to its edge
 * and, outside 0..1, faded into a soft graded fill: the clamped edge colour taken from ever coarser
 * mip levels of the photo itself (an out-of-focus continuation, no streaks, no fold). Inside the
 * photo nothing changes. This also replaces the old top-edge hold (holdSkyTop): above the photo
 * the fill continues its top rows (plain dusk blue), so the moon cannot repeat.
 */
const SKY_FILL_GLSL = `#ifdef USE_MAP
	vec2 skyC = clamp( vMapUv, 0.0, 1.0 );
	vec4 sampledDiffuseColor = texture2D( map, skyC );
	// distance outside the photo, in photo heights
	float skyD = length( ( vMapUv - skyC ) * vec2( skyAspect, 1.0 ) );
	if ( skyD > 0.0 ) {
		float skyLod = mix( SKY_LOD_NEAR, SKY_LOD_FAR, smoothstep( 0.0, 0.9, skyD ) );
		vec3 skySoft = textureLod( map, skyC, skyLod ).rgb;
		sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, skySoft, smoothstep( 0.0, 0.05, skyD ) );
	}
	diffuseColor *= sampledDiffuseColor;
#endif`;

function skyFill(material: MeshBasicMaterial, width: number, height: number): void {
  const levels = Math.floor(Math.log2(Math.max(width, height)));
  // near the edge about a 64-texel-wide copy of the photo, far out about 4 texels
  const near = Math.max(0, levels - 5).toFixed(1);
  const far = Math.max(0, levels - 2).toFixed(1);
  const aspect = { value: width / Math.max(1, height) };
  addShaderPatch(material, {
    key: `skyfill:${near}:${far}`,
    apply(shader) {
      shader.uniforms.skyAspect = aspect;
      const fs = shader.fragmentShader;
      if (!fs.includes('#include <map_fragment>')) {
        console.warn('[room] sky fill: map_fragment not found; the backdrop clamps without the soft fill');
        return;
      }
      shader.fragmentShader =
        `#define SKY_LOD_NEAR ${near}\n#define SKY_LOD_FAR ${far}\nuniform float skyAspect;\n` +
        fs.replace('#include <map_fragment>', SKY_FILL_GLSL);
    },
  });
}

/** Prop id of the window (manifest.ts), and of the pane the asset set makes pickable. */
const WINDOW_PROP = 'window';
const WINDOW_GLASS = /^window_+glass/;

/** The window pane answers to the `window` prop even in a set exported before the contract named it. */
function tagWindow(root: Object3D): void {
  let tagged = false;
  root.traverse((o) => {
    if (o.userData?.prop === WINDOW_PROP) tagged = true;
  });
  if (tagged) return;
  root.traverse((o) => {
    if (WINDOW_GLASS.test(o.name) && typeof o.userData.prop !== 'string') o.userData.prop = WINDOW_PROP;
  });
}

const STAGE_WEIGHTS: Record<LoadStage, number> = {
  manifest: 0.03,
  glb: 0.62,
  lightmaps: 0.2,
  compile: 0.1,
  'first-frame': 0.05,
};

const FALLBACK_CAMERAS: CamerasFile = {
  home: { position: [3, 1.6, -3], target: [1, 1, -1], fov: 50 },
  frames: {},
};

export function mountRoom(container: HTMLElement, opts: MountOptions = {}): RoomHandle {
  registerAllProps();
  const manifest = opts.manifest ?? defaultManifest;
  const base = opts.assetBase ?? '/room/';
  const ac = new AbortController();
  const { signal } = ac;
  const events: RoomEvents = new EventBus<RoomEventMap>();
  const reducedMotion =
    opts.reducedMotion ?? (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

  let disposed = false;
  let contextLost = false;
  /** After a restore, three's per-object dispose listeners hold handles from the lost context. */
  let contextRestored = false;
  let elapsed = 0;
  let source: 'glb' | 'placeholder' | null = null;
  let prepared: PreparedRoom | null = null;
  const glowMaterials: MeshBasicMaterial[] = [];
  let cameras: CamerasFile = FALLBACK_CAMERAS;
  let keyNav: HTMLElement | null = null;
  let activeProp: string | null = null;
  /** Where the visitor was before opening a prop: a place frame (home or a zone) and the orbit position there. */
  let place: { frameId: string; position: Vec3 | null } = { frameId: HOME_FRAME, position: null };
  let zoneNow: string = HOME_FRAME;
  /** Voxel picture of the room for flight paths; null until built (idle time after the first frame). */
  let occupancy: Occupancy | null = null;
  let ambient: Ambient | null = null;
  let focusItems: FocusItem[] = [];
  let veilShown = 0;
  /** Tooling only (debug.setTimeScale): slows the engine clock so captures can catch a move mid-way. */
  let timeScale = 1;
  let bookshelf: Bookshelf | null = null;
  /** The loop is held while the full-screen sky covers the room (outside.ts 'arrived'). */
  let loopHeld = false;
  /** Nothing is drawn until the room's programs have compiled (code review 1, H2). */
  let loadHeld = true;
  /** Red level of the TV event now, 0..1. */
  let redNow = 0;
  const modules = new Map<string, PropModule>();
  const frameListeners = new Set<(frameMs: number, cpuMs: number) => void>();
  const computedFrames = new Map<string, CameraFrame | null>();

  // --- canvas, scene, renderer -------------------------------------------------
  const canvas = document.createElement('canvas');
  canvas.className = 'room-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  container.appendChild(canvas);

  const scene = new Scene();
  scene.name = 'room';
  const camera = new PerspectiveCamera(50, 16 / 9, 0.03, 60);
  const rr = new RoomRenderer(canvas, scene, camera, {
    exposure: opts.exposure ?? DEFAULT_EXPOSURE,
    bloom: opts.bloom,
    // grade and grain (grade.ts); `?grade=0` shows the plain picture to compare
    grade: opts.grade ?? gradeEnabledFromUrl(typeof location === 'undefined' ? '' : location.search),
    stillGrain: reducedMotion,
  });
  // Kept for tests: after a loss, getExtension() on the lost context returns null.
  const loseExt = rr.renderer.getContext().getExtension('WEBGL_lose_context');

  // --- hover, picking, camera ---------------------------------------------------
  const hoverFx = new HoverFx();
  const lightHooks: LightMapsHooks = {
    onState: (state, phase) => events.emit('lightstate', { state, phase }),
    // decoded light maps go to the GPU on arrival, not on the cross-fade's first frame
    upload: (tex) => {
      if (!contextLost) rr.renderer.initTexture(tex);
    },
    // the fade starts once the state's reflection environment is filtered too (PMREM is a stall)
    prepare: (state) => loadEnv(state),
  };
  let lightMaps = new LightMaps(signal, lightHooks);

  const pointerEvent = (
    type: PropPointerEvent['type'],
    propId: string,
    hit: PickResult | null,
    source: PropPointerEvent['source'],
    originalEvent: PropPointerEvent['originalEvent'],
  ): PropPointerEvent => ({
    type,
    propId,
    point: hit?.hit.point ?? null,
    uv: hit?.hit.uv ?? null,
    object: hit?.hit.object ?? null,
    source,
    originalEvent,
  });

  let hoverOwner: string | null = null;
  const picker = new Picker(camera, canvas, {
    hover(propId, hit) {
      if (hoverOwner && hoverOwner !== propId) callModule(hoverOwner, (m) => m.pointer(pointerEvent('leave', hoverOwner!, null, 'pointer', null)));
      hoverOwner = propId;
      if (propId) hoverFx.cancelSweep();
      if (propId) callModule(propId, (m) => m.pointer(pointerEvent('enter', propId, hit, hit ? 'pointer' : 'keyboard', null)));
      hoverFx.set(propId);
      events.emit('hover', propId);
    },
    move(hit) {
      callModule(hit.propId, (m) => m.pointer(pointerEvent('move', hit.propId, hit, 'pointer', null)));
    },
  });

  const rig = new CameraRig(
    camera,
    canvas,
    {
      reducedMotion,
      onFlight(phase, frameId, seconds, arrived) {
        events.emit('flight', { phase, frameId, seconds, arrived });
      },
      onDragStart() {
        hoverFx.cancelSweep();
        events.emit('drag', undefined);
      },
      onTap(e, pressedAt) {
        if (!prepared) return;
        const result = picker.pick(e.clientX, e.clientY);
        if (!result) return;
        picker.setHovered(result.propId, result);
        const open = result.propId === activeProp;
        callModule(result.propId, (m) => m.pointer({ ...pointerEvent('click', result.propId, result, 'pointer', e), pressedAt }));
        // a press on the prop that is already open is for the prop (the timer's button), not a new choice
        if (!open) select(result.propId);
      },
      onPointerMove(e) {
        picker.pointerMove(e.clientX, e.clientY);
      },
      onPointerLeave() {
        picker.pointerLeave();
      },
    },
    signal,
    cameras,
  );
  rig.setFrameResolver((id) => {
    if (computedFrames.has(id)) return computedFrames.get(id) ?? null;
    if (!prepared) return null;
    const propId = Object.keys(manifest).find((p) => frameIdFor(p, manifest) === id) ?? id;
    const meshes = prepared.props.get(propId)?.meshes;
    let frame: CameraFrame | null = null;
    if (meshes?.length) {
      const box = new Box3();
      for (const m of meshes) box.expandByObject(m);
      frame = frameAround(box, new Vector3(...cameras.home.position));
    }
    computedFrames.set(id, frame);
    return frame;
  });

  // --- flight paths (T-606): bend a move around furniture when the straight line is not clear ---
  const isFree: FreeTest = (x, y, z, r) => occupancy!.isFree(x, y, z, r);
  /** Open air to bend toward: the middle of the home view at standing height, then nearer the home camera. */
  function safePoints(): V3[] {
    const { position: p, target: t } = cameras.home;
    const at = (k: number, minY: number): V3 => [p[0] + (t[0] - p[0]) * k, Math.max(minY, p[1] + (t[1] - p[1]) * k), p[2] + (t[2] - p[2]) * k];
    return [at(0.42, 1.45), at(0.2, 1.5), [p[0], p[1], p[2]]];
  }
  const plan = (a: V3, b: V3): PathPlan => planPath(a, b, safePoints(), occupancy ? isFree : null);
  rig.setPathPlanner((a, b) => (occupancy ? plan(a, b).control : null));

  // --- quality and size ---------------------------------------------------------
  /** Canvas size in CSS pixels, as of the last applySize(). */
  const view = { w: 1, h: 1 };
  const quality = new QualityGovernor(
    opts.quality ?? readStoredTier(),
    () => {
      applySize();
      emitQuality();
    },
    (cap) => cappedPixelRatio(view.w, view.h, cap),
  );
  /** Real seconds for the quality governor; the engine clock is clamped per frame. */
  const realSeconds = () => performance.now() / 1000;

  function applySize(): void {
    const rect = container.getBoundingClientRect();
    const w = Math.max(1, rect.width || window.innerWidth);
    const h = Math.max(1, rect.height || window.innerHeight);
    view.w = w;
    view.h = h;
    const s = quality.settings();
    const pr = cappedPixelRatio(w, h, s.cap);
    rr.setSamples(s.samples);
    rr.setSize(w, h, pr);
    // SMAA whenever the canvas renders below one pixel per CSS pixel (look pass 3), whichever tier
    // or step set it; and on Auto's MSAA-off step at pixel ratio 1 (engine pass 5: the governor now
    // takes that step on DPR-1 screens before going below 1), so Auto never renders without AA
    rr.setSmaa(pr < 0.999 || (s.tier === 'auto' && s.samples === 0));
    // lowest tier: less grain, no halation taps
    rr.setGradeLow(s.tier === 'smooth' || pr < 0.999);
    rig.setAspect(w / h);
  }

  function emitQuality(): void {
    const s = quality.settings();
    events.emit('quality', { tier: s.tier, cap: s.cap, pixelRatio: rr.stats().pixelRatio, samples: s.samples });
  }

  applySize();
  const resizeObserver = new ResizeObserver(() => {
    applySize();
    quality.hold(realSeconds(), 0.5);
  });
  resizeObserver.observe(container);
  window.addEventListener('resize', () => applySize(), { signal }); // DPR changes (zoom)

  // --- modules --------------------------------------------------------------------
  const failedModules = new Set<string>();
  function callModule(propId: string, fn: (m: PropModule) => void): void {
    const m = modules.get(propId);
    if (!m) return;
    try {
      fn(m);
    } catch (err) {
      if (!failedModules.has(propId)) {
        failedModules.add(propId);
        console.error(`[room] prop module "${propId}" threw; it is disabled`, err);
      }
      modules.delete(propId);
      try {
        m.dispose();
      } catch {
        /* already broken */
      }
    }
  }

  function registerScreen(propId: string, screenId: string, texture: Texture, intensity = 1): () => void {
    const meshes = (prepared?.screens.get(screenId) ?? []).filter((m) => resolvePropId(m) === propId);
    if (!meshes.length) {
      console.warn(`[room] prop "${propId}" has no mesh with screen "${screenId}"`);
      return () => undefined;
    }
    const mat = new MeshBasicMaterial({ map: texture, color: new Color(intensity, intensity, intensity) });
    mat.name = `screen:${screenId}`;
    hoverFx.patch(mat, propId);
    const originals = meshes.map((m) => m.material);
    for (const m of meshes) m.material = mat;
    let done = false;
    return () => {
      if (done) return;
      done = true;
      meshes.forEach((m, i) => (m.material = originals[i]!));
      mat.dispose();
    };
  }

  // --- sound (src/room/engine/audio.ts): nothing is created until the entry click -------------
  const propSpots = new Map<string, [number, number, number]>();
  const audioBox = new Box3();
  const audioV = new Vector3();
  const audio = new RoomAudio({
    events,
    locate(propId) {
      let p = propSpots.get(propId);
      if (!p) {
        const own = prepared?.props.get(propId);
        if (!own?.nodes.length) return null;
        audioBox.makeEmpty();
        for (const n of own.nodes) audioBox.expandByObject(n);
        if (audioBox.isEmpty()) return null;
        audioBox.getCenter(audioV);
        p = [audioV.x, audioV.y, audioV.z];
        propSpots.set(propId, p);
      }
      return p;
    },
    listener() {
      const e = camera.matrixWorld.elements;
      return { position: [camera.position.x, camera.position.y, camera.position.z], right: [e[0]!, e[1]!, e[2]!] };
    },
  });
  frameListeners.add(() => audio.update());
  function audioHook(propId: string): PropContext['audio'] {
    return {
      get unlocked() {
        return audio.running;
      },
      play: (name, o) => events.emit('cue', { name, propId, volume: o?.volume, delay: o?.delay }),
      stop: () => undefined,
    };
  }

  function makeContext(propId: string, room: PreparedRoom): PropContext {
    const own = room.props.get(propId)!;
    const screens = [...room.screens.entries()]
      .filter(([, ms]) => ms.some((m) => resolvePropId(m) === propId))
      .map(([id]) => id);
    return {
      id: propId,
      entry: manifest[propId] ?? null,
      nodes: own.nodes,
      meshes: own.meshes,
      screens,
      events,
      camera: {
        flyTo: (frameId) => rig.flyTo(frameId),
        home: () => goHome(),
        get frameId() {
          return rig.frameId;
        },
      },
      audio: audioHook(propId),
      reducedMotion,
      registerScreen: (screenId, texture, o) => registerScreen(propId, screenId, texture, o?.intensity ?? 1),
      setLightState: (state) => lightMaps.setState(state),
      preloadLightState,
      lightState: () => ({ state: lightMaps.state, mix: lightMaps.mix.value }),
      scare: {
        get active() {
          return scare.active;
        },
        toggle: () => void (scare.active ? scare.end() : startScare()),
      },
    };
  }

  // --- selection and focus ------------------------------------------------------------
  const isPlace = (frameId: string) => frameId === HOME_FRAME || (ZONES as readonly string[]).includes(frameId);

  function setZone(zone: string | undefined): void {
    if (!zone || zone === zoneNow) return;
    zoneNow = zone;
    events.emit('zone', { zone });
  }

  /** Before a prop opens: note the place the visitor is in (or is heading to), to come back to. */
  function rememberPlace(): void {
    const rest = rig.restPose();
    if (rest) {
      if (isPlace(rest.frameId)) place = rest;
    } else if (isPlace(rig.frameId)) {
      place = { frameId: rig.frameId, position: null };
    }
  }

  function closeActive(): void {
    if (!activeProp) return;
    const prev = activeProp;
    activeProp = null;
    callModule(prev, (m) => m.blur());
    if (bookshelf?.owns(prev)) bookshelf.close();
    events.emit('close', { propId: prev });
  }

  /**
   * A project book: it falls to the desk and opens (books.ts), the camera goes to where it lands,
   * and only then does the project open (`select`, which the sheet listens for).
   */
  function openBook(propId: string): void {
    if (!bookshelf || activeProp === propId) return;
    if (!activeProp) rememberPlace();
    const prev = activeProp;
    activeProp = propId;
    if (prev) {
      callModule(prev, (m) => m.blur());
      // whatever was open closes now (its sheet, or the other book going back to its slot)
      events.emit('close', { propId: prev });
    }
    const landing = bookshelf.open(propId, () => {
      if (!disposed && activeProp === propId) events.emit('select', propId);
    });
    if (!landing) return;
    computedFrames.set(frameIdFor(propId, manifest), bookFrame(landing));
    setZone(manifest[propId]?.zone);
    events.emit('frame', { frameId: frameIdFor(propId, manifest), propId });
    void rig.flyTo(frameIdFor(propId, manifest));
  }

  /** A view down onto a landed, open book from the room side, the book left of centre (the sheet is on the right). */
  function bookFrame(l: BookLanding): CameraFrame {
    const right = new Vector3().crossVectors(l.toRoom, new Vector3(0, 1, 0)).negate();
    const reach = Math.max(0.62, Math.max(l.width, l.depth) * 2.7);
    const target = l.centre.clone().addScaledVector(right, reach * 0.24);
    const position = target.clone().addScaledVector(l.toRoom, reach * 0.7).add(new Vector3(0, reach * 0.8, 0));
    return {
      position: position.toArray() as Vec3,
      target: target.toArray() as Vec3,
      fov: 40,
      limits: { azimuth: [-0.25, 0.25], polar: [-0.15, 0.2] },
    };
  }

  function focusProp(propId: string): void {
    if (activeProp !== propId) {
      if (!activeProp) rememberPlace();
      const prev = activeProp;
      activeProp = propId;
      if (prev) callModule(prev, (m) => m.blur());
      if (prev && bookshelf?.owns(prev)) bookshelf.close();
      callModule(propId, (m) => m.focus());
    }
    const frameId = frameIdFor(propId, manifest);
    setZone(manifest[propId]?.zone);
    events.emit('frame', { frameId, propId });
    void rig.flyTo(frameId);
  }

  function select(propId: string): void {
    if (disposed || !prepared?.props.has(propId)) return;
    hoverFx.cancelSweep();
    if (bookshelf?.owns(propId)) {
      openBook(propId);
      return;
    }
    events.emit('select', propId);
    if (propId === WINDOW_PROP) lookOutside();
    else if (fliesOnSelect(manifest[propId])) focusProp(propId);
  }

  // --- the TV's red event (scare.ts) -------------------------------------------------------------
  const bloomBase = rr.bloom.strength;
  const scare = new Scare({
    scene,
    camera,
    reducedMotion,
    setRed(k) {
      redNow = k;
      lightMaps.red.value = k;
      rr.setRed(k);
      // reflections and the lamp's bloom follow the room into red
      scene.environmentIntensity = ENV_INTENSITY * (1 - 0.75 * k);
      rr.bloom.strength = bloomBase * (1 + 0.8 * k);
    },
    cue: (name, volume) => events.emit('cue', { name, propId: 'tv', volume }),
    onChange: (active) => events.emit('scare', { active }),
  });

  /** Where the arm starts: `tv__reach_origin` if the set has it, else the middle of the TV screen quad. */
  function startScare(): boolean {
    const room = prepared;
    if (!room) return false;
    const screen = (room.screens.get('tv') ?? [])[0];
    const empty = room.root.getObjectByName('tv__reach_origin');
    if (!screen && !empty) return false;
    const origin = new Vector3();
    const forward = new Vector3(0, 0, 1);
    if (screen) {
      screen.geometry.boundingBox ?? screen.geometry.computeBoundingBox();
      screen.geometry.boundingBox!.getCenter(origin).applyMatrix4(screen.matrixWorld);
      const n = screen.geometry.getAttribute('normal');
      if (n) forward.fromBufferAttribute(n, 0).transformDirection(screen.matrixWorld);
      // out of the screen is toward the room
      if (forward.dot(new Vector3(...cameras.home.position).sub(origin)) < 0) forward.negate();
    }
    if (empty) {
      empty.getWorldPosition(origin);
      if (!screen) empty.getWorldDirection(forward);
    }
    scare.start(origin, forward);
    return true;
  }

  // --- the window (outside.ts) ---------------------------------------------------------------------
  const outside = new Outside({
    camera,
    reducedMotion,
    frame: () => cameras.frames[WINDOW_PROP] ?? null,
    backdrop() {
      let found: Mesh | null = null;
      prepared?.root.traverse((o) => {
        if (!found && (o as Mesh).isMesh && o.name === 'sky_backdrop') found = o as Mesh;
      });
      return found;
    },
    glass: () => prepared?.root.getObjectByName('window__glass') ?? prepared?.root.getObjectByName('window_glass') ?? null,
    emit(phase, seconds) {
      events.emit('outside', { phase, seconds });
      if (phase === 'arrived') {
        // the sky hold covers the canvas: stop drawing the room under it
        loopHeld = true;
        stop();
      } else if (phase === 'inside') {
        canvas.style.pointerEvents = '';
      }
    },
  });

  function lookOutside(): boolean {
    if (disposed || !prepared || source !== 'glb' || outside.driving) return false;
    closeActive();
    picker.setHovered(null, null);
    if (!outside.go()) return false;
    canvas.style.pointerEvents = 'none';
    return true;
  }

  function comeInside(instant = false): boolean {
    if (!outside.driving) return false;
    loopHeld = false;
    if (instant) {
      outside.reset();
      canvas.style.pointerEvents = '';
      place = { frameId: HOME_FRAME, position: null };
      rig.jumpTo(HOME_FRAME);
      setZone(HOME_FRAME);
      events.emit('home', undefined);
    } else if (!outside.back()) {
      return false;
    }
    start();
    return true;
  }

  /** Fly to a place (home or a zone), closing whatever is open. */
  function goPlace(frameId: string, position: Vec3 | null = null): Promise<boolean> {
    // the flight starts first: closing the sheet hands keyboard focus back to the object list,
    // which looks at where the camera is going
    const flight = rig.flyTo(frameId, position ?? undefined);
    closeActive();
    setZone(frameId);
    if (frameId === HOME_FRAME) events.emit('home', undefined);
    return flight;
  }

  function goHome(): Promise<boolean> {
    place = { frameId: HOME_FRAME, position: null };
    return goPlace(HOME_FRAME);
  }

  function back(): Promise<boolean> {
    if (activeProp || !isPlace(rig.frameId)) return goPlace(place.frameId, place.position);
    return goHome();
  }

  // --- what a prop looks like from a frame: screen position, visibility --------------------
  const propShapes = new Map<string, { box: Box3; samples: Vector3[] } | null>();
  function propShape(propId: string): { box: Box3; samples: Vector3[] } | null {
    if (propShapes.has(propId)) return propShapes.get(propId) ?? null;
    const meshes = prepared?.props.get(propId)?.meshes ?? [];
    let shape: { box: Box3; samples: Vector3[] } | null = null;
    if (meshes.length) {
      const box = new Box3();
      // each mesh's own geometry, not its children (a prop module may hang helpers under it)
      const parts = meshes
        .map((m) => {
          m.geometry.boundingBox ?? m.geometry.computeBoundingBox();
          return new Box3().copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
        })
        .filter((b) => !b.isEmpty());
      for (const b of parts) box.union(b);
      // the middle of the whole prop, then of its larger parts (a frame or a hoop has an empty middle)
      const size = (b: Box3) => b.getSize(new Vector3()).length();
      const samples = [box.getCenter(new Vector3()), ...parts.sort((a, b) => size(b) - size(a)).slice(0, 5).map((b) => b.getCenter(new Vector3()))];
      if (!box.isEmpty()) shape = { box, samples };
    }
    propShapes.set(propId, shape);
    return shape;
  }

  const probe = new PerspectiveCamera();
  const probeV = new Vector3();
  const probeNdc = new Vector2();
  const probeRay = new Raycaster();
  function aimProbe(frame: CameraFrame, aspect: number): void {
    probe.near = camera.near;
    probe.far = camera.far;
    probe.aspect = aspect;
    probe.fov = effectiveFov(frame.fov, aspect);
    probe.position.set(...frame.position);
    probe.lookAt(...frame.target);
    probe.updateProjectionMatrix();
    probe.updateMatrixWorld(true);
  }

  /** Where in a prop's screen box visibility is probed: the middle, then a ring, then the corners' insides. */
  const VISIBILITY_GRID: ReadonlyArray<[number, number]> = [
    [0.5, 0.5],
    [0.3, 0.5],
    [0.7, 0.5],
    [0.5, 0.3],
    [0.5, 0.7],
    [0.3, 0.3],
    [0.7, 0.3],
    [0.3, 0.7],
    [0.7, 0.7],
    [0.15, 0.5],
    [0.85, 0.5],
    [0.5, 0.15],
    [0.5, 0.85],
  ];
  const seen = new Map<string, boolean>();
  /** Can the prop be seen (on screen, clear of the chrome, not hidden) from the frame's own pose? */
  function visibleFrom(frameId: string, propId: string): boolean {
    const key = `${frameId}|${propId}|${Math.round(camera.aspect * 20)}`;
    const known = seen.get(key);
    if (known !== undefined) return known;
    const frame = rig.getFrame(frameId);
    const shape = propShape(propId);
    let ok = false;
    if (frame && shape) {
      aimProbe(frame, camera.aspect);
      // the prop's box on that frame's screen, then a coarse grid of rays inside it, middle first
      // (a hoop, a row of books with a gap, a mug half behind the lamp: the middle alone can miss)
      const { min, max } = shape.box;
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      let behind = false;
      for (let i = 0; i < 8; i++) {
        probeV.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).project(probe);
        if (probeV.z > 1) behind = true;
        x0 = Math.min(x0, probeV.x);
        x1 = Math.max(x1, probeV.x);
        y0 = Math.min(y0, probeV.y);
        y1 = Math.max(y1, probeV.y);
      }
      // the part of it on screen and clear of the top bar and the foot
      x0 = Math.max(x0, -0.9);
      x1 = Math.min(x1, 0.9);
      y0 = Math.max(y0, -0.86);
      y1 = Math.min(y1, 0.8);
      if (!behind && x1 > x0 && y1 > y0) {
        const own = prepared?.props.get(propId)?.meshes ?? [];
        const eye = probe.position;
        for (const [u, v] of VISIBILITY_GRID) {
          const nx = x0 + (x1 - x0) * u;
          const ny = y0 + (y1 - y0) * v;
          // does the ray meet the prop at all (a few small meshes: cheap)?
          probeNdc.set(nx, ny);
          probeRay.setFromCamera(probeNdc, probe);
          const hit = probeRay.intersectObjects(own, false)[0];
          if (!hit) continue;
          // nothing in the voxel picture up to just short of it: seen. Otherwise ask the exact
          // picker (every mesh in the room, a few milliseconds), which also knows glass from walls
          const p = hit.point;
          if (
            occupancy?.segmentFree(eye.x, eye.y, eye.z, p.x, p.y, p.z, 0.16) ||
            picker.pickNdc(nx, ny, probe)?.propId === propId
          ) {
            ok = true;
            break;
          }
        }
      }
    }
    seen.set(key, ok);
    return ok;
  }

  function screenBox(propId: string): { x0: number; y0: number; x1: number; y1: number } | null {
    const shape = propShape(propId);
    if (!shape) return null;
    const { min, max } = shape.box;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < 8; i++) {
      probeV.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(camera.matrixWorldInverse);
      if (probeV.z > -camera.near) return null; // a corner behind the camera: no sensible box
      probeV.applyMatrix4(camera.projectionMatrix);
      const x = ((probeV.x + 1) / 2) * view.w;
      const y = ((1 - probeV.y) / 2) * view.h;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    return { x0, y0, x1, y1 };
  }

  // --- keyboard path (plan 4.5): Tab marks an object, Enter opens it, Escape steps back ------
  /**
   * Keyboard focus is on an object: show it. The camera stays put when the object can be seen
   * from where it is; otherwise it goes to the nearest view that shows it (the place the visitor
   * was in, home, the object's zone) and only then to the object's own close-up.
   */
  function reveal(propId: string): void {
    if (activeProp === propId) return;
    closeActive(); // tabbed away from an open prop
    const own = frameIdFor(propId, manifest);
    const here = rig.frameId;
    if (here === own) return;
    const zone = manifest[propId]?.zone;
    const views = [isPlace(here) ? here : place.frameId, HOME_FRAME, ...(zone ? [zone] : [])];
    for (const frameId of new Set(views)) {
      if (!visibleFrom(frameId, propId)) continue;
      if (frameId !== here) {
        place = { frameId, position: null };
        void goPlace(frameId);
      }
      return;
    }
    setZone(zone);
    void rig.flyTo(own);
  }

  function keyFocus(propId: string | null): void {
    events.emit('focus', propId);
    if (!propId) {
      picker.setHovered(null, null);
      return;
    }
    hoverFx.cancelSweep();
    picker.setHovered(propId, null);
    reveal(propId);
  }

  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || !prepared || outside.driving) return;
      // the red event ends first; the next Escape steps back as usual
      if (scare.active) scare.end();
      else void back();
    },
    { signal },
  );

  // --- frame loop ----------------------------------------------------------------------------
  let raf = 0;
  let running = false;
  let last = -1;
  let readyFired = false;
  let awaitingFirstFrame = false;
  let renderFailed = false;
  let resolveFirstFrame: (ok: boolean) => void = () => undefined;
  const firstFrame = new Promise<boolean>((r) => (resolveFirstFrame = r));

  function start(): void {
    if (running || disposed || contextLost || document.hidden || renderFailed || loopHeld || loadHeld) return;
    running = true;
    last = -1;
    raf = requestAnimationFrame(tick);
  }

  function stop(): void {
    running = false;
    cancelAnimationFrame(raf);
  }

  function tick(now: number): void {
    if (!running) return;
    raf = requestAnimationFrame(tick);
    const frameMs = last < 0 ? 1000 / 60 : now - last;
    last = now;
    const dt = Math.min(frameMs / 1000, 0.1) * timeScale;
    elapsed += dt;
    const cpu0 = performance.now();

    // the window move owns the camera while it runs
    if (outside.driving) outside.update(dt);
    else rig.update(dt);
    bookshelf?.update(dt);
    scare.update(dt);
    if (rig.veil !== veilShown) {
      // reduced motion: a camera move is a fade out, a cut and a fade in
      veilShown = rig.veil;
      canvas.style.opacity = veilShown > 0 ? String(1 - veilShown) : '';
    }
    picker.update(elapsed, rig.flying || rig.dragging);
    hoverFx.update(dt);
    // wall clock, not the clamped dt: the cross-fade takes the same time at any frame rate
    lightMaps.update(now);
    updateEnv();
    updateGlow();
    ambient?.update(dt);
    for (const id of [...modules.keys()]) callModule(id, (m) => m.frame(dt));
    try {
      rr.render(dt);
    } catch (err) {
      renderFailed = true;
      stop();
      console.error('[room] render failed; frame loop stopped', err);
      events.emit('error', { message: 'render failed', error: err });
      // a failure on the very first frame must still settle `ready`
      awaitingFirstFrame = false;
      resolveFirstFrame(false);
      return;
    }
    const cpuMs = performance.now() - cpu0;

    if (awaitingFirstFrame) {
      awaitingFirstFrame = false;
      readyFired = true;
      progress('first-frame', 1, 1, 'items', true);
      quality.hold(realSeconds(), 2);
      events.emit('ready', { source: source ?? 'placeholder', at: performance.now() });
      resolveFirstFrame(true);
      scheduleIdlePreload();
      scheduleClearance();
    } else if (readyFired) {
      // a light-state change decodes, uploads and filters textures and then cross-fades: its
      // frames say nothing about steady-state speed, so Auto neither samples nor steps meanwhile
      // (the same goes for a preload of the other state: hover, or the idle preload after load)
      quality.setFrozen(lightMaps.busy || preloads > 0, realSeconds());
      quality.sample(frameMs, realSeconds());
    }
    for (const cb of frameListeners) cb(frameMs, cpuMs);
  }

  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) stop();
      else {
        quality.hold(realSeconds(), 1);
        start();
      }
    },
    { signal },
  );

  canvas.addEventListener(
    'webglcontextlost',
    (e) => {
      e.preventDefault();
      contextLost = true;
      stop();
      events.emit('contextlost', undefined);
    },
    { signal },
  );
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      contextLost = false;
      contextRestored = true;
      applySize();
      quality.hold(realSeconds(), 2);
      events.emit('contextrestored', undefined);
      // the filtered environment lived in a render target of the lost context: three re-creates
      // it empty, so filter it again (the JPEG comes from the browser cache) before drawing
      for (const s of LIGHT_STATES) delete envTextures[s];
      for (const s of LIGHT_STATES) delete envLoads[s];
      envShown = null;
      pmrem = null;
      scene.environment = null;
      const want: LightState = lightMaps.mix.value > 0.5 ? 'off' : 'on';
      void loadEnv(want).then(() => {
        updateEnv();
        start();
      });
    },
    { signal },
  );

  // --- progress -------------------------------------------------------------------------------
  const stageFrac: Record<LoadStage, number> = { manifest: 0, glb: 0, lightmaps: 0, compile: 0, 'first-frame': 0 };
  function progress(stage: LoadStage, loaded: number, total: number | null, unit: 'bytes' | 'items', done = false): void {
    if (disposed) return;
    stageFrac[stage] = done ? 1 : total ? Math.min(1, loaded / total) : stageFrac[stage];
    let overall = 0;
    for (const k of Object.keys(stageFrac) as LoadStage[]) overall += stageFrac[k] * STAGE_WEIGHTS[k];
    events.emit('progress', { stage, loaded, total, unit, done, overall: Math.min(1, overall), at: performance.now() });
  }

  const aborted = new Promise<never>((_, reject) =>
    signal.addEventListener('abort', () => reject(new DOMException('Room disposed', 'AbortError')), { once: true }),
  );
  aborted.catch(() => undefined);

  // --- load ------------------------------------------------------------------------------------
  async function load(): Promise<boolean> {
    const forcePlaceholder = opts.debug === 'boxes';

    progress('manifest', 0, 2, 'items');
    const [camerasJson, bakeJson] = forcePlaceholder
      ? [null, null]
      : await Promise.all([fetchJSON(`${base}gl/cameras.json`, signal), fetchJSON(`${base}bake/manifest.json`, signal)]);
    progress('manifest', 2, 2, 'items', true);

    // the reflection environment and the sky photo travel with the room file, so both are on
    // the GPU before the programs compile (arriving later, each forced a synchronous recompile)
    const envOn = forcePlaceholder ? null : loadEnv('on');
    const sky = forcePlaceholder ? null : loadSkyBitmap();

    let root: Object3D | null = null;
    if (!forcePlaceholder) {
      for (const def of normalizeBakeManifest(bakeJson)) lightMaps.add(fileAtlas(def, `${base}bake/`));
      const atlasBytes = new Map<string, { loaded: number; total: number | null }>();
      const [glb] = await Promise.all([
        loadGLB(`${base}gl/room.glb`, { signal, onProgress: (l, t) => progress('glb', l, t, 'bytes') }),
        lightMaps.loadState('on', (id, loaded, total) => {
          atlasBytes.set(id, { loaded, total });
          let l = 0;
          let t: number | null = 0;
          for (const v of atlasBytes.values()) {
            l += v.loaded;
            t = t === null || v.total === null ? null : t + v.total;
          }
          progress('lightmaps', l, t, 'bytes');
        }),
      ]);
      root = glb;
      if (root) source = 'glb';
    }

    if (!root) {
      void sky?.then((b) => b?.close());
      // the grey-box room is a developer's stand-in: a visitor gets the text view instead
      if (!forcePlaceholder && !import.meta.env.DEV) throw new Error('the room file is missing');
      if (!forcePlaceholder) console.info('[room] no public/room/gl/room.glb yet; using the placeholder scene');
      lightMaps.dispose();
      lightMaps = new LightMaps(signal, lightHooks);
      const ph = buildPlaceholder();
      root = ph.root;
      source = 'placeholder';
      cameras = ph.cameras;
      for (const a of ph.atlases) lightMaps.add(a);
      progress('glb', 0, 0, 'bytes', true);
      progress('lightmaps', 0, ph.atlases.length, 'items');
      await lightMaps.loadState('on');
    } else {
      cameras = normalizeCameras(camerasJson) ?? cameras;
    }
    progress('lightmaps', 1, 1, 'items', true);

    if (disposed) {
      disposeObject3D(root);
      void sky?.then((b) => b?.close());
      return false;
    }

    // direction 2: each project book is its own prop, and the window glass can be chosen
    if (import.meta.env.DEV && source === 'glb' && !tagBooks(root).length && new URLSearchParams(location.search).get('devbooks') === '1') {
      addDevBooks(root);
    }
    tagBooks(root);
    tagWindow(root);
    prepared = prepareRoom(root, {
      lightMaps,
      hover: hoverFx,
      liveMaterial: (name, m) => liveGlass(m) ?? lampGlow(name),
    });
    const room = prepared;
    glowMaterials.length = 0;
    for (const mesh of room.live) {
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (m.name === GLOW_MATERIAL) glowMaterials.push(m as MeshBasicMaterial);
      }
    }
    const maxAniso = Math.min(MAP_ANISOTROPY, rr.renderer.capabilities.getMaxAnisotropy());
    room.root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const map = (m as MeshStandardMaterial).map;
        if (map && map.anisotropy !== maxAniso) {
          map.anisotropy = maxAniso;
          map.needsUpdate = true;
        }
      }
    });
    if (room.stats.atlasMissing.length) {
      console.warn(`[room] light maps missing for atlas: ${room.stats.atlasMissing.join(', ')}`);
    }
    if (room.stats.plainLit) {
      console.warn(`[room] ${room.stats.plainLit} meshes have no light map and are lit plainly`);
    }
    if (source === 'glb' && room.stats.lightMapped === 0 && room.stats.plainLit === 0) {
      // A glb without its bake would render black (no live lights by contract); light it plainly.
      console.warn('[room] no light maps attached; adding a fallback hemisphere light');
      scene.add(new HemisphereLight(new Color('#c9d4ff'), new Color('#2a1e18'), 1.2));
    }
    scene.add(room.root);
    bookshelf = new Bookshelf({
      root: room.root,
      reducedMotion,
      roomPoint: new Vector3(...(normalizeCameras(camerasJson) ?? cameras).home.position),
      cue: (name, propId, volume) => events.emit('cue', { name, propId, volume }),
    });
    if (!bookshelf.size) bookshelf = null;

    if (source === 'glb' && !normalizeCameras(camerasJson)) {
      cameras = { home: defaultHomeFor(room.bounds), frames: {} };
    }
    rig.setCameras(cameras);
    computedFrames.clear();
    rig.jumpTo(HOME_FRAME);
    picker.setTargets(room.pickables, room.occluders);

    for (const propId of room.props.keys()) {
      const def = propDefinitionFor(propId);
      if (!def) continue;
      try {
        modules.set(propId, def.create(makeContext(propId, room)));
      } catch (err) {
        console.error(`[room] prop module "${propId}" failed to create`, err);
      }
    }
    for (const id of [...modules.keys()]) callModule(id, (m) => m.mount());
    ambient = createAmbient(room.live, reducedMotion);

    // Tab order: a sweep across the home picture, left to right (focus-order.ts)
    propShapes.clear();
    seen.clear();
    aimProbe(cameras.home, 16 / 9);
    focusItems = [];
    for (const [id, entry] of Object.entries(manifest)) {
      const shape = entry.kind === 'none' ? null : propShape(id);
      if (!shape) continue;
      probeV.copy(shape.samples[0]!).project(probe);
      // what the home picture does not show (Luca's corner) comes after everything it does
      const inView = Math.abs(probeV.x) < 1 && Math.abs(probeV.y) < 1 && probeV.z < 1;
      focusItems.push({ id, zone: inView ? 'room' : 'beyond', x: (probeV.x + 1) / 2, y: (1 - probeV.y) / 2 });
    }
    focusItems = focusOrder(focusItems, ['room', 'beyond'], 1, 0.06);
    // the books are one row read in shelf order (lib/projects.ts), wherever the sweep met the first
    const bookItems = focusItems.filter((i) => bookshelf?.owns(i.id));
    if (bookItems.length > 1) {
      const at = focusItems.findIndex((i) => bookshelf?.owns(i.id));
      const rank = new Map(Object.keys(manifest).map((id, n) => [id, n] as const));
      bookItems.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
      focusItems = focusItems.filter((i) => !bookshelf?.owns(i.id));
      focusItems.splice(at, 0, ...bookItems);
    }
    keyNav = mountKeyboardList(container, manifest, focusItems.map((i) => i.id), {
      focus: (id) => keyFocus(id),
      blur: () => keyFocus(null),
      select(id, e) {
        callModule(id, (m) => m.pointer(pointerEvent('click', id, null, 'keyboard', e)));
        select(id);
      },
    }, signal);

    if (source === 'glb') {
      const [, skyBitmap] = await Promise.race([Promise.all([envOn, sky]), aborted]);
      if (skyBitmap) applySkyBackdrop(room.root, skyBitmap);
      updateEnv();
    }

    progress('compile', 0, 1, 'items');
    // Compile for the composer's target, and wait for the programs to link before the first draw
    // (the loop is held meanwhile: a frame drawn now would link every program synchronously).
    // Our own poll, not compileAsync: that one cannot be cancelled and throws after a dispose.
    const compiling = rr.compile(scene, camera);
    if (rr.renderer.extensions.has('KHR_parallel_shader_compile')) {
      const giveUp = performance.now() + 15000;
      while (!disposed && !contextLost && performance.now() < giveUp) {
        for (const m of compiling) if (rr.programReady(m)) compiling.delete(m);
        if (!compiling.size) break;
        await new Promise((r) => setTimeout(r, 10));
      }
    }
    if (disposed) return false;
    progress('compile', 1, 1, 'items', true);

    awaitingFirstFrame = true;
    loadHeld = false;
    start();
    return firstFrame;
  }

  /** preloadLightState() calls still decoding, uploading or filtering (Auto is frozen meanwhile). */
  let preloads = 0;
  function preloadLightState(state: LightState): Promise<void> {
    preloads += 1;
    return Promise.all([lightMaps.loadState(state), loadEnv(state)])
      .then(() => undefined)
      .finally(() => {
        preloads -= 1;
      });
  }

  /**
   * Engine pass 6 (look-5 review: the lamp fade). The lamp starts on and the off state is lazy, so
   * the first switch-off had to fetch and decode three 2048 px light maps, upload them and
   * PMREM-filter the off environment before its fade could start: about 0.75 s on an integrated
   * GPU with the files on localhost, more over a network. Hovering the lamp preloads, but touch and
   * keyboard visitors never hover. So the off state is now preloaded once the room is on screen,
   * in idle time; a toggle that comes earlier just waits on the same (deduplicated) loads.
   */
  const IDLE_PRELOAD_DELAY_MS = 1200;
  function scheduleIdlePreload(): void {
    if (opts.idlePreload === false) return;
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType ?? '')) return;
    const run = () => {
      if (disposed || contextLost) return;
      preloadLightState('off').catch((err: unknown) => {
        if (!isAbortError(err)) console.warn('[room] idle preload of the off state failed', err);
      });
    };
    const timer = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 2000 });
      else run();
    }, IDLE_PRELOAD_DELAY_MS);
    signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true });
  }

  /** The voxel picture flights are planned in, built in idle slices once the room is on screen. */
  function scheduleClearance(): void {
    const room = prepared;
    if (!room || source !== 'glb') return;
    void buildOccupancy(room.root, signal).then((grid) => {
      if (!disposed && prepared === room) occupancy = grid;
    });
  }

  // --- reflection environment per light state ---------------------------------------------
  const envTextures: Partial<Record<LightState, Texture>> = {};
  /** One load per state; resolves when its PMREM texture is ready (or the load failed). */
  const envLoads: Partial<Record<LightState, Promise<void>>> = {};
  let envShown: LightState | null = null;
  let pmrem: PMREMGenerator | null = null;

  function loadEnv(state: LightState): Promise<void> {
    if (source === 'placeholder' || disposed) return Promise.resolve();
    const existing = envLoads[state];
    if (existing) return existing;
    const load = (async () => {
      try {
        const url = `${base}tex/env.${state}.jpg`;
        const got = await fetchBytes(url, { signal });
        if (!got || disposed) return;
        const bitmap = await createImageBitmap(new Blob([got.buffer], { type: mimeFromUrl(url) }), { imageOrientation: 'flipY' });
        if (disposed) {
          bitmap.close();
          return;
        }
        const tex = new Texture(bitmap);
        tex.flipY = false; // flipped at decode, as TextureLoader's flipY would
        tex.mapping = EquirectangularReflectionMapping;
        tex.colorSpace = SRGBColorSpace;
        tex.needsUpdate = true;
        pmrem ??= new PMREMGenerator(rr.renderer);
        envTextures[state] = pmrem.fromEquirectangular(tex).texture;
        tex.dispose();
        bitmap.close();
      } catch (err) {
        if (!isAbortError(err)) console.warn(`[room] environment ${state} failed`, err);
      }
    })();
    envLoads[state] = load;
    return load;
  }

  /** Called every frame: the lamp glow follows the light-map cross-fade (mix 0 = on, 1 = off). */
  function updateGlow(): void {
    const k = 1 - lightMaps.mix.value;
    for (const m of glowMaterials) {
      if (m.opacity === k) continue;
      m.opacity = k;
      m.visible = k > 0.002;
    }
  }

  /** Called every frame: the environment follows the light state (switches mid cross-fade). */
  function updateEnv(): void {
    if (source !== 'glb') return;
    const want: LightState = lightMaps.mix.value > 0.5 ? 'off' : 'on';
    if (want === envShown) return;
    const tex = envTextures[want];
    if (!tex) {
      void loadEnv(want);
      return;
    }
    scene.environment = tex;
    scene.environmentIntensity = ENV_INTENSITY * (1 - 0.75 * redNow);
    envShown = want;
  }

  async function loadSkyBitmap(): Promise<ImageBitmap | null> {
    try {
      const url = `${base}tex/sky.jpg`;
      const got = await fetchBytes(url, { signal });
      if (!got || disposed) return null;
      const bitmap = await createImageBitmap(new Blob([got.buffer], { type: mimeFromUrl(url) }));
      if (disposed) {
        bitmap.close();
        return null;
      }
      return bitmap;
    } catch (err) {
      if (!isAbortError(err)) console.warn('[room] sky backdrop failed', err);
      return null;
    }
  }

  function applySkyBackdrop(root: Object3D, bitmap: ImageBitmap): void {
    const targets: Mesh[] = [];
    root.traverse((o) => {
      if (o.name === 'sky_backdrop' || o.userData?.name === 'sky_backdrop') {
        o.traverse((c) => {
          if ((c as Mesh).isMesh) targets.push(c as Mesh);
        });
      }
    });
    if (!targets.length) {
      bitmap.close();
      return;
    }
    // Brightness: the exported stand-in material's emissive strength (room.py SKY_STRENGTH), the
    // same factor the Cycles bake and still use, so browser and still agree.
    let strength = 1;
    const m0 = targets[0]!.material as MeshStandardMaterial;
    if (m0?.emissive) strength = Math.max(m0.emissive.r, m0.emissive.g, m0.emissive.b) * (m0.emissiveIntensity ?? 1) || 1;
    {
      const tex = new Texture(bitmap);
      tex.flipY = false;
      tex.colorSpace = SRGBColorSpace;
      // the backdrop runs past the photo (room.py): clamp to the edge, and skyFill softens what
      // lies outside 0..1 (it reads the photo's own mip chain, so mipmaps stay on)
      tex.wrapS = ClampToEdgeWrapping;
      tex.wrapT = ClampToEdgeWrapping;
      tex.generateMipmaps = true;
      tex.minFilter = LinearMipmapLinearFilter;
      tex.needsUpdate = true;
      tex.userData.bitmap = bitmap;
      const mat = new MeshBasicMaterial({ map: tex, color: new Color(strength, strength, strength) });
      mat.name = 'sky_backdrop';
      skyFill(mat, bitmap.width, bitmap.height);
      for (const m of targets) {
        (m.material as Material).dispose();
        m.material = mat;
      }
      // upload (and build the mip chain) now, not inside the first frame
      if (!contextLost) rr.renderer.initTexture(tex);
    }
  }

  start();
  // Deferred one microtask so listeners attached right after mountRoom() see every progress event.
  const ready = Promise.resolve().then(load).catch((err: unknown) => {
    if (disposed || isAbortError(err)) return false;
    console.error('[room] load failed', err);
    events.emit('error', { message: err instanceof Error ? err.message : String(err), error: err });
    return false;
  });

  // --- handle ------------------------------------------------------------------------------------
  function dispose(): void {
    if (disposed) return;
    disposed = true;
    ac.abort();
    stop();
    resolveFirstFrame(false);
    resizeObserver.disconnect();
    rig.dispose();
    scare.dispose();
    bookshelf?.dispose();
    audio.dispose();
    for (const m of modules.values()) {
      try {
        m.dispose();
      } catch (err) {
        console.error('[room] prop dispose failed', err);
      }
    }
    modules.clear();
    ambient?.dispose();
    keyNav?.remove();
    if (contextRestored) {
      // Disposing objects one by one would make three delete handles from the
      // lost context (INVALID_OPERATION warnings). forceContextLoss() in
      // rr.dispose() frees every GPU resource at once; only close the bitmaps.
      releaseBitmaps(scene);
      lightMaps.release();
    } else {
      lightMaps.dispose();
      disposeObject3D(scene);
      for (const t of Object.values(envTextures)) t?.dispose();
      pmrem?.dispose();
    }
    scene.environment = null;
    scene.clear();
    rr.dispose({ resources: !contextRestored });
    canvas.remove();
    frameListeners.clear();
    events.clear();
  }

  return {
    events,
    audio,
    canvas,
    ready,
    flyTo: (frameId) => (frameId === HOME_FRAME ? goHome() : rig.flyTo(frameId)),
    home: goHome,
    back,
    attract() {
      if (reducedMotion || !prepared || picker.hovered || activeProp || rig.frameId !== HOME_FRAME) return;
      // left to right across the home picture in about a second and a half
      hoverFx.sweep(focusItems.filter((i) => i.x > 0 && i.x < 1).map((i) => ({ id: i.id, at: i.x * 1.5 })));
    },
    screenBox,
    flyToZone(zone) {
      if (zone === 'home') return goHome();
      if (rig.getFrame(zone)) {
        place = { frameId: zone, position: null };
        return goPlace(zone);
      }
      const first = Object.entries(manifest).find(([id, e]) => e.zone === zone && prepared?.props.has(id));
      if (first) {
        focusProp(first[0]);
        return Promise.resolve(true);
      }
      return goHome();
    },
    select,
    lookOutside,
    comeInside,
    scare: {
      get active() {
        return scare.active;
      },
      start: startScare,
      end: () => scare.end(),
    },
    setLightState: (state) => lightMaps.setState(state),
    preloadLightState,
    setQuality: (tier) => quality.setTier(tier),
    quality: () => {
      const s = quality.settings();
      return { tier: s.tier, cap: s.cap, pixelRatio: rr.stats().pixelRatio, samples: s.samples };
    },
    setExposure: (e) => rr.setExposure(e),
    stats() {
      const s = quality.settings();
      return {
        ...rr.stats(),
        source,
        meshesBefore: prepared?.stats.meshesBefore ?? 0,
        meshesAfter: prepared?.stats.meshesAfter ?? 0,
        merged: prepared?.stats.merged ?? 0,
        lightMapped: prepared?.stats.lightMapped ?? 0,
        tier: s.tier,
        cap: s.cap,
        samples: s.samples,
      };
    },
    onFrame(cb) {
      frameListeners.add(cb);
      return () => frameListeners.delete(cb);
    },
    debug: {
      scene,
      camera,
      renderer: rr.renderer,
      post: rr,
      prepared: () => prepared,
      bookshelf: () => bookshelf,
      scareState: () => ({ phase: scare.phase, red: scare.red, length: scare.length }),
      cameraState: () => ({
        frameId: rig.frameId,
        flying: rig.flying,
        position: camera.position.toArray(),
        frame: rig.getFrame(rig.frameId),
      }),
      setTimeScale(k) {
        timeScale = Math.min(4, Math.max(0, k));
      },
      focusOrder: () => focusItems.map((i) => i.id),
      visibleFrom,
      flightPlan(from, to) {
        const a = rig.getFrame(from);
        const b = rig.getFrame(to);
        return a && b ? plan(a.position, b.position) : null;
      },
      flightAudit() {
        if (!occupancy) return null;
        const ids = [HOME_FRAME, ...Object.keys(cameras.frames)];
        const blocked: Array<{ from: string; to: string; samples: number }> = [];
        let pairs = 0;
        let detours = 0;
        for (const from of ids) {
          for (const to of ids) {
            if (from === to) continue;
            const p = plan(rig.getFrame(from)!.position, rig.getFrame(to)!.position);
            pairs += 1;
            if (p.candidate > 0) detours += 1;
            if (p.blocked > 0) blocked.push({ from, to, samples: p.blocked });
          }
        }
        return { cells: occupancy.filled, pairs, detours, blocked };
      },
      loseContext: () => {
        loseExt?.loseContext();
        return !!loseExt;
      },
      restoreContext: () => {
        loseExt?.restoreContext();
        return !!loseExt;
      },
    },
    dispose,
  };
}
