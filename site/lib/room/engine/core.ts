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
  Plane,
  Raycaster,
  SRGBColorSpace,
  Texture,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Material,
  type Mesh,
  type MeshPhysicalMaterial,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from "three";
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from "three-mesh-bvh";
import { ZONES, fliesOnSelect, frameIdFor, manifest as defaultManifest, type Manifest, type Zone } from "../manifest";
import { registerAllProps } from "../props";
import { propDefinitionFor, type PropContext, type PropModule, type PropPointerEvent } from "../props/types";
import { RoomAudio } from "./audio";
import { Stepper } from "../sound/steps";
import { floorPlan } from "../sound/floor";
import { createAmbient, type Ambient } from "./ambient";
import { createVisuals, type VisualLevel, type Visuals } from "../visual";
import { Bookshelf, tagBooks } from "./books";
import { Reading } from "./reading";
import { TourNote } from "./tour-note";
import {
  HOME_FRAME,
  defaultHomeFor,
  effectiveFov,
  frameAround,
  normalizeCameras,
  type CameraFrame,
  type CamerasFile,
  type Vec3,
} from "./camera";
import { buildOccupancy } from "./clearance";
import { FALLBACK_COLLISION, normalizeCollision, type CollisionMap } from "./collision";
import { EventBus, type LoadStage, type RoomEventMap, type RoomEvents } from "./events";
import { planPath, type FreeTest, type Occupancy, type PathPlan, type V3 } from "./flight";
import { focusOrder, type FocusItem } from "./focus-order";
import { gradeEnabledFromUrl } from "./grade";
import {
  LIGHT_STATES,
  LightMaps,
  fileAtlas,
  normalizeBakeManifest,
  type LightMapsHooks,
  type LightState,
} from "./lightmap";
import {
  Lattice,
  clipSkyToWindow,
  dissolveWalls,
  latticeConfigFromUrl,
  openShell,
  shellFrom,
  type LatticeLevel,
} from "./lattice";
import { disposeObject3D, loadGLB, prepareRoom, releaseBitmaps, type PreparedRoom } from "./loader";
import { fetchBytes, fetchJSON, isAbortError, mimeFromUrl } from "./net";
import { Outside } from "./outside";
import { HoverFx, Picker, resolvePropId, type PickResult } from "./picking";
import { AUTO_STEPS, QualityGovernor, cappedPixelRatio, readStoredTier, type QualityTier } from "./quality";
import { RoomRenderer, type RenderStats } from "./renderer";
import { Scare } from "./scare";
import { TAPE_DECK_FRAME, TAPE_DECK_ID, addTapeDeck, loadTapeDeck } from "./tape-deck-load";
import { addShaderPatch } from "./shaderPatch";
import { WalkRig, type Rest } from "./walk";
import { createSkinController, type SkinController } from "../skins/runtime/controller";
import { skinForTape } from "../skins";
import type { MusicState } from "../sound/music";

/**
 * The room's engine, driven by React Three Fiber. Ported from the Vite build's engine.ts
 * (src/room/engine/engine.ts): same loading, light maps, materials, post chain, props, books,
 * TV event and window; what changed is who owns what.
 *
 *   - The WebGL renderer, the scene and the camera are R3F's (components/room/RoomScene.tsx). The
 *     post chain (renderer.ts) draws through them; R3F's own render is off (render priority).
 *   - There is no frame loop here: RoomScene's one useFrame calls tick(dt). tick() returns
 *     whether anything is still moving, and the scene keeps invalidating while it is; when the
 *     room is still it draws at the grain cadence only (`idleFps`).
 *   - The camera is WalkRig (walk.ts): free look, walking against collision.ts, flights to frames.
 *   - The overlay UI is React (components/room/*). It reads this object and its `events`.
 */

export interface CoreOptions {
  gl: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  /** The element the room fills (for sizes); the canvas is gl.domElement. */
  host: HTMLElement;
  manifest?: Manifest;
  /** Where public/room/ is served. */
  assetBase?: string;
  reducedMotion?: boolean;
  quality?: QualityTier;
  /** Ask the Canvas for a pixel ratio (R3F setDpr). */
  setPixelRatio(pr: number): void;
  /** Ask for a frame (R3F invalidate). */
  invalidate(): void;
}

export interface RoomStats extends RenderStats {
  meshesBefore: number;
  meshesAfter: number;
  merged: number;
  lightMapped: number;
  tier: QualityTier;
  cap: number;
  samples: number;
}

export interface RoomCore {
  readonly events: RoomEvents;
  readonly audio: RoomAudio;
  readonly reducedMotion: boolean;
  readonly ready: Promise<boolean>;
  /** Run per frame by RoomScene. Returns true while anything moves (keep drawing at full rate). */
  tick(dt: number): boolean;
  /** Frames per second while nothing moves (the grain cadence). */
  readonly idleFps: number;
  /** The pixel ratio the canvas should have now (the Canvas `dpr` prop follows it). */
  readonly pixelRatio: number;
  /** Canvas size in CSS pixels, from R3F's size. */
  setViewport(width: number, height: number): void;
  /** The room is (not) on screen: input does nothing while it is not. */
  setActive(active: boolean): void;
  /**
   * The visitor has come in (clicked through the loader). The lamp-off state and the other
   * not-yet-needed assets download only after this, in idle time.
   */
  entered(): void;
  home(): Promise<boolean>;
  back(): Promise<boolean>;
  flyToZone(zone: Zone): Promise<boolean>;
  select(propId: string): void;
  /** Reading in the room (reading.ts): what is open, its pages, and their place on screen. */
  readonly reading: Reading | null;
  /** A named frame (cameras.json, or a prop's computed one), sized for the canvas now. */
  frame(frameId: string): CameraFrame | null;
  /** The camera at a pose at once, nothing opened (the entrance starts in the dark from here). */
  placeAt(frame: CameraFrame): void;
  /**
   * Fly to a frame without opening anything (the entrance and the tour). Whatever is open closes.
   * `seconds` overrides the move's length; reduced motion still cuts.
   */
  show(frameId: string, seconds?: number, at?: { frame: CameraFrame; propId: string }): Promise<boolean>;
  /** The guided tour's card in the room (tour-note.ts); null until the room has loaded. */
  readonly tourNote: TourNote | null;
  attract(): void;
  screenBox(propId: string): { x0: number; y0: number; x1: number; y1: number } | null;
  /**
   * Where the camera rests: 'home' (untouched at the landing pose), 'walk' (standing somewhere else,
   * free-walking), a frame id (a zone or a prop), or null while a flight is in progress.
   */
  resting(): string | null;
  /** Object ids in Tab order (after ready). */
  focusOrder(): string[];
  keyFocus(propId: string | null): void;
  keySelect(propId: string, e: KeyboardEvent | MouseEvent): void;
  lookOutside(): boolean;
  comeInside(instant?: boolean): boolean;
  readonly outsideState: "room" | "going" | "out" | "returning";
  setQuality(tier: QualityTier): void;
  quality(): { tier: QualityTier; cap: number; pixelRatio: number; samples: number };
  stats(): RoomStats;
  /** After every drawn frame. */
  onFrame(cb: (frameMs: number, cpuMs: number) => void): () => void;
  /** Tooling (gated by the caller): camera state, scene, renderer, context loss. */
  readonly debug: {
    /** Tooling: the hand-off colour match by hand (renderer.ts setSkyMatch). */
    skyMatch(k: number, linear?: readonly number[], square?: readonly number[], offset?: readonly number[]): void;
    scene: Scene;
    camera: PerspectiveCamera;
    renderer: WebGLRenderer;
    prepared(): PreparedRoom | null;
    collision(): CollisionMap;
    rig: WalkRig;
    lattice(): Lattice | null;
    /** Dust, live specular, detail, camera life (lib/room/visual). */
    visuals(): Visuals | null;
    setTimeScale(k: number): void;
    /** The prop under a point of the window (client pixels), as a click there would pick it. */
    pickAt(x: number, y: number): string | null;
    loseContext(): boolean;
    restoreContext(): boolean;
  };
  dispose(): void;
}

/** Reflection environment (tex/env.<state>.jpg): physical scale. */
const ENV_INTENSITY = 1.0;
/** Anisotropic filtering for base-colour maps, capped. */
const MAP_ANISOTROPY = 8;
/** New grain pattern this often (grade.ts GRADE.grainFps): the cadence of a still room. */
const IDLE_FPS = 14;
/** After a click or key the loop keeps full rate this long (a prop's answer: a bounce, a rattle). */
const INPUT_AWAKE_MS = 2500;
/** Pointer moves keep it awake this long (hover easing, the label). */
const POINTER_AWAKE_MS = 400;
/** A new tape's skin starts spreading this long after the music changes to it (the switch fade). */
const SKIN_AFTER_TAPE_MS = 400;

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

