import {
  AgXToneMapping,
  Color,
  HalfFloatType,
  SRGBColorSpace,
  Vector2,
  WebGLRenderTarget,
  WebGLRenderer,
  type Material,
  type PerspectiveCamera,
  type Scene,
} from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { Pass } from "three/addons/postprocessing/Pass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { SMAAPass } from "three/addons/postprocessing/SMAAPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import {
  GRADE,
  GRADE_LOW,
  HALATION_TINTS,
  grainSeed,
  gradeUniforms,
  gradedOutputShader,
  type GradeUniforms,
} from "./grade";

export interface BloomOptions {
  strength: number;
  radius: number;
  threshold: number;
}

export interface RendererOptions {
  exposure?: number;
  bloom?: Partial<BloomOptions>;
  background?: string;
  /** The grade and grain of the output pass (grade.ts); false is the plain picture. Default true. */
  grade?: boolean;
  /** Grain holds one pattern instead of changing (prefers-reduced-motion). */
  stillGrain?: boolean;
}

export interface RenderStats {
  /** Draw calls and triangles of the scene pass alone. */
  sceneCalls: number;
  sceneTriangles: number;
  /** Including bloom and output passes. */
  totalCalls: number;
  totalTriangles: number;
  programs: number;
  geometries: number;
  textures: number;
  pixelRatio: number;
  width: number;
  height: number;
  /** SMAA pass on (pixel ratio below 1, or Auto's MSAA-off step). */
  smaa: boolean;
}

// threshold in linear radiance before tone mapping. Look pass 3 (review defect 1): 4.0 lets the
// hot centre of the lamp pool glow a little, so the pool reads as the one peak (its mean from
// home 160 -> 175 display codes); the sky (<= ~1.1), paper and screens stay crisp. At 2.5 lit
// paper in close-ups (the Lego instruction sheet) bloomed like a light source; below ~1.6 the
// whole desk front washes out.
export const DEFAULT_BLOOM: BloomOptions = { strength: 0.3, radius: 0.55, threshold: 4.0 };

/** Copies renderer.info right after the scene pass, before the post passes add theirs. */
class StatsSnapshotPass extends Pass {
  calls = 0;
  triangles = 0;

  constructor() {
    super();
    this.needsSwap = false;
  }

  override render(renderer: WebGLRenderer): void {
    this.calls = renderer.info.render.calls;
    this.triangles = renderer.info.render.triangles;
  }
}

export class RoomRenderer {
  readonly renderer: WebGLRenderer;
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  /** SMAA after the output pass; the engine turns it on below pixel ratio 1 and on Auto's MSAA-off step (setSmaa). */
  readonly smaa: SMAAPass;
  private readonly snapshot = new StatsSnapshotPass();
  private width = 1;
  private height = 1;
  private pixelRatio = 1;
  private samples = 0;
  /** Uniforms of the grade folded into the output pass (grade.ts). */
  readonly grade: GradeUniforms = gradeUniforms();
  private clock = 0;
  private readonly stillGrain: boolean;

