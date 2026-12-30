"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

/*
  LiminalSpace — a procedural, infinite, empty place rendered in Three.js.

  Eight rooms, each built from repeating cells so the camera can drift
  forward forever (its position wraps on the cell period), thick fog so the
  far end never resolves, and a handful of lights that flicker. Textures are
  painted on canvases at mount, so there's nothing to download.

    backrooms — yellow wallpaper, damp carpet, humming panels, a maze of
                half-walls that never quite lines up
    poolrooms — white tile, knee-deep still water, skylights, too many columns
    cistern   — dark stone columns in black water, a vaulted lid, one far light
    hotel     — a corridor that keeps going: red runner, locked doors, sconces
    garage    — low concrete, sodium lamps, painted bays, no cars
    utility   — a service corridor of hot pipes and red warning lamps
    lightsout — a maze in total darkness; all you have is a failing torch
    neon      — a black glass maze edged in neon, signals racing down the lane

  Each stands in for a level of the Backrooms wiki (see LEVELS in ScreamGate):
  Threshold, Sublimity, Sewer System, Terror Hotel, An Empty Car Park,
  Abandoned Utility Halls, Lights Out, The Neon Maze.

  `seed` makes a visit reproducible; every mount with a new seed is a
  different layout, fog density and light colour.
*/

export type Room = "backrooms" | "poolrooms" | "cistern" | "hotel" | "garage" | "utility" | "lightsout" | "neon";

export default function LiminalSpace({ room, seed }: { room: Room; seed: number }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const rnd = mulberry32(seed);
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.9;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = false;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(62, el.clientWidth / el.clientHeight, 0.05, 400);
    const build = BUILDERS[room];
    const world = build(scene, rnd);
    camera.position.set(world.start.x, world.eye, world.start.z);

    const clock = new THREE.Clock();
    let raf = 0;
    let dist = 0;
    const onResize = () => {
      renderer.setSize(el.clientWidth, el.clientHeight);
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
    };
    window.addEventListener("resize", onResize);

    const tick = () => {
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.elapsedTime;
      dist += dt * world.speed;
      // drift forward along -z, wrapping on the cell period so it never ends
      const z = world.start.z - (dist % world.period);
      camera.position.z = z;
      camera.position.x = world.start.x + Math.sin(t * 0.23) * world.sway;
      camera.position.y = world.eye + Math.sin(t * 0.9) * 0.012;
      camera.rotation.set(Math.sin(t * 0.31) * 0.012, Math.sin(t * 0.17) * 0.05, Math.sin(t * 0.27) * 0.006);
      world.update(t, dt, camera);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      });
      world.textures.forEach((tx) => tx.dispose());
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [room, seed]);

  return <div ref={host} className="ls-host" aria-hidden="true" />;
}

/* ─── plumbing ─────────────────────────────────────────────────────── */
type World = {
  start: { x: number; z: number };
  eye: number;
  speed: number;
  sway: number;
  period: number;
  textures: THREE.Texture[];
  update: (t: number, dt: number, cam: THREE.Camera) => void;
};
type Builder = (scene: THREE.Scene, rnd: () => number) => World;

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* paint a texture: base colour, grain, then a `draw` pass for pattern */
function paint(
  size: number,
  base: string,
  grain: number,
  draw: (ctx: CanvasRenderingContext2D, s: number) => void,
  repeat: [number, number],
  rnd: () => number,
) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  draw(ctx, size);
  if (grain > 0) {
    const img = ctx.getImageData(0, 0, size, size);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (rnd() - 0.5) * grain * 255;
      d[i] += n;
      d[i + 1] += n;
      d[i + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
  }
  const tx = new THREE.CanvasTexture(c);
  tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
  tx.repeat.set(repeat[0], repeat[1]);
  tx.colorSpace = THREE.SRGBColorSpace;
  tx.anisotropy = 4;
  return tx;
}

/* a flickering light: mostly steady, occasionally stutters */
function flicker(light: THREE.Light, base: number, rnd: () => number) {
  let until = 0;
  let mode = 1;
  return (t: number) => {
    if (t > until) {
      const r = rnd();
      mode = r < 0.08 ? 0.15 : r < 0.2 ? 0.6 : 1;
      until = t + (mode === 1 ? 0.6 + rnd() * 2.4 : 0.04 + rnd() * 0.12);
    }
    light.intensity = base * mode * (0.96 + Math.sin(t * 57) * 0.04);
  };
}

/* many copies of one mesh in a single draw call */
function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, at: [number, number, number][]) {
  const im = new THREE.InstancedMesh(geo, mat, at.length);
  const m = new THREE.Matrix4();
  at.forEach(([x, y, z], i) => im.setMatrixAt(i, m.makeTranslation(x, y, z)));
  im.frustumCulled = false;
  return im;
}

/* a periodic maze of wall slabs: one N×N tile repeated (2tx+1)×(2tz+1) times, with a lane kept clear for the camera */
function maze(rnd: () => number, cell: number, N: number, _H: number, laneX: number, tx: number, tz: number) {
  const period = cell * N;
  const tile: { x: number; z: number; v: boolean; c: number; mid: boolean }[] = [];
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) {
      const r = rnd();
      if (r < 0.58) tile.push({ x: i * cell, z: j * cell, v: r >= 0.3, c: Math.floor(rnd() * 3), mid: rnd() < 0.35 });
    }
  const slabs: typeof tile = [];
  for (let a = -tx; a <= tx; a++)
    for (let b = -tz; b <= tz; b++)
      for (const w of tile) {
        const x = w.x + a * period - period / 2 + cell / 2,
          z = w.z + b * period - period / 2 + cell / 2;
        if (Math.abs(x - laneX) < (w.v ? 1.6 : cell / 2 + 1.4)) continue;
        slabs.push({ ...w, x, z });
      }
  return { slabs, period };
}