/** Look pass 4: the lamp's glow skin, additive warm amber, faded with the light-map cross-fade. */
const GLOW_MATERIAL = "lamp_glow";
/** How much of its baked light the lamp shade keeps with the lamp off (the bake leaves it glowing). */
const SHADE_OFF_LEVEL = 0.3;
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

/** The sky backdrop: the photo clamped to its edge, and outside 0..1 a soft fill from its own mips. */
const SKY_FILL_GLSL = `#ifdef USE_MAP
	vec2 skyC = clamp( vMapUv, 0.0, 1.0 );
	vec4 sampledDiffuseColor = texture2D( map, skyC );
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
  const near = Math.max(0, levels - 5).toFixed(1);
  const far = Math.max(0, levels - 2).toFixed(1);
  const aspect = { value: width / Math.max(1, height) };
  addShaderPatch(material, {
    key: `skyfill:${near}:${far}`,
    apply(shader) {
      shader.uniforms.skyAspect = aspect;
      const fs = shader.fragmentShader;
      if (!fs.includes("#include <map_fragment>")) {
        console.warn("[room] sky fill: map_fragment not found; the backdrop clamps without the soft fill");
        return;
      }
      shader.fragmentShader =
        `#define SKY_LOD_NEAR ${near}\n#define SKY_LOD_FAR ${far}\nuniform float skyAspect;\n` +
        fs.replace("#include <map_fragment>", SKY_FILL_GLSL);
    },
  });
}

const WINDOW_PROP = "window";
const WINDOW_GLASS = /^window_+glass/;

/** The window pane answers to the `window` prop even in a set exported before the contract named it. */
function tagWindow(root: Object3D): void {
  let tagged = false;
  root.traverse((o) => {
    if (o.userData?.prop === WINDOW_PROP) tagged = true;
  });
  if (tagged) return;
  root.traverse((o) => {
    if (WINDOW_GLASS.test(o.name) && typeof o.userData.prop !== "string") o.userData.prop = WINDOW_PROP;
  });
}

/** Raycasts through these meshes walk a bounding-volume tree (three-mesh-bvh, the one drei ships). */
function addBvh(meshes: Iterable<Mesh>): void {
  for (const mesh of meshes) {
    const g = mesh.geometry as BufferGeometry & {
      boundsTree?: unknown;
      computeBoundsTree?: typeof computeBoundsTree;
      disposeBoundsTree?: typeof disposeBoundsTree;
    };
    if (!g?.attributes?.position || g.boundsTree) continue;
    g.computeBoundsTree = computeBoundsTree;
    g.disposeBoundsTree = disposeBoundsTree;
    try {
      g.computeBoundsTree({ setBoundingBox: true, maxLeafTris: 10 });
      mesh.raycast = acceleratedRaycast;
    } catch {
      /* a geometry the tree cannot take: plain raycast */
    }
  }
}

const STAGE_WEIGHTS: Record<LoadStage, number> = {
  manifest: 0.03,
  glb: 0.62,
  lightmaps: 0.2,
  compile: 0.1,
  "first-frame": 0.05,
};

const FALLBACK_CAMERAS: CamerasFile = { home: { position: [3, 1.6, -3], target: [1, 1, -1], fov: 50 }, frames: {} };

