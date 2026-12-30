// Extracts the six About objects from the room model into one small file for the About stage.
//   node site/scripts/about-objects.mjs
// Reads  public/room/gl/room.glb (never written).
// Writes site/public/models/about/objects.glb: one top-level node per field (devices, wearables,
// bcis, software, research, dashboards), each centred on its own bounding-box centre, with
// extras { source, size: [x, y, z], radius } so the scene can normalise scale.
// The room's light-map UVs (TEXCOORD_1) are dropped: the About lights these objects for real.
// TEXCOORD_0 stays (keepAttributes): the screens have no texture in the file, the scene draws them.
// Tools come from .work/tools (gltf-transform, meshoptimizer), as in scripts/room/*.
import { createRequire } from "node:module";
import { mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "../..");
const require = createRequire(path.join(ROOT, ".work/tools/package.json"));
const { NodeIO } = require("@gltf-transform/core");
const { ALL_EXTENSIONS } = require("@gltf-transform/extensions");
const { prune, dedup, meshopt, getBounds } = require("@gltf-transform/functions");
const { MeshoptDecoder, MeshoptEncoder } = require("meshoptimizer");

const SRC = path.join(ROOT, "public/room/gl/room.glb");
const OUT = path.join(ROOT, "site/public/models/about/objects.glb");

/** field (FIELDS in components/sections/aboutPhases.ts, lower-cased) -> node name in room.glb */
const OBJECTS = [
  ["devices", "reaction_timer"],
  ["wearables", "helmet"],
  ["bcis", "eeg_headset"],
  ["software", "laptop"],
  ["research", "teer_device"],
  ["dashboards", "monitor"],
];

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

/**
 * In the room the headset hangs on the monitor and its leads run down to the desk, about as long
 * again as the headset is tall. Floating alone those straight leads read as a stalk and halve the
 * headset's size, so they are cut a few centimetres below the lowest electrode (room metres, world Y).
 */
const TRIM_BELOW = { eeg_headset: 1.035 };

/** Drops every triangle of the node's own mesh that lies wholly below world height y. */
function trimBelow(node, y) {
  const m = node.getWorldMatrix();
  const v = [0, 0, 0];
  const wy = (acc, i) => {
    acc.getElement(i, v);
    return m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13];
  };
  let dropped = 0;
  for (const prim of node.getMesh()?.listPrimitives() ?? []) {
    const pos = prim.getAttribute("POSITION");
    const idx = prim.getIndices();
    const ys = Array.from({ length: pos.getCount() }, (_, i) => wy(pos, i));
    const src = idx.getArray();
    const keep = [];
    for (let t = 0; t < src.length; t += 3) {
      const a = src[t],
        b = src[t + 1],
        c = src[t + 2];
      if (ys[a] < y && ys[b] < y && ys[c] < y) dropped++;
      else keep.push(a, b, c);
    }
    const out = pos.getCount() > 65535 ? new Uint32Array(keep) : new Uint16Array(keep);
    idx.setArray(out);
  }
  return dropped;
}

const doc = await io.read(SRC);
const root = doc.getRoot();
const oldScene = root.listScenes()[0];
const scene = doc.createScene("about");

for (const [field, name] of OBJECTS) {
  const src = oldScene.listChildren().find((n) => n.getName() === name);
  if (!src) throw new Error(`room.glb has no top-level node "${name}"`);
  if (TRIM_BELOW[name] !== undefined)
    console.log(`  ${name}: trimmed ${trimBelow(src, TRIM_BELOW[name])} triangles below y=${TRIM_BELOW[name]}`);
  oldScene.removeChild(src);
  const wrap = doc.createNode(field);
  wrap.addChild(src);
  scene.addChild(wrap);
  // the source node is top-level, so its local transform is its world transform
  const { min, max } = getBounds(wrap);
  const c = [0, 1, 2].map((i) => (min[i] + max[i]) / 2);
  const t = src.getTranslation();
  src.setTranslation([t[0] - c[0], t[1] - c[1], t[2] - c[2]]);
  const size = [0, 1, 2].map((i) => +(max[i] - min[i]).toFixed(5));
  const radius = +(Math.hypot(...size) / 2).toFixed(5);
  wrap.setExtras({ source: name, size, radius });
}

// everything else in the room goes
for (const s of root.listScenes()) {
  if (s === scene) continue;
  const drop = [];
  s.traverse((n) => drop.push(n));
  for (const n of drop) n.dispose();
  s.dispose();
}
for (const n of root.listNodes()) {
  // anything not under the new scene (orphans left by the room's own export)
  let inScene = false;
  scene.traverse((x) => {
    if (x === n) inScene = true;
  });
  if (!inScene) n.dispose();
}
root.setDefaultScene(scene);

// light-map UVs and room bookkeeping are not used standalone
for (const mesh of root.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const uv1 = prim.getAttribute("TEXCOORD_1");
    if (uv1) prim.setAttribute("TEXCOORD_1", null);
  }
}
scene.traverse((n) => {
  const ex = n.getExtras() ?? {};
  if ("atlas" in ex || "live" in ex || "prop" in ex) {
    const rest = { ...ex };
    delete rest.atlas;
    delete rest.live;
    delete rest.prop;
    n.setExtras(rest);
  }
});

await doc.transform(
  prune({ keepExtras: true, keepAttributes: true }),
  dedup(),
  meshopt({ encoder: MeshoptEncoder, level: "medium" }),
);

mkdirSync(path.dirname(OUT), { recursive: true });
await io.write(OUT, doc);

const r = root;
console.log(`wrote ${path.relative(ROOT, OUT)}: ${(statSync(OUT).size / 1024).toFixed(1)} KB`);
console.log(
  `  nodes ${scene
    .listChildren()
    .map(
      (n) =>
        `${n.getName()}(${n.getExtras().source} ${n
          .getExtras()
          .size.map((v) => v.toFixed(3))
          .join("x")})`,
    )
    .join(", ")}`,
);
console.log(
  `  meshes ${r.listMeshes().length}, materials ${r.listMaterials().length} [${r
    .listMaterials()
    .map((m) => m.getName())
    .join(", ")}], textures ${r.listTextures().length}`,
);
console.log(
  `  extensions ${r
    .listExtensionsUsed()
    .map((e) => e.extensionName)
    .join(", ")}`,
);