/* ─── rooms ────────────────────────────────────────────────────────── */
const BUILDERS: Record<Room, Builder> = {
  /* ── backrooms ── */
  backrooms(scene, rnd) {
    const textures: THREE.Texture[] = [];
    const H = 2.7;
    scene.background = new THREE.Color("#5a4f1f");
    scene.fog = new THREE.FogExp2("#6e6228", 0.075 + rnd() * 0.02);

    const wallTx = paint(
      512,
      "#c9b45a",
      0.05,
      (c, s) => {
        c.fillStyle = "rgba(0,0,0,0.06)";
        for (let x = 0; x < s; x += 24) c.fillRect(x, 0, 2, s);
        c.fillStyle = "rgba(255,255,255,0.05)";
        for (let x = 12; x < s; x += 24) c.fillRect(x, 0, 1, s);
        // stains
        for (let i = 0; i < 6; i++) {
          const g = c.createRadialGradient(rnd() * s, s * 0.8 + rnd() * s * 0.2, 0, rnd() * s, s, s * 0.3);
          g.addColorStop(0, "rgba(90,70,20,0.35)");
          g.addColorStop(1, "rgba(90,70,20,0)");
          c.fillStyle = g;
          c.fillRect(0, 0, s, s);
        }
      },
      [2, 1],
      rnd,
    );
    const carpetTx = paint(
      512,
      "#8a7c3c",
      0.16,
      (c, s) => {
        c.fillStyle = "rgba(0,0,0,0.12)";
        for (let i = 0; i < 400; i++) c.fillRect(rnd() * s, rnd() * s, 2 + rnd() * 6, 1);
      },
      [40, 40],
      rnd,
    );
    const ceilTx = paint(
      512,
      "#d9cf96",
      0.04,
      (c, s) => {
        c.strokeStyle = "rgba(0,0,0,0.25)";
        c.lineWidth = 3;
        for (let i = 0; i <= 2; i++) {
          c.beginPath();
          c.moveTo((i * s) / 2, 0);
          c.lineTo((i * s) / 2, s);
          c.stroke();
          c.beginPath();
          c.moveTo(0, (i * s) / 2);
          c.lineTo(s, (i * s) / 2);
          c.stroke();
        }
      },
      [60, 60],
      rnd,
    );
    textures.push(wallTx, carpetTx, ceilTx);

    const S = 240;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(S, S),
      new THREE.MeshStandardMaterial({ map: carpetTx, roughness: 1 }),
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    const ceil = new THREE.Mesh(
      new THREE.PlaneGeometry(S, S),
      new THREE.MeshStandardMaterial({ map: ceilTx, roughness: 0.9 }),
    );
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = H;
    scene.add(ceil);

    // a periodic maze of wall slabs: one 48m tile, laid 5×5
    const cell = 6,
      N = 8,
      period = cell * N;
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTx, roughness: 0.95 });
    const slabH = new THREE.BoxGeometry(cell, H, 0.3);
    const slabV = new THREE.BoxGeometry(0.3, H, cell);
    const tile: { x: number; z: number; v: boolean }[] = [];
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        const r = rnd();
        if (r < 0.3) tile.push({ x: i * cell, z: j * cell, v: false });
        else if (r < 0.58) tile.push({ x: i * cell, z: j * cell, v: true });
      }
    const slabs = new THREE.Group();
    for (let tx = -2; tx <= 2; tx++)
      for (let tz = -2; tz <= 2; tz++) {
        for (const w of tile) {
          const m = new THREE.Mesh(w.v ? slabV : slabH, wallMat);
          m.position.set(w.x + tx * period - period / 2 + cell / 2, H / 2, w.z + tz * period - period / 2 + cell / 2);
          slabs.add(m);
        }
      }
    scene.add(slabs);
    // keep a lane clear for the camera
    const laneX = 0.4;
    slabs.children.forEach((m) => {
      if (Math.abs(m.position.x - laneX) < 1.4) m.visible = false;
    });

    // ceiling panels (emissive) on the same period, every other cell
    const panelGeo = new THREE.PlaneGeometry(1.2, 0.6);
    const panelMat = new THREE.MeshBasicMaterial({ color: "#fff6c8" });
    const panels: THREE.Mesh[] = [];
    for (let x = -period * 2.5; x < period * 2.5; x += cell * 2)
      for (let z = -period * 2.5; z < period * 2.5; z += cell * 2) {
        const p = new THREE.Mesh(panelGeo, panelMat);
        p.rotation.x = Math.PI / 2;
        p.position.set(x + cell / 2, H - 0.01, z + cell / 2);
        scene.add(p);
        panels.push(p);
      }

    scene.add(new THREE.AmbientLight("#cbb86a", 0.25));
    const lights = [0, 1, 2].map(() => {
      const l = new THREE.PointLight("#ffe9a8", 14, 22, 1.6);
      scene.add(l);
      return { l, f: flicker(l, 14, rnd) };
    });
    const tube = new THREE.PointLight("#fff2c0", 3, 8, 2);
    scene.add(tube);

    return {
      start: { x: laneX, z: 0 },
      eye: 1.55,
      speed: 0.55,
      sway: 0.25,
      period,
      textures,
      update(t, _dt, cam) {
        lights.forEach(({ l, f }, i) => {
          l.position.set(cam.position.x + (i - 1) * 7, H - 0.3, cam.position.z - 6 - i * 9);
          f(t);
        });
        tube.position.set(cam.position.x, H - 0.2, cam.position.z - 1.5);
        panelMat.color.setScalar(0.9 + Math.sin(t * 120) * 0.05 + (Math.sin(t * 3.1) > 0.97 ? -0.5 : 0));
      },
    };
  },

  /* ── poolrooms ── */
  poolrooms(scene, rnd) {
    const textures: THREE.Texture[] = [];
    const H = 5.2;
    scene.background = new THREE.Color("#bfe3e0");
    scene.fog = new THREE.FogExp2("#c6e6e3", 0.045 + rnd() * 0.015);

    const tileTx = paint(
      512,
      "#eef5f3",
      0.02,
      (c, s) => {
        c.strokeStyle = "rgba(120,160,160,0.45)";
        c.lineWidth = 4;
        for (let i = 0; i <= 8; i++) {
          c.beginPath();
          c.moveTo((i * s) / 8, 0);
          c.lineTo((i * s) / 8, s);
          c.stroke();
          c.beginPath();
          c.moveTo(0, (i * s) / 8);
          c.lineTo(s, (i * s) / 8);
          c.stroke();
        }
      },
      [8, 8],
      rnd,
    );
    textures.push(tileTx);
    const tileMat = new THREE.MeshStandardMaterial({ map: tileTx, roughness: 0.35, metalness: 0.05 });

    const S = 260;
    const basin = new THREE.Mesh(new THREE.PlaneGeometry(S, S), tileMat);
    basin.rotation.x = -Math.PI / 2;
    scene.add(basin);
    const ceil = new THREE.Mesh(
      new THREE.PlaneGeometry(S, S),
      new THREE.MeshStandardMaterial({ color: "#f4f8f7", roughness: 0.8 }),
    );
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = H;
    scene.add(ceil);

    // the water: a plane just above the floor; the normal map scrolls
    const waterN = paint(
      256,
      "#8080ff",
      0.0,
      (c, s) => {
        for (let i = 0; i < 40; i++) {
          const g = c.createRadialGradient(rnd() * s, rnd() * s, 0, rnd() * s, rnd() * s, 20 + rnd() * 60);
          g.addColorStop(0, "rgba(140,140,255,0.35)");
          g.addColorStop(1, "rgba(128,128,255,0)");
          c.fillStyle = g;
          c.fillRect(0, 0, s, s);
        }
      },
      [30, 30],
      rnd,
    );
    waterN.colorSpace = THREE.NoColorSpace;
    textures.push(waterN);
    const waterMat = new THREE.MeshStandardMaterial({
      color: "#4fb1b8",
      transparent: true,
      opacity: 0.72,
      roughness: 0.08,
      metalness: 0.35,
      normalMap: waterN,
      normalScale: new THREE.Vector2(0.25, 0.25),
    });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(S, S), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.55;
    scene.add(water);

    // columns on a grid, with one lane left open
    const cell = 7,
      N = 6,
      period = cell * N;
    const col = new THREE.BoxGeometry(1.1, H, 1.1);
    for (let x = -period * 2; x <= period * 2; x += cell)
      for (let z = -period * 2.5; z <= period * 2.5; z += cell) {
        if (Math.abs(x) < 2) continue;
        const m = new THREE.Mesh(col, tileMat);
        m.position.set(x, H / 2, z);
        scene.add(m);
      }
    // skylights
    const skyGeo = new THREE.PlaneGeometry(3, 3);
    const skyMat = new THREE.MeshBasicMaterial({ color: "#ffffff" });
    for (let x = -period * 2; x <= period * 2; x += cell * 2)
      for (let z = -period * 2.5; z <= period * 2.5; z += cell * 2) {
        const p = new THREE.Mesh(skyGeo, skyMat);
        p.rotation.x = Math.PI / 2;
        p.position.set(x + cell / 2, H - 0.01, z + cell / 2);
        scene.add(p);
      }
    scene.add(new THREE.HemisphereLight("#ffffff", "#5aa0a8", 1.1));
    const key = new THREE.PointLight("#ffffff", 30, 40, 1.4);
    scene.add(key);

    return {
      start: { x: 0, z: 0 },
      eye: 1.7,
      speed: 0.45,
      sway: 0.5,
      period,
      textures,
      update(t, _dt, cam) {
        waterN.offset.set(t * 0.01, t * 0.013);
        key.position.set(cam.position.x + 3, H - 0.4, cam.position.z - 10);
      },
    };
  },

  /* ── cistern ── */
  cistern(scene, rnd) {
    const textures: THREE.Texture[] = [];
    const H = 6;
    scene.background = new THREE.Color("#0a0f0e");
    scene.fog = new THREE.FogExp2("#0c1412", 0.075 + rnd() * 0.02);

    const stoneTx = paint(
      512,
      "#3b4038",
      0.18,
      (c, s) => {
        c.fillStyle = "rgba(0,0,0,0.35)";
        for (let y = 0; y < s; y += 64) {
          c.fillRect(0, y, s, 3);
          for (let x = (y / 64) % 2 ? 48 : 0; x < s; x += 96) c.fillRect(x, y, 3, 64);
        }
      },
      [2, 3],
      rnd,
    );
    textures.push(stoneTx);
    const stone = new THREE.MeshStandardMaterial({ map: stoneTx, roughness: 0.9 });

    const S = 240;
    const waterMat = new THREE.MeshStandardMaterial({ color: "#07100f", roughness: 0.04, metalness: 0.7 });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(S, S), waterMat);
    water.rotation.x = -Math.PI / 2;
    scene.add(water);
    const lid = new THREE.Mesh(new THREE.PlaneGeometry(S, S), stone);
    lid.rotation.x = Math.PI / 2;
    lid.position.y = H;
    scene.add(lid);

    // columns + vault ribs: a torus arc between neighbours on each axis
    const cell = 6,
      N = 6,
      period = cell * N;
    const colGeo = new THREE.CylinderGeometry(0.55, 0.65, H - 1.6, 12);
    const capGeo = new THREE.BoxGeometry(1.6, 0.4, 1.6);
    const ribGeo = new THREE.TorusGeometry(cell / 2, 0.28, 8, 20, Math.PI);
    for (let x = -period * 2; x <= period * 2; x += cell)
      for (let z = -period * 2.5; z <= period * 2.5; z += cell) {
        if (Math.abs(x) < 2) continue;
        const c = new THREE.Mesh(colGeo, stone);
        c.position.set(x, (H - 1.6) / 2, z);
        scene.add(c);
        const cap = new THREE.Mesh(capGeo, stone);
        cap.position.set(x, H - 1.4, z);
        scene.add(cap);
        const rz = new THREE.Mesh(ribGeo, stone);
        rz.position.set(x, H - 1.5, z + cell / 2);
        rz.rotation.y = Math.PI / 2;
        scene.add(rz);
        const rx = new THREE.Mesh(ribGeo, stone);
        rx.position.set(x + cell / 2, H - 1.5, z);
        scene.add(rx);
      }
    // the lane's own ribs, so the vault continues overhead
    for (let z = -period * 2.5; z <= period * 2.5; z += cell) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(cell * 0.7, 0.3, 8, 22, Math.PI), stone);
      r.position.set(0, H - 2.2, z);
      scene.add(r);
    }

    scene.add(new THREE.AmbientLight("#2c3d3a", 1.4));
    const far = new THREE.PointLight("#9fd4c8", 120, 80, 1.2);
    scene.add(far);
    const near = new THREE.PointLight("#6fa39a", 18, 20, 1.6);
    scene.add(near);
    const fl = flicker(far, 120, rnd);

    return {
      start: { x: 0, z: 0 },
      eye: 1.5,
      speed: 0.35,
      sway: 0.3,
      period,
      textures,
      update(t, _dt, cam) {
        far.position.set(cam.position.x, H - 2.4, cam.position.z - 34);
        near.position.set(cam.position.x, H - 2, cam.position.z - 3);
        fl(t);
        water.position.y = 0.3 + Math.sin(t * 0.7) * 0.01;
      },
    };
  },

  /* ── hotel ── */
  hotel(scene, rnd) {
    const textures: THREE.Texture[] = [];
    const H = 2.9,
      W = 2.6;
    scene.background = new THREE.Color("#1a0906");
    scene.fog = new THREE.FogExp2("#23100b", 0.085 + rnd() * 0.02);

    const carpetTx = paint(
      512,
      "#5a1612",
      0.08,
      (c, s) => {
        c.fillStyle = "#8a2a1c";
        for (let y = 0; y < s; y += 64)
          for (let x = (y / 64) % 2 ? 32 : 0; x < s; x += 64) {
            c.beginPath();
            c.arc(x + 32, y + 32, 18, 0, Math.PI * 2);
            c.fill();
          }
        c.strokeStyle = "rgba(230,180,90,0.5)";
        c.lineWidth = 6;
        c.strokeRect(20, 0, s - 40, s);
      },
      [1, 40],
      rnd,
    );
    const wallTx = paint(
      512,
      "#6e2a24",
      0.06,
      (c, s) => {
        c.fillStyle = "rgba(0,0,0,0.18)";
        for (let x = 0; x < s; x += 48) c.fillRect(x, 0, 6, s);
        c.fillStyle = "rgba(255,200,120,0.08)";
        for (let x = 24; x < s; x += 48) c.fillRect(x, 0, 3, s);
      },
      [12, 1],
      rnd,
    );
    textures.push(carpetTx, wallTx);

    const L = 260;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(W, L),
      new THREE.MeshStandardMaterial({ map: carpetTx, roughness: 1 }),
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    const ceil = new THREE.Mesh(
      new THREE.PlaneGeometry(W, L),
      new THREE.MeshStandardMaterial({ color: "#3a221c", roughness: 0.9 }),
    );
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = H;
    scene.add(ceil);
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTx, roughness: 0.9 });
    for (const side of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(L, H), wallMat);
      w.rotation.y = (side * Math.PI) / 2;
      w.position.set((-side * W) / 2, H / 2, 0);
      scene.add(w);
    }
    // doors + sconces every cell
    const cell = 5,
      period = cell * 8;
    const doorGeo = new THREE.BoxGeometry(0.08, 2.1, 0.95);
    const doorMat = new THREE.MeshStandardMaterial({ color: "#2a1410", roughness: 0.7 });
    const knobGeo = new THREE.SphereGeometry(0.035, 8, 8);
    const knobMat = new THREE.MeshStandardMaterial({ color: "#d8b86a", roughness: 0.3, metalness: 0.8 });
    const sconceGeo = new THREE.SphereGeometry(0.05, 10, 10);
    const sconceMat = new THREE.MeshBasicMaterial({ color: "#ffd9a0" });
    const shadeGeo = new THREE.CylinderGeometry(0.09, 0.05, 0.14, 10, 1, true);
    const shadeMat = new THREE.MeshStandardMaterial({ color: "#c9a06a", roughness: 0.6, side: THREE.DoubleSide });
    for (let z = -L / 2; z < L / 2; z += cell) {
      for (const side of [-1, 1]) {
        const d = new THREE.Mesh(doorGeo, doorMat);
        d.position.set(side * (W / 2 - 0.04), 1.05, z);
        scene.add(d);
        const k = new THREE.Mesh(knobGeo, knobMat);
        k.position.set(side * (W / 2 - 0.1), 1.0, z + 0.36);
        scene.add(k);
        const s = new THREE.Mesh(sconceGeo, sconceMat);
        s.position.set(side * (W / 2 - 0.12), 2.0, z + cell / 2);
        scene.add(s);
        const sh = new THREE.Mesh(shadeGeo, shadeMat);
        sh.position.set(side * (W / 2 - 0.12), 2.03, z + cell / 2);
        scene.add(sh);
      }
    }
    scene.add(new THREE.AmbientLight("#5a2a20", 0.5));
    const lamps = [0, 1, 2, 3].map(() => {
      const l = new THREE.PointLight("#ffb060", 5, 7, 1.8);
      scene.add(l);
      return { l, f: flicker(l, 5, rnd) };
    });

    return {
      start: { x: 0, z: 0 },
      eye: 1.55,
      speed: 0.6,
      sway: 0.12,
      period,
      textures,
      update(t, _dt, cam) {
        lamps.forEach(({ l, f }, i) => {
          const z = Math.floor(cam.position.z / cell) * cell - (i - 1) * cell + cell / 2;
          l.position.set(i % 2 ? W / 2 - 0.2 : -W / 2 + 0.2, 2.05, z);
          f(t);
        });
      },
    };
  },

  /* ── garage ── */
  garage(scene, rnd) {
    const textures: THREE.Texture[] = [];
    const H = 2.6;
    scene.background = new THREE.Color("#141412");
    scene.fog = new THREE.FogExp2("#1b1a16", 0.07 + rnd() * 0.02);

    const concTx = paint(
      512,
      "#5c5b56",
      0.14,
      (c, s) => {
        c.fillStyle = "rgba(255,210,80,0.75)";
        c.fillRect(0, s * 0.48, s, 10);
        for (let i = 0; i < 12; i++) {
          const g = c.createRadialGradient(rnd() * s, rnd() * s, 0, rnd() * s, rnd() * s, 40 + rnd() * 80);
          g.addColorStop(0, "rgba(0,0,0,0.3)");
          g.addColorStop(1, "rgba(0,0,0,0)");
          c.fillStyle = g;
          c.fillRect(0, 0, s, s);
        }
      },
      [50, 50],
      rnd,
    );
    const pillarTx = paint(
      256,
      "#6a6964",
      0.12,
      (c, s) => {
        c.fillStyle = "rgba(255,200,60,0.8)";
        c.fillRect(0, s * 0.55, s, s * 0.08);
      },
      [1, 1],
      rnd,
    );
    textures.push(concTx, pillarTx);

    const S = 260;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(S, S),
      new THREE.MeshStandardMaterial({ map: concTx, roughness: 0.6, metalness: 0.1 }),
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    const ceil = new THREE.Mesh(
      new THREE.PlaneGeometry(S, S),
      new THREE.MeshStandardMaterial({ color: "#3d3c38", roughness: 1 }),
    );
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = H;
    scene.add(ceil);

    const cell = 8,
      N = 5,
      period = cell * N;
    const pil = new THREE.BoxGeometry(0.7, H, 0.7);
    const pilMat = new THREE.MeshStandardMaterial({ map: pillarTx, roughness: 0.9 });
    for (let x = -period * 2; x <= period * 2; x += cell)
      for (let z = -period * 2.5; z <= period * 2.5; z += cell) {
        if (Math.abs(x) < 2) continue;
        const m = new THREE.Mesh(pil, pilMat);
        m.position.set(x, H / 2, z);
        scene.add(m);
      }
    // pipes along the ceiling
    const pipeGeo = new THREE.CylinderGeometry(0.12, 0.12, S, 10);
    const pipeMat = new THREE.MeshStandardMaterial({ color: "#4a4844", roughness: 0.5, metalness: 0.6 });
    for (const x of [-3.2, -2.7, 3.4]) {
      const p = new THREE.Mesh(pipeGeo, pipeMat);
      p.rotation.x = Math.PI / 2;
      p.position.set(x, H - 0.25, 0);
      scene.add(p);
    }
    // sodium strips
    const stripGeo = new THREE.BoxGeometry(0.1, 0.06, 1.2);
    const stripMat = new THREE.MeshBasicMaterial({ color: "#ffc766" });
    for (let z = -period * 2.5; z <= period * 2.5; z += cell * 1.5) {
      const s = new THREE.Mesh(stripGeo, stripMat);
      s.position.set(2.4, H - 0.03, z);
      scene.add(s);
    }
    scene.add(new THREE.AmbientLight("#6a5a40", 0.9));
    const lamps = [0, 1, 2].map(() => {
      const l = new THREE.PointLight("#ffb347", 26, 22, 1.5);
      scene.add(l);
      return { l, f: flicker(l, 26, rnd) };
    });

    return {
      start: { x: 0, z: 0 },
      eye: 1.5,
      speed: 0.5,
      sway: 0.4,
      period,
      textures,
      update(t, _dt, cam) {
        lamps.forEach(({ l, f }, i) => {
          const z = Math.floor(cam.position.z / (cell * 1.5)) * (cell * 1.5) - (i - 1) * cell * 1.5;
          l.position.set(2.4, H - 0.2, z);
          f(t);
        });
      },
    };
  },

  /* ── utility: Level 2, Abandoned Utility Halls ── */
  utility(scene, rnd) {
    const textures: THREE.Texture[] = [];
    const H = 2.5,
      W = 2.3;
    scene.background = new THREE.Color("#120a07");
    scene.fog = new THREE.FogExp2("#1c0f0a", 0.1 + rnd() * 0.02);

    const concTx = paint(
      512,
      "#4f4a44",
      0.16,
      (c, s) => {
        // water marks running down, and a painted dado line
        for (let i = 0; i < 14; i++) {
          const x = rnd() * s,
            w = 6 + rnd() * 26;
          const g = c.createLinearGradient(0, 0, 0, s);
          g.addColorStop(0, "rgba(20,12,6,0.45)");
          g.addColorStop(1, "rgba(20,12,6,0)");
          c.fillStyle = g;
          c.fillRect(x, 0, w, s * (0.4 + rnd() * 0.6));
        }
        c.fillStyle = "rgba(150,40,24,0.55)";
        c.fillRect(0, s * 0.62, s, 10);
      },
      [40, 1],
      rnd,
    );
    const floorTx = paint(
      512,
      "#3a3632",
      0.2,
      (c, s) => {
        c.fillStyle = "rgba(0,0,0,0.3)";
        for (let i = 0; i < 9; i++) c.fillRect(0, (i * s) / 8, s, 3);
        for (let i = 0; i < 10; i++) {
          const g = c.createRadialGradient(rnd() * s, rnd() * s, 0, rnd() * s, rnd() * s, 30 + rnd() * 70);
          g.addColorStop(0, "rgba(10,6,4,0.5)");
          g.addColorStop(1, "rgba(10,6,4,0)");
          c.fillStyle = g;
          c.fillRect(0, 0, s, s);
        }
      },
      [1, 60],
      rnd,
    );
    textures.push(concTx, floorTx);

    const L = 260;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(W, L),
      new THREE.MeshStandardMaterial({ map: floorTx, roughness: 0.55, metalness: 0.15 }),
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    const ceil = new THREE.Mesh(
      new THREE.PlaneGeometry(W, L),
      new THREE.MeshStandardMaterial({ color: "#2a2623", roughness: 1 }),
    );
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = H;
    scene.add(ceil);
    const wallMat = new THREE.MeshStandardMaterial({ map: concTx, roughness: 0.95 });
    for (const side of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(L, H), wallMat);
      w.rotation.y = (side * Math.PI) / 2;
      w.position.set((-side * W) / 2, H / 2, 0);
      scene.add(w);
    }

    // pipe runs: a bundle on each wall and three overhead, different gauges
    const rust = new THREE.MeshStandardMaterial({ color: "#6b3a22", roughness: 0.55, metalness: 0.7 });
    const steel = new THREE.MeshStandardMaterial({ color: "#5d605f", roughness: 0.4, metalness: 0.8 });
    const lag = new THREE.MeshStandardMaterial({ color: "#8d8672", roughness: 0.95 });
    const runs: [number, number, number, THREE.Material][] = [
      [-W / 2 + 0.14, 2.05, 0.11, rust],
      [-W / 2 + 0.1, 1.72, 0.07, steel],
      [-W / 2 + 0.2, 0.42, 0.16, lag],
      [W / 2 - 0.12, 1.95, 0.09, steel],
      [W / 2 - 0.17, 1.55, 0.13, rust],
      [W / 2 - 0.09, 0.9, 0.05, rust],
      [-0.45, H - 0.14, 0.1, lag],
      [0.1, H - 0.1, 0.06, steel],
      [0.5, H - 0.17, 0.13, rust],
    ];
    for (const [x, y, r, mat] of runs) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 10), mat);
      p.rotation.x = Math.PI / 2;
      p.position.set(x, y, 0);
      scene.add(p);
    }
    // flanges, brackets and caged warning lamps on the cell period
    const cell = 4,
      period = cell * 8;
    const flangeGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.06, 12);
    const bracketGeo = new THREE.BoxGeometry(W, 0.05, 0.08);
    const lampGeo = new THREE.SphereGeometry(0.07, 10, 10);
    const lampMat = new THREE.MeshBasicMaterial({ color: "#ff5a36" });
    const flanges = new THREE.InstancedMesh(flangeGeo, rust, Math.ceil(L / cell) * 2);
    const brackets = new THREE.InstancedMesh(bracketGeo, steel, Math.ceil(L / cell));
    const m4 = new THREE.Matrix4(),
      q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)),
      one = new THREE.Vector3(1, 1, 1);
    let fi = 0,
      bi = 0;
    for (let z = -L / 2; z < L / 2; z += cell) {
      flanges.setMatrixAt(fi++, m4.compose(new THREE.Vector3(-W / 2 + 0.14, 2.05, z + rnd() * 0.6), q, one));
      flanges.setMatrixAt(fi++, m4.compose(new THREE.Vector3(W / 2 - 0.17, 1.55, z + 1.5 + rnd() * 0.6), q, one));
      brackets.setMatrixAt(bi++, m4.makeTranslation(0, H - 0.28, z));
      if (Math.round(z / cell) % 2 === 0) {
        const l = new THREE.Mesh(lampGeo, lampMat);
        l.position.set(W / 2 - 0.3, H - 0.32, z + cell / 2);
        scene.add(l);
      }
    }
    scene.add(flanges, brackets);

    // steam: a few soft sprites drifting across the lane
    const puffTx = paint(
      128,
      "rgba(0,0,0,0)",
      0,
      (c, s) => {
        c.clearRect(0, 0, s, s);
        const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
        g.addColorStop(0, "rgba(255,230,210,0.5)");
        g.addColorStop(1, "rgba(255,230,210,0)");
        c.fillStyle = g;
        c.fillRect(0, 0, s, s);
      },
      [1, 1],
      rnd,
    );
    textures.push(puffTx);
    const puffs = Array.from({ length: 7 }, (_, i) => {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: puffTx, transparent: true, opacity: 0.16, depthWrite: false }),
      );
      sp.scale.setScalar(1.6 + rnd() * 1.6);
      scene.add(sp);
      return { sp, off: i * 4.5 + rnd() * 3, x: (rnd() - 0.5) * 1.4, ph: rnd() * 6 };
    });

    scene.add(new THREE.AmbientLight("#6a3a2a", 0.55));
    const lamps = [0, 1, 2].map(() => {
      const l = new THREE.PointLight("#ff5a30", 7, 9, 1.7);
      scene.add(l);
      return { l, f: flicker(l, 7, rnd) };
    });
    const work = new THREE.PointLight("#ffd0a0", 2.2, 6, 2);
    scene.add(work);

    return {
      start: { x: 0, z: 0 },
      eye: 1.5,
      speed: 0.55,
      sway: 0.1,
      period,
      textures,
      update(t, _dt, cam) {
        lamps.forEach(({ l, f }, i) => {
          const z = Math.floor(cam.position.z / (cell * 2)) * (cell * 2) - (i - 1) * cell * 2 + cell / 2;
          l.position.set(W / 2 - 0.35, H - 0.4, z);
          f(t);
        });
        work.position.set(cam.position.x, 1.7, cam.position.z - 1);
        puffs.forEach(({ sp, off, x, ph }) => {
          const k = (t * 0.35 + off) % 30;
          sp.position.set(x + Math.sin(t * 0.4 + ph) * 0.3, 0.5 + (k / 30) * 1.6, cam.position.z - 2 - k);
          (sp.material as THREE.SpriteMaterial).opacity = 0.2 * Math.sin((k / 30) * Math.PI);
        });
      },
    };
  },

  /* ── lightsout: Level 6, Lights Out ── */
  lightsout(scene, rnd) {
    const textures: THREE.Texture[] = [];
    const H = 2.8;
    scene.background = new THREE.Color("#000000");
    scene.fog = new THREE.FogExp2("#000000", 0.13 + rnd() * 0.02);

    const wallTx = paint(
      512,
      "#8d8a80",
      0.12,
      (c, s) => {
        c.fillStyle = "rgba(0,0,0,0.25)";
        for (let y = 0; y < s; y += 128) c.fillRect(0, y, s, 3);
        for (let i = 0; i < 10; i++) {
          const g = c.createRadialGradient(rnd() * s, rnd() * s, 0, rnd() * s, rnd() * s, 30 + rnd() * 90);
          g.addColorStop(0, "rgba(30,26,20,0.4)");
          g.addColorStop(1, "rgba(30,26,20,0)");
          c.fillStyle = g;
          c.fillRect(0, 0, s, s);
        }
      },
      [2, 1],
      rnd,
    );
    const floorTx = paint(
      512,
      "#6f6c64",
      0.2,
      (c, s) => {
        c.strokeStyle = "rgba(0,0,0,0.4)";
        c.lineWidth = 3;
        for (let i = 0; i <= 4; i++) {
          c.beginPath();
          c.moveTo((i * s) / 4, 0);
          c.lineTo((i * s) / 4, s);
          c.stroke();
          c.beginPath();
          c.moveTo(0, (i * s) / 4);
          c.lineTo(s, (i * s) / 4);
          c.stroke();
        }
      },
      [50, 50],
      rnd,
    );
    textures.push(wallTx, floorTx);

    const S = 240;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(S, S),
      new THREE.MeshStandardMaterial({ map: floorTx, roughness: 0.85 }),
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    const ceil = new THREE.Mesh(
      new THREE.PlaneGeometry(S, S),
      new THREE.MeshStandardMaterial({ color: "#55534d", roughness: 1 }),
    );
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = H;
    scene.add(ceil);

    const cell = 5,
      N = 8,
      period = cell * N,
      laneX = 0.4;
    const { slabs } = maze(rnd, cell, N, H, laneX, 2, 2);
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTx, roughness: 0.95 });
    scene.add(
      instanced(
        new THREE.BoxGeometry(cell, H, 0.3),
        wallMat,
        slabs.filter((w) => !w.v).map((w) => [w.x, H / 2, w.z]),
      ),
    );
    scene.add(
      instanced(
        new THREE.BoxGeometry(0.3, H, cell),
        wallMat,
        slabs.filter((w) => w.v).map((w) => [w.x, H / 2, w.z]),
      ),
    );

    // the torch: a spot riding the camera, a little late and never quite steady
    const torch = new THREE.SpotLight("#fff1d6", 60, 26, 0.42, 0.55, 1.3);
    scene.add(torch, torch.target);
    const spill = new THREE.PointLight("#ffe9c8", 0.5, 3, 2);
    scene.add(spill);
    // an exit sign that keeps its distance
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.16, 0.04),
      new THREE.MeshBasicMaterial({ color: "#ff2616", fog: false }),
    );
    scene.add(sign);
    const glow = new THREE.PointLight("#ff2616", 4, 9, 1.8);
    scene.add(glow);
    let until = 0,
      mode = 1;

    return {
      start: { x: laneX, z: 0 },
      eye: 1.55,
      speed: 0.4,
      sway: 0.2,
      period,
      textures,
      update(t, _dt, cam) {
        if (t > until) {
          const r = rnd();
          mode = r < 0.07 ? 0 : r < 0.16 ? 0.35 : 1; // sometimes it dies outright
          until = t + (mode === 1 ? 1 + rnd() * 3 : mode === 0 ? 0.25 + rnd() * 0.5 : 0.05 + rnd() * 0.15);
        }
        torch.intensity = 60 * mode;
        torch.position.set(cam.position.x + 0.22, cam.position.y - 0.25, cam.position.z + 0.1);
        torch.target.position.set(
          cam.position.x + Math.sin(t * 0.6) * 1.1,
          1.2 + Math.sin(t * 0.43) * 0.5,
          cam.position.z - 8,
        );
        spill.position.copy(cam.position);
        spill.intensity = 0.5 * mode;
        sign.position.set(laneX, H - 0.35, cam.position.z - 21);
        glow.position.set(laneX, H - 0.5, cam.position.z - 20.5);
      },
    };
  },

  /* ── neon: Level 6.2, The Neon Maze ── */
  neon(scene, rnd) {
    const textures: THREE.Texture[] = [];
    const H = 3.1;
    scene.background = new THREE.Color("#05020d");
    scene.fog = new THREE.FogExp2("#0c0424", 0.02 + rnd() * 0.005);

    // black glass underfoot: see-through enough to carry a mirror of the tubes below it
    const floorTx = paint(
      512,
      "#0a0714",
      0.03,
      (c, s) => {
        c.strokeStyle = "rgba(170,120,255,0.6)";
        c.lineWidth = 3;
        for (let i = 0; i <= 4; i++) {
          c.beginPath();
          c.moveTo((i * s) / 4, 0);
          c.lineTo((i * s) / 4, s);
          c.stroke();
          c.beginPath();
          c.moveTo(0, (i * s) / 4);
          c.lineTo(s, (i * s) / 4);
          c.stroke();
        }
      },
      [80, 80],
      rnd,
    );
    textures.push(floorTx);
    const S = 260;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(S, S),
      new THREE.MeshStandardMaterial({
        map: floorTx,
        roughness: 0.12,
        metalness: 0.85,
        transparent: true,
        opacity: 0.78,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const cell = 6,
      N = 8,
      period = cell * N,
      laneX = 0.4;
    const { slabs } = maze(rnd, cell, N, H, laneX, 1, 2);
    const glass = new THREE.MeshStandardMaterial({
      color: "#161030",
      emissive: "#150b36",
      emissiveIntensity: 0.9,
      roughness: 0.3,
      metalness: 0.6,
    });
    const hs = slabs.filter((w) => !w.v),
      vs = slabs.filter((w) => w.v);
    scene.add(
      instanced(
        new THREE.BoxGeometry(cell, H, 0.3),
        glass,
        hs.map((w) => [w.x, H / 2, w.z]),
      ),
    );
    scene.add(
      instanced(
        new THREE.BoxGeometry(0.3, H, cell),
        glass,
        vs.map((w) => [w.x, H / 2, w.z]),
      ),
    );

    // every wall is edged in one of three colours; each tube is drawn again below the glass as its reflection
    const COLORS = ["#27e8ff", "#ff2bd1", "#ff7a3a"];
    const mats = COLORS.map((c) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false }));
    const ys = [H - 0.06, 0.07, 1.55, -0.07, -(H - 0.06), -1.55];
    COLORS.forEach((_, ci) => {
      const pick = (list: typeof slabs) => list.filter((w) => w.c === ci);
      const tubeH = new THREE.BoxGeometry(cell - 0.1, 0.09, 0.07),
        tubeV = new THREE.BoxGeometry(0.07, 0.09, cell - 0.1);
      const ph: [number, number, number][] = [],
        pv: [number, number, number][] = [];
      for (const w of pick(hs))
        for (const y of ys)
          for (const side of [-1, 1]) {
            if (Math.abs(y) === 1.55 && !w.mid) continue; // only some walls get the waist line
            ph.push([w.x, y, w.z + side * 0.18]);
          }
      for (const w of pick(vs))
        for (const y of ys)
          for (const side of [-1, 1]) {
            if (Math.abs(y) === 1.55 && !w.mid) continue;
            pv.push([w.x + side * 0.18, y, w.z]);
          }
      if (ph.length) scene.add(instanced(tubeH, mats[ci], ph));
      if (pv.length) scene.add(instanced(tubeV, mats[ci], pv));
    });

    // gates over the lane, one every two cells, so the drift reads as speed
    const gateN = Math.ceil(S / (cell * 2));
    COLORS.forEach((_, ci) => {
      const posts: [number, number, number][] = [],
        bars: [number, number, number][] = [];
      for (let g = 0; g < gateN; g++) {
        if (g % 3 !== ci) continue;
        const z = -S / 2 + g * cell * 2;
        for (const y of [1.5, -1.5]) {
          posts.push([laneX - 1.55, y, z], [laneX + 1.55, y, z]);
        }
        bars.push([laneX, 3, z], [laneX, -3, z]);
      }
      scene.add(instanced(new THREE.BoxGeometry(0.07, 3, 0.07), mats[ci], posts));
      scene.add(instanced(new THREE.BoxGeometry(3.17, 0.07, 0.07), mats[ci], bars));
    });

    // the lane: two rails, and signals that race down them like impulses along an axon
    const railMat = new THREE.MeshBasicMaterial({ color: "#6a4be0", toneMapped: false });
    for (const side of [-1, 1]) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, S), railMat);
      r.position.set(laneX + side * 1.15, 0.012, 0);
      scene.add(r);
    }
    const pulseGeo = new THREE.BoxGeometry(0.05, 0.04, 1.6);
    const pulses = Array.from({ length: 12 }, (_, i) => {
      const m = new THREE.Mesh(pulseGeo, mats[i % 3]);
      scene.add(m);
      return { m, side: i % 2 ? 1 : -1, v: 9 + rnd() * 14, off: rnd() * 90 };
    });
    // motes hanging in the air
    const dust = new THREE.BufferGeometry();
    const P = new Float32Array(600 * 3);
    for (let i = 0; i < 600; i++) {
      P[i * 3] = (rnd() - 0.5) * 30;
      P[i * 3 + 1] = rnd() * 6;
      P[i * 3 + 2] = -rnd() * period;
    }
    dust.setAttribute("position", new THREE.BufferAttribute(P, 3));
    const motes = [0, -period].map((dz) => {
      const pts = new THREE.Points(
        dust,
        new THREE.PointsMaterial({ color: "#b9a4ff", size: 0.035, transparent: true, opacity: 0.7, depthWrite: false }),
      );
      pts.position.z = dz;
      scene.add(pts);
      return pts;
    });

    scene.add(new THREE.AmbientLight("#5a3fc0", 1.6));
    const a = new THREE.PointLight("#27e8ff", 60, 34, 1.4);
    const b = new THREE.PointLight("#ff2bd1", 60, 34, 1.4);
    const c = new THREE.PointLight("#ff7a3a", 10, 16, 1.6);
    scene.add(a, b, c);

    return {
      start: { x: laneX, z: 0 },
      eye: 1.6,
      speed: 2.6,
      sway: 0.25,
      period,
      textures,
      update(t, _dt, cam) {
        a.position.set(cam.position.x - 5, 2.4, cam.position.z - 7);
        b.position.set(cam.position.x + 5, 2.4, cam.position.z - 13);
        c.position.set(cam.position.x, 0.6, cam.position.z - 3);
        a.intensity = 60 * (0.8 + Math.sin(t * 1.3) * 0.2);
        b.intensity = 60 * (0.8 + Math.sin(t * 1.1 + 2) * 0.2);
        // the whole maze breathes; every few seconds one colour drops out for a beat
        mats.forEach((m, i) => {
          const dip = Math.sin(t * 0.9 + i * 2.1) > 0.985 ? 0.25 : 1;
          m.color.set(COLORS[i]).multiplyScalar((0.85 + Math.sin(t * 2.2 + i * 2.1) * 0.15) * dip);
        });
        pulses.forEach(({ m, side, v, off }) => {
          m.position.set(laneX + side * 1.15, 0.03, cam.position.z + 6 - ((t * v + off) % 90));
        });
        motes.forEach((pts, i) => {
          pts.position.z = Math.floor(cam.position.z / period) * period + (i ? 0 : period);
        });
      },
    };
  },
};