export function createRoomCore(opts: CoreOptions): RoomCore {
  registerAllProps();
  const { gl, scene, camera } = opts;
  const canvas = gl.domElement;
  const manifest = opts.manifest ?? defaultManifest;
  const base = opts.assetBase ?? "/room/";
  const ac = new AbortController();
  const { signal } = ac;
  const events: RoomEvents = new EventBus<RoomEventMap>();
  const reducedMotion =
    opts.reducedMotion ?? (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);

  let disposed = false;
  let active = true;
  let contextLost = false;
  let contextRestored = false;
  let elapsed = 0;
  let prepared: PreparedRoom | null = null;
  const glowMaterials: MeshBasicMaterial[] = [];
  /** The lamp shade's materials: their off-state light map still reads lit (see SHADE_OFF_LEVEL). */
  const shadeMaterials: MeshStandardMaterial[] = [];
  let cameras: CamerasFile = FALLBACK_CAMERAS;
  let collision: CollisionMap = FALLBACK_COLLISION;
  let activeProp: string | null = null;
  /** Where the visitor was before opening a prop: standing somewhere, or at a zone frame. */
  let place: Rest = { kind: "walk", pose: { position: [0, 0, 0], yaw: 0, pitch: 0, fov: 50 }, home: true };
  /** The last place the visitor stood (a zone's Back goes there). */
  let standing: Rest | null = null;
  let zoneNow: string = HOME_FRAME;
  let occupancy: Occupancy | null = null;
  let ambient: Ambient | null = null;
  /** Dust, live specular, detail, camera life (lib/room/visual); null until the room has loaded. */
  let visuals: Visuals | null = null;
  // footsteps from the sound (it emits `step` while walking): the head-bob lands a footfall on each
  (events as unknown as { on(type: "step", fn: () => void): () => void }).on("step", () => visuals?.step());
  let focusItems: FocusItem[] = [];
  let veilShown = 0;
  let timeScale = 1;
  let bookshelf: Bookshelf | null = null;
  /** Reading in the room: pages, paper, screens and cards (reading.ts); null until the room has loaded. */
  let reading: Reading | null = null;
  let tourNote: TourNote | null = null;
  let loopHeld = false;
  let loadHeld = true;
  /** Room skins (lib/room/skins): created after load; nothing is patched until a skin is asked for. */
  let skins: SkinController | null = null;
  /** New shader programs for a skin are linking: hold the loop (the canvas keeps its last frame). */
  let skinHold = false;
  let redNow = 0;
  let awakeUntil = 0;
  /** The lattice around and above the room (lattice.ts); null until the room has loaded. */
  let lattice: Lattice | null = null;
  const latticeConfig = latticeConfigFromUrl(typeof location === "undefined" ? "" : location.search);
  /** The window's glass in world space (the sky is clipped to it while the walls are open). */
  let windowRect: Box3 | null = null;
  const modules = new Map<string, PropModule>();
  const frameListeners = new Set<(frameMs: number, cpuMs: number) => void>();
  const computedFrames = new Map<string, CameraFrame | null>();

  const wake = (ms = INPUT_AWAKE_MS) => {
    awakeUntil = Math.max(awakeUntil, performance.now() + ms);
    opts.invalidate();
  };

  scene.name = "room";
  camera.near = 0.03;
  camera.far = 60;
  const rr = new RoomRenderer(gl, scene, camera, {
    grade: gradeEnabledFromUrl(typeof location === "undefined" ? "" : location.search),
    stillGrain: reducedMotion,
  });
  const loseExt = gl.getContext().getExtension("WEBGL_lose_context");

  // --- hover, picking, camera ---------------------------------------------------
  const hoverFx = new HoverFx();
  const lightHooks: LightMapsHooks = {
    onState: (state, phase) => {
      events.emit("lightstate", { state, phase });
      wake();
    },
    upload: (tex) => {
      if (!contextLost) gl.initTexture(tex);
    },
    prepare: (state) => loadEnv(state),
  };
  const lightMaps = new LightMaps(signal, lightHooks);

  const pointerEvent = (
    type: PropPointerEvent["type"],
    propId: string,
    hit: PickResult | null,
    source: PropPointerEvent["source"],
    originalEvent: PropPointerEvent["originalEvent"],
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
      if (hoverOwner && hoverOwner !== propId)
        callModule(hoverOwner, (m) => m.pointer(pointerEvent("leave", hoverOwner!, null, "pointer", null)));
      hoverOwner = propId;
      if (propId) hoverFx.cancelSweep();
      if (propId)
        callModule(propId, (m) => m.pointer(pointerEvent("enter", propId, hit, hit ? "pointer" : "keyboard", null)));
      hoverFx.set(propId);
      events.emit("hover", propId);
    },
    move(hit) {
      callModule(hit.propId, (m) => m.pointer(pointerEvent("move", hit.propId, hit, "pointer", null)));
    },
  });

  // floor taps: what the ray meets first (furniture or floor), else the floor plane
  const floorRay = new Raycaster();
  floorRay.firstHitOnly = true;
  const floorPlane = new Plane(new Vector3(0, 1, 0), 0);
  const floorNdc = new Vector2();
  const floorPoint = new Vector3();
  function floorTarget(clientX: number, clientY: number): { x: number; z: number } | null {
    if (!prepared) return null;
    const rect = canvas.getBoundingClientRect();
    floorNdc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    floorRay.setFromCamera(floorNdc, camera);
    const hit = floorRay.intersectObjects(prepared.occluders, false)[0];
    if (hit && hit.point.y < 2.2) return { x: hit.point.x, z: hit.point.z };
    if (floorRay.ray.direction.y < -0.02 && floorRay.ray.intersectPlane(floorPlane, floorPoint))
      return { x: floorPoint.x, z: floorPoint.z };
    return null;
  }

  const rig = new WalkRig(
    camera,
    canvas,
    {
      reducedMotion,
      onFlight(phase, frameId, seconds, arrived) {
        events.emit("flight", { phase, frameId, seconds, arrived });
        wake(200);
      },
      onDragStart() {
        hoverFx.cancelSweep();
        events.emit("drag", undefined);
      },
      onTap(e, pressedAt) {
        wake();
        if (!prepared || outside.driving) return;
        const result = picker.pick(e.clientX, e.clientY);
        if (result) {
          picker.setHovered(result.propId, result);
          const open = result.propId === activeProp;
          callModule(result.propId, (m) =>
            m.pointer({ ...pointerEvent("click", result.propId, result, "pointer", e), pressedAt }),
          );
          if (!open) select(result.propId);
          return;
        }
        // something open for reading, and a tap beside it: close it and step back
        if (activeProp && reading?.isOpen) {
          void back();
          return;
        }
        // nothing to pick: walk there
        const at = floorTarget(e.clientX, e.clientY);
        if (at) rig.walkTo(at.x, at.z);
      },
      onPointerMove(e) {
        picker.pointerMove(e.clientX, e.clientY);
        wake(POINTER_AWAKE_MS);
      },
      onPointerLeave() {
        picker.pointerLeave();
        wake(POINTER_AWAKE_MS);
      },
      onWalk() {
        // walking away from an open prop closes it
        closeActive();
        setZone(HOME_FRAME);
      },
      onInput: () => wake(),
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

  const isFree: FreeTest = (x, y, z, r) => occupancy!.isFree(x, y, z, r);
  function safePoints(): V3[] {
    const { position: p, target: t } = cameras.home;
    const at = (k: number, minY: number): V3 => [
      p[0] + (t[0] - p[0]) * k,
      Math.max(minY, p[1] + (t[1] - p[1]) * k),
      p[2] + (t[2] - p[2]) * k,
    ];
    return [at(0.42, 1.45), at(0.2, 1.5), [p[0], p[1], p[2]]];
  }
  const plan = (a: V3, b: V3): PathPlan => planPath(a, b, safePoints(), occupancy ? isFree : null);
  rig.setPathPlanner((a, b) => (occupancy ? plan(a, b).control : null));

  // --- quality and size -----------------------------------------------------------
  const view = { w: 1, h: 1 };
  const quality = new QualityGovernor(
    opts.quality ?? readStoredTier(),
    () => {
      applySize();
      emitQuality();
    },
    (cap) => cappedPixelRatio(view.w, view.h, cap),
  );
  const realSeconds = () => performance.now() / 1000;
  /** Auto drops one ladder step while the camera moves and climbs back once it rests. */
  let movingStep = false;
  let movingSince = -1;
  let pixelRatioNow = 1;
  let stillSince = -1;

  function stepDownCap(cap: number): number {
    const next = AUTO_STEPS.find((s) => s < cap - 1e-6);
    return next ?? cap;
  }

  function applySize(): void {
    const s = quality.settings();
    const cap = movingStep && s.tier === "auto" ? stepDownCap(s.cap) : s.cap;
    const pr = cappedPixelRatio(view.w, view.h, cap);
    rr.setSamples(s.samples);
    rr.setSize(view.w, view.h, pr);
    pixelRatioNow = pr;
    opts.setPixelRatio(pr);
    rr.setSmaa(pr < 0.999 || (s.tier === "auto" && s.samples === 0));
    rr.setGradeLow(s.tier === "smooth" || pr < 0.999);
    rig.setAspect(view.w / view.h);
    lattice?.setLevel(latticeLevel(s.tier, cap));
    visuals?.setLevel(visualLevel(s.tier, pr));
    opts.invalidate();
  }

  /** Quality -> visual level: Smooth low; Auto below pixel ratio 1 reduced; else full. */
  function visualLevel(tier: QualityTier, pr: number): VisualLevel {
    if (tier === "smooth") return "low";
    return tier === "auto" && pr < 0.999 ? "reduced" : "full";
  }

  /** Quality ladder -> lattice level: Full 2; Auto by its cap (1.25+ 2, 1 1, below 0); Smooth 0. */
  function latticeLevel(tier: QualityTier, cap: number): LatticeLevel {
    if (tier === "full") return 2;
    if (tier === "smooth") return 0;
    return cap >= 1.25 ? 2 : cap >= 0.999 ? 1 : 0;
  }

  // devicePixelRatio changes (zoom, another display) without a size change
  window.addEventListener("resize", () => applySize(), { signal });

  function emitQuality(): void {
    const s = quality.settings();
    events.emit("quality", { tier: s.tier, cap: s.cap, pixelRatio: rr.stats().pixelRatio, samples: s.samples });
  }

  // --- modules --------------------------------------------------------------------------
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

  // --- sound ---------------------------------------------------------------------------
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
    lightOn: () => lightMaps.state === "on",
    reducedMotion,
  });
  frameListeners.add(() => audio.update());
  // footsteps (sound/steps.ts): a `step` each time a foot lands while the visitor walks
  const stepper = new Stepper();
  let floorOf: object | null = null;
  frameListeners.add((frameMs) => {
    if (prepared && floorOf !== prepared.root) {
      floorOf = prepared.root;
      Object.assign(stepper, floorPlan(prepared.root, cameras));
    }
    const s = stepper.update(
      camera.position.x,
      camera.position.z,
      Math.min(0.1, frameMs / 1000),
      rig.walking && !rig.flying,
    );
    if (s) events.emit("step", s);
  });
  function audioHook(propId: string): PropContext["audio"] {
    return {
      get unlocked() {
        return audio.running;
      },
      play: (name, o) => events.emit("cue", { name, propId, volume: o?.volume, delay: o?.delay }),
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
        flyTo: (frameId) => rig.flyToFrame(frameId),
        home: () => goHome(),
        get frameId() {
          return rig.frameId;
        },
      },
      audio: audioHook(propId),
      music: audio.music,
      reducedMotion,
      registerScreen: (screenId, texture, o) => registerScreen(propId, screenId, texture, o?.intensity ?? 1),
      setLightState: (state) => {
        wake();
        return lightMaps.setState(state);
      },
      preloadLightState,
      lightState: () => ({ state: lightMaps.state, mix: lightMaps.mix.value }),
      scare: {
        get active() {
          return scare.active;
        },
        // first click arms the tape (a prompt), the second plays it; a click while it plays skips it
        toggle: () => void (scare.phase === "on" ? scare.end() : startScare()),
      },
    };
  }

  // --- selection --------------------------------------------------------------------------
  const isZone = (frameId: string) => (ZONES as readonly string[]).includes(frameId) && frameId !== HOME_FRAME;

  function setZone(zone: string | undefined): void {
    if (!zone || zone === zoneNow) return;
    zoneNow = zone;
    events.emit("zone", { zone });
  }

  /** Before a prop opens: note where the visitor is (or is heading), to come back to. */
  function rememberPlace(): void {
    const rest = rig.rest();
    if (rest.kind === "walk" || isZone(rest.frameId)) place = rest;
    if (rest.kind === "walk") standing = rest;
  }

  function closeActive(): void {
    if (!activeProp) return;
    const prev = activeProp;
    activeProp = null;
    callModule(prev, (m) => m.blur());
    if (reading?.isOpen) reading.close();
    else if (bookshelf?.owns(prev)) bookshelf.close();
    events.emit("close", { propId: prev });
    wake();
  }

  /** Where reading frames are framed for: the canvas now; narrow screens read from a sheet below. */
  const readView = () => ({ aspect: view.w / view.h, narrow: view.w < 760 || view.h < 480 });

  /**
   * Opens a prop for reading (reading.ts): a book comes off the shelf and opens, anything else
   * shows its words on itself or on a card beside it; the camera comes in square to the page.
   * False when it has nothing to read.
   */
  function openReading(propId: string): boolean {
    if (!reading || !reading.readable(propId)) return false;
    if (activeProp === propId && reading.isOpen) return true;
    if (!activeProp) rememberPlace();
    const prev = activeProp;
    activeProp = propId;
    const isBook = !!bookshelf?.owns(propId);
    if (prev && prev !== propId) {
      callModule(prev, (m) => m.blur());
      if (isBook) events.emit("close", { propId: prev });
    }
    if (!isBook) callModule(propId, (m) => m.focus());
    const frame = reading.open(propId, readView(), () => {
      if (isBook && !disposed && activeProp === propId) events.emit("select", propId);
    });
    if (!frame) return false;
    const frameId = `read:${propId}`;
    computedFrames.set(frameId, frame);
    setZone(manifest[propId]?.zone);
    events.emit("frame", { frameId, propId });
    void rig.flyToFrame(frameId);
    return true;
  }

  function focusProp(propId: string): void {
    if (activeProp !== propId) {
      if (!activeProp) rememberPlace();
      const prev = activeProp;
      activeProp = propId;
      if (prev) callModule(prev, (m) => m.blur());
      if (prev && reading?.isOpen) reading.close();
      else if (prev && bookshelf?.owns(prev)) bookshelf.close();
      callModule(propId, (m) => m.focus());
    }
    const frameId = frameIdFor(propId, manifest);
    setZone(manifest[propId]?.zone);
    events.emit("frame", { frameId, propId });
    void rig.flyToFrame(frameId);
  }

  function select(propId: string): void {
    if (disposed || !prepared?.props.has(propId)) return;
    hoverFx.cancelSweep();
    wake();
    if (bookshelf?.owns(propId)) {
      openReading(propId);
      return;
    }
    events.emit("select", propId);
    if (propId === WINDOW_PROP) lookOutside();
    else if (fliesOnSelect(manifest[propId]) && !openReading(propId)) focusProp(propId);
  }

  // --- the TV's red event ------------------------------------------------------------------
  const bloomBase = rr.bloom.strength;
  const scare = new Scare({
    scene,
    camera,
    reducedMotion,
    setRed(k) {
      redNow = k;
      lightMaps.red.value = k;
      rr.setRed(k);
      scene.environmentIntensity = ENV_INTENSITY * (1 - 0.75 * k);
      rr.bloom.strength = bloomBase * (1 + 0.8 * k);
    },
    cue: (name, volume) => events.emit("cue", { name, propId: "tv", volume }),
    onChange: (on) => {
      events.emit("scare", { active: on });
      wake();
    },
    // the tape (lib/room/horror): the renderer for the TV's camera, the light, the screen, the room, sound
    gl,
    host: canvas.parentElement,
    assetBase: base,
    setLight: (k) => rr.setExposure(exposureBase * k),
    screens: () => prepared?.screens.get("tv") ?? [],
    room: () => prepared?.root ?? null,
    audio: () => audio.horror(),
    // the tape's seat: closer to the TV, free to look round from (walk mode keeps the narrow view
    // until the visitor walks); null flies back to where they were
    seat: (frame, seconds) => {
      if (frame) {
        tapeSeatBack ??=
          rig.mode === "frame" && rig.frameId !== HOME_FRAME ? { frameId: rig.frameId } : { pose: rig.pose() };
        computedFrames.set(TAPE_SEAT, frame);
        void rig.flyToFrame(TAPE_SEAT, seconds).then((ok) => {
          if (ok && rig.frameId === TAPE_SEAT) {
            rig.mode = "walk";
            rig.frameId = "walk";
          }
        });
      } else if (tapeSeatBack) {
        const back = tapeSeatBack;
        tapeSeatBack = null;
        void ("frameId" in back ? rig.flyToFrame(back.frameId, seconds) : rig.flyToPose(back.pose));
      }
      wake();
    },
  });
  const TAPE_SEAT = "tv:tape-seat";
  let tapeSeatBack: { frameId: string } | { pose: ReturnType<typeof rig.pose> } | null = null;
  const exposureBase = gl.toneMappingExposure;

  function startScare(): boolean {
    const room = prepared;
    if (!room) return false;
    const screen = (room.screens.get("tv") ?? [])[0];
    const empty = room.root.getObjectByName("tv__reach_origin");
    if (!screen && !empty) return false;
    const origin = new Vector3();
    const forward = new Vector3(0, 0, 1);
    if (screen) {
      screen.geometry.boundingBox ?? screen.geometry.computeBoundingBox();
      screen.geometry.boundingBox!.getCenter(origin).applyMatrix4(screen.matrixWorld);
      const n = screen.geometry.getAttribute("normal");
      if (n) forward.fromBufferAttribute(n, 0).transformDirection(screen.matrixWorld);
      if (forward.dot(camera.position.clone().sub(origin)) < 0) forward.negate();
    }
    if (empty) {
      empty.getWorldPosition(origin);
      // tv__reach_origin: local +Z points out of the screen into the room (docs/contract.md)
      if (!screen) forward.set(0, 0, 1).transformDirection(empty.matrixWorld);
    }
    scare.start(origin, forward);
    wake();
    return true;
  }

  // --- the window ------------------------------------------------------------------------------
  const outside = new Outside({
    camera,
    reducedMotion,
    frame: () => cameras.frames[WINDOW_PROP] ?? null,
    backdrop() {
      let found: Mesh | null = null;
      prepared?.root.traverse((o) => {
        if (!found && (o as Mesh).isMesh && o.name === "sky_backdrop") found = o as Mesh;
      });
      return found;
    },
    glass: () =>
      prepared?.root.getObjectByName("window__glass") ?? prepared?.root.getObjectByName("window_glass") ?? null,
    skyMatch: (k) => rr.setSkyMatch(k),
    emit(phase, seconds) {
      events.emit("outside", { phase, seconds });
      if (phase === "arrived") {
        // the portfolio covers the canvas now: stop drawing the room under it
        loopHeld = true;
      } else if (phase === "inside") {
        canvas.style.pointerEvents = "";
        rig.enabled = active;
      }
      wake(200);
    },
  });

  function lookOutside(): boolean {
    if (disposed || !prepared || outside.driving) return false;
    closeActive();
    picker.setHovered(null, null);
    if (!outside.go()) return false;
    canvas.style.pointerEvents = "none";
    rig.enabled = false;
    wake();
    return true;
  }

  function comeInside(instant = false): boolean {
    if (!outside.driving) return false;
    loopHeld = false;
    if (instant) {
      outside.reset();
      canvas.style.pointerEvents = "";
      rig.jumpHome();
      setZone(HOME_FRAME);
      events.emit("home", undefined);
    } else if (!outside.back()) {
      return false;
    }
    wake();
    return true;
  }

  /** Fly to a rest (a standing pose or a zone), closing whatever is open. */
  function goRest(rest: Rest): Promise<boolean> {
    let flight: Promise<boolean>;
    if (rest.kind === "frame") flight = rig.flyToFrame(rest.frameId);
    else if (rest.home) flight = rig.flyToFrame(HOME_FRAME);
    else flight = rig.flyToPose(rest.pose);
    closeActive();
    const zone = rest.kind === "frame" ? rest.frameId : HOME_FRAME;
    setZone(zone);
    if (rest.kind === "walk" && rest.home) events.emit("home", undefined);
    wake();
    return flight;
  }

  function goHome(): Promise<boolean> {
    place = {
      kind: "walk",
      pose: { position: cameras.home.position, yaw: 0, pitch: 0, fov: cameras.home.fov },
      home: true,
    };
    return goRest(place);
  }

  /** One step out: an open prop back to where the visitor was; a zone back to where they stood. */
  function back(): Promise<boolean> {
    if (activeProp) return goRest(place);
    const rest = rig.rest();
    if (rest.kind === "frame") return standing ? goRest(standing) : goHome();
    return Promise.resolve(false);
  }

  // --- what a prop looks like from a pose ----------------------------------------------------
  const propShapes = new Map<string, { box: Box3; samples: Vector3[] } | null>();
  function propShape(propId: string): { box: Box3; samples: Vector3[] } | null {
    if (propShapes.has(propId)) return propShapes.get(propId) ?? null;
    const meshes = prepared?.props.get(propId)?.meshes ?? [];
    let shape: { box: Box3; samples: Vector3[] } | null = null;
    if (meshes.length) {
      const box = new Box3();
      const parts = meshes
        .map((m) => {
          m.geometry.boundingBox ?? m.geometry.computeBoundingBox();
          return new Box3().copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
        })
        .filter((b) => !b.isEmpty());
      for (const b of parts) box.union(b);
      const size = (b: Box3) => b.getSize(new Vector3()).length();
      const samples = [
        box.getCenter(new Vector3()),
        ...parts
          .sort((a, b) => size(b) - size(a))
          .slice(0, 5)
          .map((b) => b.getCenter(new Vector3())),
      ];
      if (!box.isEmpty()) shape = { box, samples };
    }
    propShapes.set(propId, shape);
    return shape;
  }

  const probe = new PerspectiveCamera();
  const probeV = new Vector3();
  const probeNdc = new Vector2();
  const probeRay = new Raycaster();
  probeRay.firstHitOnly = true;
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
  /** Can the prop be seen (on screen, clear of the chrome, not hidden) from this camera? */
  function visibleFromCamera(cam: PerspectiveCamera, propId: string): boolean {
    const shape = propShape(propId);
    if (!shape) return false;
    cam.updateMatrixWorld(true);
    const { min, max } = shape.box;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < 8; i++) {
      probeV.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).project(cam);
      if (probeV.z > 1) return false;
      x0 = Math.min(x0, probeV.x);
      x1 = Math.max(x1, probeV.x);
      y0 = Math.min(y0, probeV.y);
      y1 = Math.max(y1, probeV.y);
    }
    x0 = Math.max(x0, -0.9);
    x1 = Math.min(x1, 0.9);
    y0 = Math.max(y0, -0.86);
    y1 = Math.min(y1, 0.8);
    if (!(x1 > x0 && y1 > y0)) return false;
    const own = prepared?.props.get(propId)?.meshes ?? [];
    const eye = cam.position;
    for (const [u, v] of VISIBILITY_GRID) {
      const nx = x0 + (x1 - x0) * u;
      const ny = y0 + (y1 - y0) * v;
      probeNdc.set(nx, ny);
      probeRay.setFromCamera(probeNdc, cam);
      const hit = probeRay.intersectObjects(own as Mesh[], false)[0];
      if (!hit) continue;
      const p = hit.point;
      if (
        occupancy?.segmentFree(eye.x, eye.y, eye.z, p.x, p.y, p.z, 0.16) ||
        picker.pickNdc(nx, ny, cam)?.propId === propId
      )
        return true;
    }
    return false;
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
      probeV
        .set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z)
        .applyMatrix4(camera.matrixWorldInverse);
      if (probeV.z > -camera.near) return null;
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

  // --- keyboard path: Tab marks an object, Enter opens it, Escape steps back ------------------
  /** Keyboard focus on an object: show it. The camera stays when it can be seen from here. */
  function reveal(propId: string): void {
    if (activeProp === propId) return;
    closeActive();
    if (rig.flying) return;
    if (visibleFromCamera(camera, propId)) return;
    if (rig.rest().kind === "walk") standing = rig.rest();
    const zone = manifest[propId]?.zone;
    // a zone that shows it, else the object's own frame
    if (zone && zone !== HOME_FRAME && rig.getFrame(zone)) {
      aimProbe(rig.getFrame(zone)!, camera.aspect);
      if (visibleFromCamera(probe, propId)) {
        setZone(zone);
        void rig.flyToFrame(zone);
        return;
      }
    }
    setZone(zone);
    void rig.flyToFrame(frameIdFor(propId, manifest));
  }

  function keyFocus(propId: string | null): void {
    events.emit("focus", propId);
    wake();
    if (!propId) {
      picker.setHovered(null, null);
      return;
    }
    hoverFx.cancelSweep();
    picker.setHovered(propId, null);
    reveal(propId);
  }

  window.addEventListener(
    "keydown",
    (e) => {
      if (!active || e.key !== "Escape" || !prepared || outside.driving) return;
      if (scare.active) scare.end();
      else void back();
      wake();
    },
    { signal },
  );

  // --- the frame: called by RoomScene's useFrame --------------------------------------------
  let readyFired = false;
  let awaitingFirstFrame = false;
  let renderFailed = false;
  let lastTickAt = -1;
  let lastWasBusy = false;
  let resolveFirstFrame: (ok: boolean) => void = () => undefined;
  const firstFrame = new Promise<boolean>((r) => (resolveFirstFrame = r));

  function anythingMoving(): boolean {
    return (
      rig.busy ||
      rig.veil > 0 ||
      (outside.driving && outside.state !== "out") ||
      scare.active ||
      scare.phase !== "idle" ||
      lightMaps.busy ||
      (preloads > 0 && lightMaps.busy) ||
      hoverFx.animating ||
      // the lattice drifts: full rate while it is on screen, except at the landing view, where it is
      // only a strip along the top edge (latticeAtHome: LATTICE.homeFps)
      (lattice?.animating === true && !latticeAtHome()) ||
      (bookshelf?.moving ?? false) ||
      (reading?.moving ?? false) ||
      (skins?.animating ?? false) ||
      [...modules.values()].some((m) => m.animating === true) ||
      awaitingFirstFrame
    );
  }

  function latticeAtHome(): boolean {
    return rig.frameId === HOME_FRAME && !rig.flying;
  }

  function tick(delta: number): boolean {
    if (disposed || contextLost || renderFailed || loopHeld || loadHeld || skinHold) return false;
    const now = performance.now();
    const frameMs = lastTickAt < 0 ? 1000 / 60 : now - lastTickAt;
    lastTickAt = now;
    const dt = Math.min(delta, 0.1) * timeScale;
    elapsed += dt;
    const cpu0 = performance.now();

    if (outside.driving) outside.update(dt);
    else rig.update(dt);
    bookshelf?.update(dt);
    reading?.update(dt);
    scare.update(dt);
    if (rig.veil !== veilShown) {
      veilShown = rig.veil;
      canvas.style.opacity = veilShown > 0 ? String(1 - veilShown) : "";
    }
    picker.update(elapsed, rig.flying || rig.dragging);
    hoverFx.update(dt);
    lightMaps.update(now);
    skins?.update(now, dt);
    updateEnv();
    updateGlow();
    updateStateParts();
    ambient?.update(dt);
    visuals?.update(dt, {
      lampOn: 1 - lightMaps.mix.value,
      red: lightMaps.red.value,
      heightPx: view.h * pixelRatioNow,
      life: {
        free: !outside.driving && !rig.flying && rig.mode === "walk" && !activeProp && !(reading?.isOpen ?? false),
        moving: rig.busy || rig.dragging,
        walking: rig.walking,
      },
    });
    for (const id of [...modules.keys()]) callModule(id, (m) => m.frame(dt));
    lattice?.update(dt, camera, view.h * pixelRatioNow, 1 - lightMaps.mix.value);

    // Auto: one ladder step down while the camera moves, back up once it rests
    const moving = rig.flying || rig.dragging || rig.walking || outside.driving;
    const t = realSeconds();
    if (moving) {
      stillSince = -1;
      if (movingSince < 0) movingSince = t;
      if (!movingStep && t - movingSince > 0.15 && quality.settings().tier === "auto") {
        movingStep = true;
        applySize();
      }
    } else {
      movingSince = -1;
      if (stillSince < 0) stillSince = t;
      if (movingStep && t - stillSince > 0.35) {
        movingStep = false;
        applySize();
      }
    }

    try {
      rr.render(dt);
    } catch (err) {
      renderFailed = true;
      console.error("[room] render failed; frame loop stopped", err);
      events.emit("error", { message: "render failed", error: err });
      awaitingFirstFrame = false;
      resolveFirstFrame(false);
      return false;
    }
    const cpuMs = performance.now() - cpu0;

    const busy = anythingMoving() || now < awakeUntil;
    if (awaitingFirstFrame) {
      awaitingFirstFrame = false;
      readyFired = true;
      progress("first-frame", 1, 1, "items", true);
      quality.hold(realSeconds(), 2);
      events.emit("ready", { source: "glb", at: performance.now() });
      resolveFirstFrame(true);
      firstFrameDone = true;
      if (enteredFlag) scheduleIdlePreload();
      scheduleClearance();
    } else if (readyFired) {
      quality.setFrozen(lightMaps.busy || preloads > 0, realSeconds());
      // only frames drawn back to back say anything about speed (idle frames are spaced on purpose)
      if (lastWasBusy) quality.sample(frameMs, realSeconds());
      else quality.hold(realSeconds(), 0.25);
    }
    lastWasBusy = busy;
    for (const cb of frameListeners) cb(frameMs, cpuMs);
    return busy;
  }

  canvas.addEventListener(
    "webglcontextlost",
    (e) => {
      e.preventDefault();
      contextLost = true;
      events.emit("contextlost", undefined);
    },
    { signal },
  );
  canvas.addEventListener(
    "webglcontextrestored",
    () => {
      contextLost = false;
      contextRestored = true;
      lattice?.resetQuery();
      applySize();
      quality.hold(realSeconds(), 2);
      events.emit("contextrestored", undefined);
      for (const s of LIGHT_STATES) delete envTextures[s];
      for (const s of LIGHT_STATES) delete envLoads[s];
      envShown = null;
      pmrem = null;
      scene.environment = null;
      const want: LightState = lightMaps.mix.value > 0.5 ? "off" : "on";
      void loadEnv(want).then(() => {
        updateEnv();
        wake();
      });
    },
    { signal },
  );

  // --- progress ------------------------------------------------------------------------------
  const stageFrac: Record<LoadStage, number> = { manifest: 0, glb: 0, lightmaps: 0, compile: 0, "first-frame": 0 };
  function progress(
    stage: LoadStage,
    loaded: number,
    total: number | null,
    unit: "bytes" | "items",
    done = false,
  ): void {
    if (disposed) return;
    stageFrac[stage] = done ? 1 : total ? Math.min(1, loaded / total) : stageFrac[stage];
    let overall = 0;
    for (const k of Object.keys(stageFrac) as LoadStage[]) overall += stageFrac[k] * STAGE_WEIGHTS[k];
    events.emit("progress", { stage, loaded, total, unit, done, overall: Math.min(1, overall), at: performance.now() });
  }

  const aborted = new Promise<never>((_, reject) =>
    signal.addEventListener("abort", () => reject(new DOMException("Room disposed", "AbortError")), { once: true }),
  );
  aborted.catch(() => undefined);

  // --- load ------------------------------------------------------------------------------------
  async function load(): Promise<boolean> {
    progress("manifest", 0, 3, "items");
    const [camerasJson, bakeJson, collisionJson, tapeDeck] = await Promise.all([
      fetchJSON(`${base}gl/cameras.json`, signal),
      fetchJSON(`${base}bake/manifest.json`, signal),
      // optional: room-src writes it once the shell is closed; the built-in table otherwise
      fetchJSON(`${base}gl/collision.json`, signal).catch(() => null),
      // the cassette deck by the TV (tape-deck-load.ts): its own model and light-map atlas
      loadTapeDeck(base, signal),
    ]);
    progress("manifest", 3, 3, "items", true);
    collision = normalizeCollision(collisionJson) ?? FALLBACK_COLLISION;
    rig.setCollision(collision);

    const envOn = loadEnv("on");
    const sky = loadSkyBitmap();

    for (const def of normalizeBakeManifest(bakeJson)) lightMaps.add(fileAtlas(def, `${base}bake/`));
    for (const def of tapeDeck?.atlases ?? []) lightMaps.add(fileAtlas(def, tapeDeck!.base));
    const atlasBytes = new Map<string, { loaded: number; total: number | null }>();
    const [root] = await Promise.all([
      loadGLB(`${base}gl/room.glb`, { signal, onProgress: (l, t) => progress("glb", l, t, "bytes") }),
      lightMaps.loadState("on", (id, loaded, total) => {
        atlasBytes.set(id, { loaded, total });
        let l = 0;
        let t: number | null = 0;
        for (const v of atlasBytes.values()) {
          l += v.loaded;
          t = t === null || v.total === null ? null : t + v.total;
        }
        progress("lightmaps", l, t, "bytes");
      }),
    ]);
    if (!root) {
      void sky.then((b) => b?.close());
      throw new Error("the room file is missing");
    }
    cameras = normalizeCameras(camerasJson) ?? cameras;
    if (tapeDeck) cameras.frames[TAPE_DECK_ID] ??= TAPE_DECK_FRAME;
    progress("lightmaps", 1, 1, "items", true);

    if (disposed) {
      disposeObject3D(root);
      void sky.then((b) => b?.close());
      return false;
    }

    if (tapeDeck) addTapeDeck(root, tapeDeck);
    tagBooks(root);
    tagWindow(root);
    // the lattice: ceiling out, the walls' own material (before merging), the glass's rectangle
    const shellInfo = latticeConfig.enabled ? openShell(root, latticeConfig) : null;
    windowRect = null;
    for (const name of ["window", "window__glass", "window_glass"]) {
      const o = root.getObjectByName(name);
      if (o) (windowRect ??= new Box3()).union(new Box3().setFromObject(o));
    }
    prepared = prepareRoom(root, {
      lightMaps,
      hover: hoverFx,
      liveMaterial: (name, m) => liveGlass(m) ?? lampGlow(name),
    });
    const room = prepared;
    addBvh(room.pickables);
    addBvh(room.occluders);
    glowMaterials.length = 0;
    shadeMaterials.length = 0;
    room.root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || !/^lamp__shade/.test(mesh.name)) return;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if ((m as MeshStandardMaterial).isMeshStandardMaterial && !shadeMaterials.includes(m as MeshStandardMaterial))
          shadeMaterials.push(m as MeshStandardMaterial);
      }
    });
    collectStateParts(room.live);
    for (const mesh of room.live) {
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (m.name === GLOW_MATERIAL) glowMaterials.push(m as MeshBasicMaterial);
      }
    }
    const maxAniso = Math.min(MAP_ANISOTROPY, gl.capabilities.getMaxAnisotropy());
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
    if (room.stats.atlasMissing.length)
      console.warn(`[room] light maps missing for atlas: ${room.stats.atlasMissing.join(", ")}`);
    if (room.stats.plainLit) console.warn(`[room] ${room.stats.plainLit} meshes have no light map and are lit plainly`);
    if (room.stats.lightMapped === 0 && room.stats.plainLit === 0) {
      console.warn("[room] no light maps attached; adding a fallback hemisphere light");
      scene.add(new HemisphereLight(new Color("#c9d4ff"), new Color("#2a1e18"), 1.2));
    }
    scene.add(room.root);
    if (shellInfo) {
      const shell = shellFrom(shellInfo);
      lattice = new Lattice({ scene, shell, reducedMotion, config: latticeConfig });
      dissolveWalls(room.root, shell, lattice.dissolve);
      const sky = room.root.getObjectByName("sky_backdrop");
      lattice.setWindow(windowRect, sky ? new Box3().setFromObject(sky) : null);
      applySize();
    }
    bookshelf = new Bookshelf({
      root: room.root,
      reducedMotion,
      roomPoint: new Vector3(...cameras.home.position),
      cue: (name, propId, volume) => events.emit("cue", { name, propId, volume }),
    });
    if (!bookshelf.size) bookshelf = null;
    reading?.dispose();
    reading = new Reading({
      root: room.root,
      scene,
      camera,
      bookshelf,
      manifest,
      screens: room.screens,
      propMeshes: (id) => room.props.get(id)?.meshes ?? [],
      frameFor: (id) => cameras.frames[id] ?? null,
      home: () => new Vector3(...cameras.home.position),
      solids: [...room.occluders, ...room.pickables],
      isFree: (x, y, z, r) => (occupancy ? occupancy.isFree(x, y, z, r) : true),
      anisotropy: maxAniso,
      reducedMotion,
      flying: () => rig.flying,
      viewport: () => ({ w: view.w, h: view.h }),
      cue: (name, propId, volume) => events.emit("cue", { name, propId, volume }),
      wake: () => wake(),
    });
    tourNote?.dispose();
    tourNote = new TourNote({
      scene,
      camera,
      probe: {
        solids: [...room.occluders, ...room.pickables],
        isFree: (x, y, z, r) => (occupancy ? occupancy.isFree(x, y, z, r) : true),
      },
      object: (id) => {
        const meshes = room.props.get(id)?.meshes ?? [];
        const shape = propShape(id);
        return shape && meshes.length ? { box: shape.box, meshes } : null;
      },
      frameFor: (id) => cameras.frames[id] ?? null,
      aspect: () => camera.aspect,
      viewport: () => ({ w: view.w, h: view.h }),
      anisotropy: maxAniso,
      reducedMotion,
      wake: () => wake(),
      onFrame: (cb) => {
        frameListeners.add(cb);
        return () => frameListeners.delete(cb);
      },
    });

    if (!normalizeCameras(camerasJson)) cameras = { home: defaultHomeFor(room.bounds), frames: {} };
    rig.setCameras(cameras);
    computedFrames.clear();
    rig.jumpHome();
    place = rig.rest();
    standing = place;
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
    visuals?.dispose();
    visuals = createVisuals({
      scene,
      root: room.root,
      camera,
      renderer: gl,
      reducedMotion,
      detailUrl: `${base}tex/detail/micro.webp`,
      signal,
    });
    applySize();

    // Tab order: a sweep across the home picture, left to right (focus-order.ts)
    propShapes.clear();
    aimProbe(cameras.home, 16 / 9);
    focusItems = [];
    for (const [id, entry] of Object.entries(manifest)) {
      const shape = entry.kind === "none" ? null : propShape(id);
      if (!shape) continue;
      probeV.copy(shape.samples[0]!).project(probe);
      const inView = Math.abs(probeV.x) < 1 && Math.abs(probeV.y) < 1 && probeV.z < 1;
      focusItems.push({ id, zone: inView ? "room" : "beyond", x: (probeV.x + 1) / 2, y: (1 - probeV.y) / 2 });
    }
    focusItems = focusOrder(focusItems, ["room", "beyond"], 1, 0.06);
    const bookItems = focusItems.filter((i) => bookshelf?.owns(i.id));
    if (bookItems.length > 1) {
      const at = focusItems.findIndex((i) => bookshelf?.owns(i.id));
      const rank = new Map(Object.keys(manifest).map((id, n) => [id, n] as const));
      bookItems.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
      focusItems = focusItems.filter((i) => !bookshelf?.owns(i.id));
      focusItems.splice(at, 0, ...bookItems);
    }

    const [, skyBitmap] = await Promise.race([Promise.all([envOn, sky]), aborted]);
    if (skyBitmap) applySkyBackdrop(room.root, skyBitmap);
    updateEnv();
    createSkins(room);

    progress("compile", 0, 1, "items");
    // Compile for the composer's target and wait for the programs to link before the first draw.
    const compiling = rr.compile(scene, camera);
    if (gl.extensions.has("KHR_parallel_shader_compile")) {
      const giveUp = performance.now() + 15000;
      while (!disposed && !contextLost && performance.now() < giveUp) {
        for (const m of compiling) if (rr.programReady(m)) compiling.delete(m);
        if (!compiling.size) break;
        await new Promise((r) => setTimeout(r, 10));
      }
    }
    if (disposed) return false;
    progress("compile", 1, 1, "items", true);

    awaitingFirstFrame = true;
    loadHeld = false;
    wake();
    return firstFrame;
  }

  // --- room skins (lib/room/skins) ---------------------------------------------------------------
  function createSkins(room: PreparedRoom): void {
    skins?.dispose();
    const deckBox = new Box3();
    for (const n of room.props.get(TAPE_DECK_ID)?.nodes ?? []) deckBox.expandByObject(n);
    const deck = deckBox.isEmpty() ? new Vector3(3.43, 0.4, -0.2) : deckBox.getCenter(new Vector3());
    // the room's extent without the sky backdrop (it stands outside, far behind the window)
    const roomBox = new Box3();
    room.root.traverse((o) => {
      if ((o as Mesh).isMesh && o.name !== "sky_backdrop") roomBox.expandByObject(o);
    });
    const lampBulb = room.root.getObjectByName("lamp__bulb");
    const grade = rr.grade;
    skins = createSkinController({
      scene,
      root: room.root,
      camera,
      lightMaps,
      hover: hoverFx,
      screens: room.screens,
      assetBase: base,
      reducedMotion,
      source: [deck.x, deck.y, deck.z],
      roomBox,
      windowBox: windowRect,
      compile: compileForSkins,
      post: {
        ...grade,
        curveData: grade.uSkinCurve.value.image.data as Uint8Array,
        curveTex: grade.uSkinCurve.value,
      },
      lamp: lampBulb ? lampBulb.getWorldPosition(new Vector3()) : null,
      wake: () => wake(),
      viewHeight: () => (view.h * pixelRatioNow) / (2 * Math.tan((camera.fov * Math.PI) / 360)),
      preloadOff: () => {
        void preloadLightState("off").catch(() => undefined);
      },
      isOffLoaded: () => lightMaps.ids().some((id) => lightMaps.isLoaded(id, "off")),
      forceWave: devTools() && new URLSearchParams(location.search).has("skinwave"),
    });
    // the tape in the deck decides the skin (the skin follows the tape, not the sound)
    const music = audio.music;
    offMusic?.();
    offMusic = music.onChange((st) => onTape(st));
    onTape(music.state);
    const q = devSkinQuery();
    if (q) {
      skinOverride = true;
      skins.request(q, { instant: false });
    }
    if (devTools()) {
      (window as unknown as { __roomSkin?: unknown }).__roomSkin = {
        apply: (id: string, o?: { instant?: boolean }) => {
          skinOverride = true;
          skins?.request(id, o);
        },
        clear: (o?: { instant?: boolean }) => {
          skinOverride = true;
          skins?.request(null, o);
        },
        jump: (c: number | null) => skins?.jump(c),
        state: () => skins?.state(),
        groups: () => skins?.groups(),
        follow: () => {
          skinOverride = false;
          lastTape = undefined;
          onTape(audio.music.state);
        },
      };
    }
  }

  let offMusic: (() => void) | null = null;
  /** The last tape seen; undefined until the tapes are known (the first one is applied without a wave). */
  let lastTape: string | null | undefined = undefined;
  let tapeTimer = 0;
  /** Tooling (?skin=, __roomSkin) has taken over from the tape. */
  let skinOverride = false;
  function onTape(st: MusicState): void {
    if (!st.ready || !skins) return;
    const name = st.tapes[st.tape]?.name ?? null;
    if (name === lastTape) return;
    const first = lastTape === undefined;
    lastTape = name;
    if (skinOverride) return;
    window.clearTimeout(tapeTimer);
    const id = skinForTape(name);
    // a room opening with the tape already in the deck shows its skin at once; a change of tape spreads it
    if (first) skins.request(id, { instant: true });
    else tapeTimer = window.setTimeout(() => skins?.request(id), SKIN_AFTER_TAPE_MS);
  }
  // the TV's tape: the skin recedes to the normal room while it plays, and returns after
  events.on("scare", ({ active }) => skins?.suspend(active));

  function devTools(): boolean {
    if (process.env.NODE_ENV !== "production") return true;
    try {
      return new URLSearchParams(location.search).has("roomdebug");
    } catch {
      return false;
    }
  }
  function devSkinQuery(): string | null {
    if (!devTools()) return null;
    try {
      return new URLSearchParams(location.search).get("skin");
    } catch {
      return null;
    }
  }

  /** Compiles new skin programs with the loop held, so no frame blocks on a link. */
  async function compileForSkins(): Promise<void> {
    if (disposed || contextLost) return;
    skinHold = true;
    try {
      const compiling = rr.compile(scene, camera);
      if (gl.extensions.has("KHR_parallel_shader_compile")) {
        const giveUp = performance.now() + 8000;
        while (!disposed && !contextLost && performance.now() < giveUp) {
          for (const m of compiling) if (rr.programReady(m)) compiling.delete(m);
          if (!compiling.size) break;
          await new Promise((r) => setTimeout(r, 16));
        }
      }
    } catch (err) {
      console.warn("[skin] compile failed", err);
    } finally {
      skinHold = false;
      wake();
    }
  }

  let preloads = 0;
  function preloadLightState(state: LightState): Promise<void> {
    preloads += 1;
    return Promise.all([lightMaps.loadState(state), loadEnv(state)])
      .then(() => undefined)
      .finally(() => {
        preloads -= 1;
      });
  }

  /** The lamp-off state, once the room is on screen, in idle time (lazy: never before). */
  const IDLE_PRELOAD_DELAY_MS = 1200;
  let enteredFlag = false;
  let firstFrameDone = false;
  let preloadScheduled = false;
  function enteredNow(): void {
    enteredFlag = true;
    if (firstFrameDone) scheduleIdlePreload();
  }

  function scheduleIdlePreload(): void {
    if (preloadScheduled) return;
    preloadScheduled = true;
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType ?? "")) return;
    const run = () => {
      if (disposed || contextLost) return;
      preloadLightState("off").catch((err: unknown) => {
        if (!isAbortError(err)) console.warn("[room] idle preload of the off state failed", err);
      });
    };
    const timer = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 2000 });
      else run();
    }, IDLE_PRELOAD_DELAY_MS);
    signal.addEventListener("abort", () => window.clearTimeout(timer), { once: true });
  }

  function scheduleClearance(): void {
    const room = prepared;
    if (!room) return;
    void buildOccupancy(room.root, signal).then((grid) => {
      if (!disposed && prepared === room) occupancy = grid;
    });
  }

  // --- reflection environment per light state (reflections only; the light is baked) -----------
  const envTextures: Partial<Record<LightState, Texture>> = {};
  const envLoads: Partial<Record<LightState, Promise<void>>> = {};
  let envShown: LightState | null = null;
  let pmrem: PMREMGenerator | null = null;

  function loadEnv(state: LightState): Promise<void> {
    if (disposed) return Promise.resolve();
    const existing = envLoads[state];
    if (existing) return existing;
    const job = (async () => {
      try {
        const url = `${base}tex/env.${state}.jpg`;
        const got = await fetchBytes(url, { signal });
        if (!got || disposed) return;
        const bitmap = await createImageBitmap(new Blob([got.buffer], { type: mimeFromUrl(url) }), {
          imageOrientation: "flipY",
        });
        if (disposed) {
          bitmap.close();
          return;
        }
        const tex = new Texture(bitmap);
        tex.flipY = false;
        tex.mapping = EquirectangularReflectionMapping;
        tex.colorSpace = SRGBColorSpace;
        tex.needsUpdate = true;
        pmrem ??= new PMREMGenerator(gl);
        envTextures[state] = pmrem.fromEquirectangular(tex).texture;
        tex.dispose();
        bitmap.close();
      } catch (err) {
        if (!isAbortError(err)) console.warn(`[room] environment ${state} failed`, err);
      }
    })();
    envLoads[state] = job;
    return job;
  }

  /** Parts that exist in one light state only (extras `states`): the lamp's bulb and glow skin are "on". */
  let stateParts: { mesh: Mesh; on: boolean; off: boolean }[] = [];
  function collectStateParts(live: readonly Mesh[]): void {
    stateParts = [];
    for (const mesh of live) {
      const states = (mesh.userData.room as { states?: string[] } | undefined)?.states;
      if (states) stateParts.push({ mesh, on: states.includes("on"), off: states.includes("off") });
    }
  }
  function updateStateParts(): void {
    const mix = lightMaps.mix.value;
    for (const p of stateParts) {
      // part-way through the cross-fade both states are drawn: a part is gone only when its
      // state has fully faded out (its own fade, if it has one, runs before that)
      const show = (p.on && mix < 0.999) || (p.off && mix > 0.001);
      if (p.mesh.visible !== show) p.mesh.visible = show;
    }
  }

  function updateGlow(): void {
    const k = 1 - lightMaps.mix.value;
    for (const m of glowMaterials) {
      if (m.opacity === k) continue;
      m.opacity = k;
      m.visible = k > 0.002;
    }
    // the shade: its baked off-state light still shows it as bright as with the lamp on; pull it down to
    // the room's dusk as the lamp goes out (the colour multiplies the baked light only, not reflections)
    const shade = 1 - (1 - SHADE_OFF_LEVEL) * lightMaps.mix.value;
    for (const m of shadeMaterials) if (m.color.r !== shade) m.color.setScalar(shade);
  }

  function updateEnv(): void {
    const want: LightState = lightMaps.mix.value > 0.5 ? "off" : "on";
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
      if (!isAbortError(err)) console.warn("[room] sky backdrop failed", err);
      return null;
    }
  }

  function applySkyBackdrop(root: Object3D, bitmap: ImageBitmap): void {
    const targets: Mesh[] = [];
    root.traverse((o) => {
      if (o.name === "sky_backdrop" || o.userData?.name === "sky_backdrop") {
        o.traverse((c) => {
          if ((c as Mesh).isMesh) targets.push(c as Mesh);
        });
      }
    });
    if (!targets.length) {
      bitmap.close();
      return;
    }
    let strength = 1;
    const m0 = targets[0]!.material as MeshStandardMaterial;
    if (m0?.emissive)
      strength = Math.max(m0.emissive.r, m0.emissive.g, m0.emissive.b) * (m0.emissiveIntensity ?? 1) || 1;
    const tex = new Texture(bitmap);
    tex.flipY = false;
    tex.colorSpace = SRGBColorSpace;
    tex.wrapS = ClampToEdgeWrapping;
    tex.wrapT = ClampToEdgeWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = LinearMipmapLinearFilter;
    tex.needsUpdate = true;
    tex.userData.bitmap = bitmap;
    const mat = new MeshBasicMaterial({ map: tex, color: new Color(strength, strength, strength) });
    mat.name = "sky_backdrop";
    skyFill(mat, bitmap.width, bitmap.height);
    if (lattice && windowRect && !windowRect.isEmpty()) clipSkyToWindow(mat, windowRect);
    for (const m of targets) {
      (m.material as Material).dispose();
      m.material = mat;
    }
    if (!contextLost) gl.initTexture(tex);
  }

  const ready = Promise.resolve()
    .then(load)
    .catch((err: unknown) => {
      if (disposed || isAbortError(err)) return false;
      console.error("[room] load failed", err);
      events.emit("error", { message: err instanceof Error ? err.message : String(err), error: err });
      return false;
    });

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    ac.abort();
    resolveFirstFrame(false);
    rig.dispose();
    scare.dispose();
    reading?.dispose();
    reading = null;
    tourNote?.dispose();
    tourNote = null;
    bookshelf?.dispose();
    audio.dispose();
    for (const m of modules.values()) {
      try {
        m.dispose();
      } catch (err) {
        console.error("[room] prop dispose failed", err);
      }
    }
    modules.clear();
    ambient?.dispose();
    offMusic?.();
    window.clearTimeout(tapeTimer);
    skins?.dispose();
    skins = null;
    visuals?.dispose();
    visuals = null;
    lattice?.dispose();
    if (prepared) {
      for (const list of [prepared.pickables, prepared.occluders]) {
        for (const mesh of list)
          (mesh.geometry as BufferGeometry & { disposeBoundsTree?: () => void }).disposeBoundsTree?.();
      }
    }
    if (contextRestored) {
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
    canvas.style.opacity = "";
    canvas.style.pointerEvents = "";
    frameListeners.clear();
    events.clear();
  }

  return {
    events,
    audio,
    reducedMotion,
    ready,
    tick,
    get idleFps() {
      if (reducedMotion) return 4;
      return lattice?.animating ? Math.max(IDLE_FPS, lattice.config.homeFps) : IDLE_FPS;
    },
    get pixelRatio() {
      return pixelRatioNow;
    },
    setViewport(width, height) {
      view.w = Math.max(1, width);
      view.h = Math.max(1, height);
      applySize();
      quality.hold(realSeconds(), 0.5);
    },
    setActive(on) {
      active = on;
      audio.setInRoom(on);
      rig.enabled = on && !outside.driving;
      if (!on) {
        picker.pointerLeave();
        lastTickAt = -1;
      } else {
        quality.hold(realSeconds(), 1);
        wake(300);
      }
    },
    home: goHome,
    back,
    flyToZone(zone) {
      if (zone === "home") return goHome();
      if (rig.getFrame(zone)) {
        if (!activeProp) rememberPlace();
        const rest: Rest = { kind: "frame", frameId: zone };
        place = rest;
        return goRest(rest);
      }
      const first = Object.entries(manifest).find(([id, e]) => e.zone === zone && prepared?.props.has(id));
      if (first) {
        focusProp(first[0]);
        return Promise.resolve(true);
      }
      return goHome();
    },
    select,
    get reading() {
      return reading;
    },
    frame: (id) => rig.getFrame(id),
    placeAt(frame) {
      hoverFx.cancelSweep();
      closeActive();
      rig.placeAt(frame);
      wake();
    },
    get tourNote() {
      return tourNote;
    },
    show(frameId, seconds, at) {
      if (disposed) return Promise.resolve(false);
      hoverFx.cancelSweep();
      closeActive();
      if (at) {
        // a computed view (the tour's card beside its object): flown to like any frame
        computedFrames.set(frameId, at.frame);
        setZone(manifest[at.propId]?.zone);
        events.emit("frame", { frameId, propId: at.propId });
        wake();
        return rig.flyToFrame(frameId, seconds);
      }
      const home = frameId === HOME_FRAME;
      if (home)
        place = {
          kind: "walk",
          pose: { position: cameras.home.position, yaw: 0, pitch: 0, fov: cameras.home.fov },
          home: true,
        };
      setZone(home || isZone(frameId) ? frameId : manifest[frameId]?.zone);
      if (home) events.emit("home", undefined);
      else events.emit("frame", { frameId, propId: manifest[frameId] ? frameId : null });
      wake();
      return rig.flyToFrame(frameId, seconds);
    },
    attract() {
      if (reducedMotion || !prepared || picker.hovered || activeProp || rig.frameId !== HOME_FRAME) return;
      hoverFx.sweep(focusItems.filter((i) => i.x > 0 && i.x < 1).map((i) => ({ id: i.id, at: i.x * 1.5 })));
      wake(2500);
    },
    screenBox,
    resting: () => (rig.flying ? null : rig.frameId),
    focusOrder: () => focusItems.map((i) => i.id),
    keyFocus,
    keySelect(id, e) {
      callModule(id, (m) => m.pointer(pointerEvent("click", id, null, "keyboard", e)));
      select(id);
    },
    lookOutside,
    entered: enteredNow,
    comeInside,
    get outsideState() {
      return outside.state;
    },
    setQuality: (tier) => quality.setTier(tier),
    quality: () => {
      const s = quality.settings();
      return { tier: s.tier, cap: s.cap, pixelRatio: rr.stats().pixelRatio, samples: s.samples };
    },
    stats() {
      const s = quality.settings();
      return {
        ...rr.stats(),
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
      skyMatch: (k, linear, square, offset) => rr.setSkyMatch(k, linear, square, offset),
      scene,
      camera,
      renderer: gl,
      prepared: () => prepared,
      collision: () => collision,
      rig,
      lattice: () => lattice,
      visuals: () => visuals,
      setTimeScale(k) {
        timeScale = Math.min(4, Math.max(0, k));
      },
      pickAt: (x, y) => picker.pick(x, y)?.propId ?? null,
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
