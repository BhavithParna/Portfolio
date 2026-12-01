// Look pass 9: raw Blender glb -> web glb. Textures to WebP (per-texture size and quality), unused UV0
// dropped, quantisation, EXT_meshopt_compression. Run by lib/export.py, or by hand:
//   node room-src/tools/optimize_glb.cjs <tools dir with node_modules> <in.glb> <out.glb> [--report]
// Options come from the OPT object below (and ROOM_GLB_OPT, a JSON override, for experiments).
const { createRequire } = require('module');
const path = require('path');
const [, , toolsDir, input, output] = process.argv;
const asRe = (t) => t.map(([p, a, b]) => [p instanceof RegExp ? p : new RegExp(p), a, b]);
const req = createRequire(path.join(path.resolve(toolsDir), 'package.json'));
const core = req('@gltf-transform/core');
const ext = req('@gltf-transform/extensions');
const fn = req('@gltf-transform/functions');
const sharp = req('sharp');
const { MeshoptEncoder } = req('meshoptimizer');

const OPT = Object.assign({
  // [image name pattern, max side px, WebP quality]; first match wins
  textures: [
    [/^paper_prints$/, 2048, 80],      // CV, wall prints, project-book spines: small type
    [/^luca_photos$/, 1536, 76],       // 1536 px for prints on a cork board
    [/^print_/, 1024, 80],
    [/^walls$/, 2304, 78],             // 376 px/m drawn, ~280 px/m shipped: wallpaper, soft by design
    [/^(desk|floor)$/, 2048, 76],
    [/^cardboard_box/, 512, 78],       // 0.4 m boxes, never closer than ~1 m
    [/^vintage_day_bed/, 1024, 70],
    [/^ClassicNight/, 1024, 76],
    [/./, 1024, 76],
  ],
  posBits: 12, normalBits: 8, uv0Bits: 14, uv1Bits: 12, colorBits: 8,
  dropUnusedUv0: true,
}, process.env.ROOM_GLB_OPT ? JSON.parse(process.env.ROOM_GLB_OPT) : {});
OPT.textures = asRe(OPT.textures);

(async () => {
  await MeshoptEncoder.ready;
  const io = new core.NodeIO().registerExtensions(ext.ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
  const doc = await io.read(input);
  const root = doc.getRoot();
  const report = [];

  for (const tex of root.listTextures()) {
    const name = tex.getName() || tex.getURI();
    const [, maxSide, quality] = OPT.textures.find(([re]) => re.test(name));
    const src = Buffer.from(tex.getImage());
    const img = sharp(src);
    const meta = await img.metadata();
    const scale = Math.min(1, maxSide / Math.max(meta.width, meta.height));
    const w = Math.round(meta.width * scale), h = Math.round(meta.height * scale);
    const out = await sharp(src).resize(w, h, { kernel: 'lanczos3' }).webp({ quality, effort: 6, smartSubsample: false }).toBuffer();
    tex.setImage(new Uint8Array(out)).setMimeType('image/webp');
    report.push(`${name}: ${meta.width}x${meta.height} ${src.length} B -> ${w}x${h} webp q${quality} ${out.length} B`);
  }
  doc.createExtension(ext.EXTTextureWebP).setRequired(true);

  if (OPT.dropUnusedUv0) {
    // TEXCOORD_0 is only read through a base-colour map; untextured finishes use vertex colours
    // Never on a node the viewer textures or re-materials at runtime: live / screen / mat extras
    // (screens get canvas textures, the sky dome gets sky.jpg), or the sky backdrop itself.
    let dropped = 0, kept = 0;
    for (const node of root.listNodes()) {
      const mesh = node.getMesh();
      if (!mesh) continue;
      const ex = node.getExtras() || {};
      const runtime = ex.live || ex.screen || ex.mat || node.getName() === 'sky_backdrop' || mesh.getName() === 'sky_backdrop';
      for (const prim of mesh.listPrimitives()) {
        const m = prim.getMaterial();
        if (m && !runtime && !m.getBaseColorTexture() && !m.getNormalTexture() && !m.getEmissiveTexture() &&
            !m.getOcclusionTexture() && !m.getMetallicRoughnessTexture() && prim.getAttribute('TEXCOORD_0')) {
          prim.setAttribute('TEXCOORD_0', null);
          dropped++;
        } else if (runtime) kept++;
      }
    }
    report.push(`dropped TEXCOORD_0 from ${dropped} untextured static primitives (kept on ${kept} runtime-textured ones)`);
  }

  await doc.transform(
    fn.reorder({ encoder: MeshoptEncoder, target: 'size' }),
    fn.quantize({ pattern: /^(POSITION|NORMAL|COLOR_0)$/, quantizePosition: OPT.posBits, quantizeNormal: OPT.normalBits,
                  quantizeColor: OPT.colorBits, quantizeTexcoord: OPT.uv0Bits }),
    fn.quantize({ pattern: /^TEXCOORD_0$/, quantizeTexcoord: OPT.uv0Bits }),
    fn.quantize({ pattern: /^TEXCOORD_1$/, quantizeTexcoord: OPT.uv1Bits }),
  );
  doc.createExtension(ext.EXTMeshoptCompression).setRequired(true)
    .setEncoderOptions({ method: ext.EXTMeshoptCompression.EncoderMethod.FILTER });
  await io.write(output, doc);
  if (process.argv.includes('--report')) console.log(report.join('\n'));
})().catch((e) => { console.error(e); process.exit(1); });