  /**
   * `renderer` is the one React Three Fiber created for the Canvas (components/room/RoomScene.tsx).
   * The scene pass draws into the composer's HalfFloat target, where three applies no tone
   * mapping; AgX is applied once, by the output pass, which reads `renderer.toneMapping`. Nothing
   * is ever drawn straight to the canvas (the scene's useFrame has a render priority, so R3F's own
   * render is off), so setting AgX on the shared renderer cannot tone-map twice.
   */
  constructor(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, opts: RendererOptions = {}) {
    this.renderer = renderer;
    const r = this.renderer;
    r.toneMapping = AgXToneMapping;
    r.toneMappingExposure = opts.exposure ?? 1;
    r.outputColorSpace = SRGBColorSpace;
    r.info.autoReset = false;
    // Black, because AgX lifts any dark clear colour into a visible steel blue.
    r.setClearColor(new Color(opts.background ?? "#000000"), 1);

    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: this.samples });
    target.texture.name = "room.scene";
    this.composer = new EffectComposer(r, target);

    const bloomOpts = { ...DEFAULT_BLOOM, ...opts.bloom };
    this.bloom = new UnrealBloomPass(new Vector2(1, 1), bloomOpts.strength, bloomOpts.radius, bloomOpts.threshold);

    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(this.snapshot);
    this.composer.addPass(this.bloom);
    const output = new OutputPass();
    // grade and grain live in the output pass's own shader: no extra pass (grade.ts)
    output.material.fragmentShader = gradedOutputShader();
    Object.assign(output.material.uniforms, this.grade);
    output.material.needsUpdate = true;
    this.stillGrain = opts.stillGrain === true;
    this.setGrade(opts.grade !== false);
    this.composer.addPass(output);
    // look pass 3 (review defect 11): below pixel ratio 1 the edges stair-step and the lettering
    // turns to mush; SMAA on the tone-mapped image (it expects display-referred colour)
    this.smaa = new SMAAPass();
    this.smaa.enabled = false;
    this.composer.addPass(this.smaa);
  }

  /** SMAA on or off (engine applySize: pixel ratio in use below 1, or Auto without MSAA). */
  setSmaa(on: boolean): void {
    this.smaa.enabled = on;
  }

  get smaaEnabled(): boolean {
    return this.smaa.enabled;
  }

  /** The whole grade on or off (`?grade=0`, and captures that compare). */
  setGrade(on: boolean): void {
    this.grade.uGrade.value = on ? 1 : 0;
    // halation: the wide mips of the bloom go red-orange
    const k = on ? GRADE.halation : 0;
    this.bloom.bloomTintColors.forEach((c, i) => {
      const t = HALATION_TINTS[Math.min(i, HALATION_TINTS.length - 1)]!;
      c.set(1 + (t[0] - 1) * k, 1 + (t[1] - 1) * k, 1 + (t[2] - 1) * k);
    });
  }

  /** Low tier: less grain (Smooth, and Auto below pixel ratio 1). */
  setGradeLow(low: boolean): void {
    this.grade.uGrainAmt.value = GRADE.grain * (low ? GRADE_LOW.grain : 1);
  }

  /** The red event, 0..1: the grade follows the red light maps. */
  setRed(k: number): void {
    this.grade.uGradeRed.value = k;
  }

  /** The window hand-off's colour match, 0..1 (grade.ts SKY_MATCH); tooling may swap the matrices. */
  setSkyMatch(k: number, linear?: readonly number[], square?: readonly number[], offset?: readonly number[]): void {
    this.grade.uSkyMatch.value = k;
    if (linear)
      this.grade.uSkyLin.value.set(
        ...(linear as [number, number, number, number, number, number, number, number, number]),
      );
    if (square)
      this.grade.uSkySq.value.set(
        ...(square as [number, number, number, number, number, number, number, number, number]),
      );
    if (offset) this.grade.uSkyOff.value.set(...(offset as [number, number, number]));
  }

  setExposure(exposure: number): void {
    this.renderer.toneMappingExposure = exposure;
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.pixelRatio = pixelRatio;
    // the canvas itself is sized by R3F (its dpr and size); only the composer's targets here
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(this.width, this.height);
    // the grade measures in CSS pixels: a 1080-high canvas is the reference for radii
    const ref = this.height / 1080;
    this.grade.uGradePx.value.set(ref / this.width, ref / this.height);
    this.grade.uGradeScale.value = pixelRatio;
  }

  /** MSAA sample count on the scene target. Render targets reallocate lazily. */
  setSamples(samples: number): void {
    if (samples === this.samples) return;
    this.samples = samples;
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      rt.samples = samples;
      rt.dispose();
    }
  }

  getSamples(): number {
    return this.samples;
  }

  /**
   * Starts compiling every material under `scene` (non-blocking where the driver has
   * KHR_parallel_shader_compile) and returns them. The scene pass draws into the composer's
   * target, where three builds a different program (no tone mapping, linear output) than for the
   * canvas, so the compile runs with that target bound: compiled against the canvas, every program
   * was built a second time, synchronously, inside the first frame (code review 1, H2).
   */
  compile(scene: Scene, camera: PerspectiveCamera): Set<Material> {
    const r = this.renderer;
    const before = r.getRenderTarget();
    r.setRenderTarget(this.composer.readBuffer);
    try {
      return r.compile(scene, camera) as unknown as Set<Material>;
    } finally {
      r.setRenderTarget(before);
    }
  }

  /** True once the material's program has linked (or cannot be asked: lost context, no program). */
  programReady(material: Material): boolean {
    const program = (this.renderer.properties.get(material) as { currentProgram?: { isReady(): boolean } })
      .currentProgram;
    return !program || program.isReady();
  }

  render(deltaSeconds: number): void {
    this.renderer.info.reset();
    this.clock += deltaSeconds;
    this.grade.uGradeSeed.value = grainSeed(this.clock, GRADE.grainFps, this.stillGrain);
    this.composer.render(deltaSeconds);
  }

  stats(): RenderStats {
    const info = this.renderer.info;
    return {
      sceneCalls: this.snapshot.calls,
      sceneTriangles: this.snapshot.triangles,
      totalCalls: info.render.calls,
      totalTriangles: info.render.triangles,
      programs: info.programs?.length ?? 0,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      pixelRatio: this.pixelRatio,
      width: this.width,
      height: this.height,
      smaa: this.smaa.enabled,
    };
  }

  /** Frees the post chain. The renderer belongs to the R3F Canvas, which disposes it. */
  dispose(opts: { resources?: boolean } = {}): void {
    if (opts.resources !== false) {
      for (const pass of this.composer.passes) pass.dispose();
      this.composer.dispose();
    }
  }
}
