"""End-to-end proof of the bake path on a 3 m test room.

    cd "/home/bhavith/Documents/An Experiment"
    flock /tmp/room-gpu.lock /usr/bin/blender -b -P room-src/selftest.py

Builds floor, two walls with a window, a ceiling, a desk with small props (one metal, one
glossy), a 2700 K lamp and a dusk sky plane; unwraps one light-map atlas; bakes it, denoises,
encodes it for the web; exports selftest.glb + cameras + manifest; renders the same camera in
Cycles; screenshots the three.js viewer in headless Chrome and compares (SSIM).
Exits 0 only if every check passes.

Environment: SELFTEST_SIZE (1024), SELFTEST_SAMPLES (bake spp, 256), SELFTEST_STILL_SAMPLES (256),
SELFTEST_BROWSER (1; 0 skips the browser comparison), SELFTEST_TAG (suffix: with a tag, every
output, including the glb, manifest and light map, stays in .work/selftest<TAG>/ and public/ is untouched).
"""
import json
import os
import subprocess
import sys
import time
import traceback
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from lib import bake as B          # noqa: E402
from lib import checks as K        # noqa: E402
from lib import common as C        # noqa: E402
from lib import export as E        # noqa: E402
from lib import materials as M     # noqa: E402

SIZE = int(os.environ.get("SELFTEST_SIZE", 1024))
SAMPLES = int(os.environ.get("SELFTEST_SAMPLES", 256))
STILL_SAMPLES = int(os.environ.get("SELFTEST_STILL_SAMPLES", 256))
BROWSER = os.environ.get("SELFTEST_BROWSER", "1") != "0"
TAG = os.environ.get("SELFTEST_TAG", "")
EXPOSURE = 1.0
W, H = 1600, 900
ATLAS = "selftest"
OUT = C.WORK / ("selftest" + TAG)
PUB_GL = OUT / "public" if TAG else C.GL_DIR          # tagged runs never overwrite the public test files
PUB_BAKE = OUT / "public" if TAG else C.BAKE_DIR
BAKE_WORK = OUT / "bake" if TAG else None             # default: .work/bake


def build():
    C.reset_scene()
    M.world("#0b1a2c", strength=0.35)

    plaster = M.material("plaster", "#c9c1b3", roughness=0.9)
    floor_m = M.material("floor_wood", "#6b4a33", roughness=0.55)
    walnut = M.material("walnut", "#5a3a26", roughness=0.45)
    paper = M.material("book_red", "#8c2f2a", roughness=0.8)
    ceramic = M.material("ceramic", "#ece4d2", roughness=0.3)
    alu = M.material("aluminium", "#c8c8cc", roughness=0.35, metallic=1.0)
    ember = M.material("ember_gloss", "#e8763f", roughness=0.15)
    lamp_metal = M.material("lamp_metal", "#2b2b2e", roughness=0.4, metallic=1.0)
    shade_m = M.material("lamp_shade", "#d9a066", roughness=0.6)
    bulb_m = M.material("lamp_bulb", "#ffffff", emission=M.kelvin(2700), strength=12.0)
    sky_m = M.material("sky", "#000000", roughness=1.0, emission="#5a7bb5", strength=1.6)
    glass_m = M.material("glass", "#ffffff", roughness=0.02, transmission=1.0)

    # shell: interior x 0..3, y 0..3, z 0..2.6; walls outside the interior
    floor = C.box("floor", (3.0, 3.0, 0.1), (1.5, 1.5, 0.0), anchor="top", mat=floor_m)
    C.delete_faces(floor, "-z", "-x", "-y")
    # walls stand on the floor plane (z = 0) and run up into the ceiling slab; unseen faces go.
    # The two inner faces meet exactly at the corner (x = y = 0); the walls are welded into one mesh.
    back = C.box("wall_back", (3.2, 0.12, 2.7), (0.0, -0.12, 0.0), anchor="min", mat=plaster)
    C.cut(back, C.box("win_cut", (1.2, 0.4, 1.1), (1.5, -0.06, 0.95), mat=plaster))
    above_ceiling = ((-1, -1, 2.62), (4, 4, 3))           # wall tops buried in the ceiling slab
    corner = ((-0.2, -0.2, -1), (0.01, 0.01, 4))          # wall end faces behind the corner
    C.delete_faces(back, "-y")
    C.delete_faces(back, "-z", within=((-1, -1, -0.01), (4, 1, 0.01)))   # the bottom, not the window lintel
    C.delete_faces(back, "-x", within=corner)            # not the window reveal, which also faces -x
    C.delete_faces(back, "+z", within=above_ceiling)
    left = C.box("wall_left", (0.12, 3.12, 2.7), (-0.12, 0.0, 0.0), anchor="min", mat=plaster)
    C.delete_faces(left, "-x", "-z")
    C.delete_faces(left, "-y", within=corner)
    C.delete_faces(left, "+z", within=above_ceiling)
    ceiling = C.box("ceiling", (3.0, 3.0, 0.1), (1.5, 1.5, 2.6), mat=plaster)
    C.delete_faces(ceiling, "+z", "-x", "-y")
    # sill: a ledge in front of the wall, flush with the bottom of the window opening
    sill = C.box("sill", (1.36, 0.08, 0.03), (1.5, 0.04, 0.95), anchor="top", mat=walnut)
    C.delete_faces(sill, "-y")
    walls = C.join([back, left], "walls", weld=1e-4)
    for o in (floor, walls, ceiling, sill):
        C.tag(o, atlas=ATLAS)
    C.tag(ceiling, lm_density=0.5)        # never seen: fewer texels
    C.tag(sill, prop="window")

    # window glass (live) and the dusk sky outside (live, emissive)
    glass = C.box("glass", (1.198, 0.008, 1.098), (1.5, -0.06, 0.951), mat=glass_m)
    C.tag(glass, live=True, prop="window")
    sky = C.box("sky_backdrop", (4.0, 0.02, 3.2), (1.5, -1.2, -0.3), mat=sky_m)
    C.tag(sky, live=True)

    # desk
    top = C.box("desk_top", (1.4, 0.7, 0.04), (1.5, 0.42, 0.75), anchor="top", bevel=0.004, mat=walnut)
    legs = [C.box(f"desk_leg{i}", (0.05, 0.05, 0.71), (x, y, 0.0), mat=walnut)
            for i, (x, y) in enumerate([(0.845, 0.115), (2.155, 0.115), (0.845, 0.725), (2.155, 0.725)])]
    for leg in legs:
        C.delete_faces(leg, "+z")          # hidden under the top
    desk = C.join([top, *legs], "desk")
    C.delete_faces(desk, "-z")
    C.tag(desk, prop="desk", atlas=ATLAS, lm_density=1.5)

    # things on the desk (z = 0.75)
    book = C.box("book", (0.22, 0.16, 0.035), (1.0, 0.36, 0.75), bevel=0.002, rot_deg=(0, 0, -12), mat=paper)
    mug = C.cylinder("mug", 0.04, 0.095, (1.3, 0.24, 0.75), caps=(True, False), wall=0.004, mat=ceramic)
    can = C.cylinder("can", 0.033, 0.12, (1.56, 0.56, 0.75), mat=alu)
    cube = C.box("cube", (0.1, 0.1, 0.1), (1.74, 0.3, 0.75), bevel=0.008, rot_deg=(0, 0, 20), mat=ember)
    for o, pid in ((book, "book"), (mug, "mug"), (can, "can"), (cube, "cube")):
        C.delete_faces(o, "-z")
        C.tag(o, prop=pid, atlas=ATLAS)

    # lamp: base + stem + open shade (baked), bulb (live, emissive), 2700 K point light
    base = C.cylinder("lamp_base", 0.075, 0.02, (2.0, 0.55, 0.75), mat=lamp_metal)
    stem = C.cylinder("lamp_stem", 0.008, 0.42, (2.0, 0.55, 0.77), segments=12, mat=lamp_metal)
    shade = C.cylinder("lamp_shade", 0.11, 0.14, (2.0, 0.55, 1.05), radius_top=0.06, caps=(False, True),
                       wall=0.004, mat=shade_m)
    lamp = C.join([base, stem, shade], "lamp")
    C.delete_faces(lamp, "-z")
    C.tag(lamp, prop="lamp", atlas=ATLAS)
    bulb = C.cylinder("lamp_bulb", 0.022, 0.05, (2.0, 0.55, 1.095), segments=16, mat=bulb_m)
    C.tag(bulb, prop="lamp", live=True, states="on")
    bulb.visible_shadow = False          # the point light sits inside it
    C.light("lamp_light", "POINT", (2.0, 0.55, 1.115), power=28.0, kelvin=2700, radius=0.02, states="on")

    # a waste bin on the floor: a big, smooth, hollow cylinder whose UV seams are wide enough
    # (several texels per segment) for the seam-continuity judge to test
    bin_m = M.material("bin_felt", "#3d5a6b", roughness=0.85)
    wbin = C.cylinder("bin", 0.15, 0.36, (0.42, 1.25, 0.0), segments=24, caps=(True, False), wall=0.006, mat=bin_m)
    C.delete_faces(wbin, "-z")
    C.tag(wbin, prop="bin", atlas=ATLAS)

    cam = C.camera("cam_home", (2.78, 2.85, 1.52), (0.95, 0.3, 0.92), fov_deg=55)
    __import__("bpy").context.scene.camera = cam
    return {"shell": [floor, walls, ceiling, sill], "desk": desk, "lamp": lamp, "bin": wbin,
            "small": [book, mug, can, cube], "live": [glass, sky, bulb], "camera": cam}


def run_browser(glb, manifest, cameras, bg):
    shot = C.WORK / "viewer-test" / "shot.mjs"
    pw = C.WORK / "tools" / "node_modules" / "playwright-core"
    if not shot.exists() or not pw.exists():
        return None, "viewer tools missing (.work/viewer-test, .work/tools/node_modules/playwright-core)"
    rel = lambda p: "/" + str(Path(p).resolve().relative_to(C.ROOT))
    q = (f"glb={rel(glb)}&manifest={rel(manifest)}&cameras={rel(cameras)}&state=on&exposure={EXPOSURE}"
         f"&bg={','.join(f'{c:.6f}' for c in bg)}")
    out = OUT / "browser.png"
    t0 = time.time()
    p = subprocess.run(["node", str(shot), str(out), q, str(W), str(H)], capture_output=True, text=True, timeout=300)
    lines = [l for l in p.stdout.strip().splitlines() if l.startswith("{")]
    info = json.loads(lines[-1]) if lines else {"ok": False, "error": p.stderr[-1500:]}
    info["seconds"] = round(time.time() - t0, 1)
    return info, None


def main():
    t_start = time.time()
    OUT.mkdir(parents=True, exist_ok=True)
    parts = build()
    device = B.setup_cycles(SAMPLES)
    atlas_objs = C.objects_in_atlas(ATLAS)

    # prop judges (plan 5.3) on geometry
    K.check_prop([parts["desk"]], (1.4, 0.7, 0.75), 400, "desk")
    K.check_prop([parts["lamp"]], (0.22, 0.22, 0.44), 1500, "lamp")
    K.check_prop(parts["small"], (None, None, 0.12), 2500, "desk_items")
    K.check_prop(parts["shell"], (3.32, 3.24, 2.8), 600, "shell")
    K.check_prop([parts["bin"]], (0.30, 0.30, 0.36), 400, "bin")

    # UV2 atlas
    uv = B.unwrap_lightmap(ATLAS, SIZE)
    (OUT / "unwrap.json").write_text(json.dumps(uv, indent=1))
    K.check_uv2(atlas_objs, label=ATLAS)
    dens = uv["objects"]
    ratio = dens["ceiling"]["texels_per_m"] / dens["floor"]["texels_per_m"]
    K.check_value("lm_density", abs(ratio - 0.5) < 0.08,
                  f"ceiling/floor texel density {ratio:.3f} (asked 0.5); floor {dens['floor']['texels_per_m']} texels/m, "
                  f"desk {dens['desk']['texels_per_m']} (asked 1.5x)")

    # bake, denoise, encode
    res = B.bake_lightmap(ATLAS, "on", samples=SAMPLES, out_dir=BAKE_WORK)
    K.check_texels(res, max_black=0.02, objs=atlas_objs)
    K.check_seams(atlas_objs, res)
    import numpy as np
    d = np.load(res.npz)
    Lm, mk = d["L"].astype(np.float32), d["mask"]

    # the metal can must not bake black: compare with the diffuse cube at a similar distance
    def obj_mean(o):
        cnt, _, _ = K._raster_uv2([o], SIZE)
        sel = (cnt > 0) & mk
        return float((Lm[sel] @ np.array([0.2126, 0.7152, 0.0722], np.float32)).mean())
    m_can, m_cube = obj_mean(parts["small"][2]), obj_mean(parts["small"][3])
    K.check_value("metal_not_black", m_can > 0.25 * m_cube,
                  f"metallic can mean L {m_can:.4f} vs diffuse cube {m_cube:.4f} (must be > 0.25x)")
    # regression guard for the codec (flipped rows, wrong range, broken decode give errors of
    # tens of codes everywhere); AVIF's own error is a few codes in saturated warm areas
    entry = B.encode_lightmap(res, out_dir=PUB_BAKE)
    K.check_value("encode", entry["roundtrip_mean_code_err"] <= 2.0 and entry["clipped_share"] < 0.002,
                  f"{entry['file']} {entry['bytes'] / 1024:.0f} KiB, log2 [{entry['lo']}, {entry['hi']}], round-trip "
                  f"error in display codes mean {entry['roundtrip_mean_code_err']} (limit 2), p99.9 "
                  f"{entry['roundtrip_p999_code_err']}, max {entry['roundtrip_max_code_err']}; "
                  f"{entry['clipped_share']:.3%} texels clipped (limit 0.2%)")
    manifest = B.write_manifest([entry], PUB_BAKE / "selftest.manifest.json")

    # export
    glb = E.export_glb(PUB_GL / "selftest.glb", atlas_objs + parts["live"])
    K.check_value("export_glb", not glb["problems"] and "EXT_meshopt_compression" in glb["extensions"],
                  f"{glb['bytes'] / 1024:.1f} KiB (raw {glb['raw_bytes'] / 1024:.1f} KiB), {glb['meshes']} meshes, "
                  f"{glb['triangles']} tris, {glb['extensions']}" + (f" PROBLEMS {glb['problems']}" if glb["problems"] else ""))
    cams = E.write_cameras_json(PUB_GL / "selftest.cameras.json", parts["camera"])
    cj = json.loads(Path(cams).read_text())["home"]
    K.check_value("cameras_json", abs(cj["fov"] - 55.0) < 0.01 and cj["position"][1] > 1.0,
                  f"home position {cj['position']} target {cj['target']} fov {cj['fov']}")

    # reference render + scene file
    still = B.render_still(parts["camera"], OUT / "cycles", W, H, STILL_SAMPLES, exposure=EXPOSURE)
    C.save_blend(OUT / "selftest.blend")

    # browser vs Cycles
    if BROWSER:
        info, skip = run_browser(PUB_GL / "selftest.glb", manifest, cams, M.world_radiance())
        if skip:
            K.check_value("browser", False, skip)
        else:
            K.check_value("browser", info.get("ok") and not info.get("consoleErrors"),
                          f"three r{info.get('info', {}).get('three')} on {info.get('info', {}).get('renderer')}, "
                          f"{info.get('info', {}).get('lit')} light-mapped + {info.get('info', {}).get('live')} live meshes, "
                          f"{len(info.get('consoleErrors') or [])} console errors, {info.get('seconds')}s"
                          + ("" if info.get("ok") else f" ERROR {info.get('error')}"))
            if info.get("ok"):
                p = subprocess.run([B._system_python(), "-P", str(B.LMCODEC), "compare", still["png"],
                                    str(OUT / "browser.png"), str(OUT / "compare.jpg")], capture_output=True, text=True)
                cmp_ = json.loads(p.stdout.strip().splitlines()[-1]) if p.returncode == 0 else {"ssim_luma": 0, "error": p.stderr[-800:]}
                (OUT / "compare.json").write_text(json.dumps(cmp_, indent=1))
                K.check_value("ssim", cmp_.get("ssim_luma", 0) >= 0.90,
                              f"SSIM(luma) {cmp_.get('ssim_luma')} (target 0.90), SSIM(rgb mean) {cmp_.get('ssim_rgb_mean')}, "
                              f"mean |diff| {cmp_.get('mean_abs_err_8bit')}/255 -> {OUT / 'compare.jpg'}")

    summary = {"device": device, "size": SIZE, "samples": SAMPLES, "bake": res.as_dict(), "unwrap_texels_per_m": uv["texels_per_m"],
               "encode": entry, "glb": glb, "still": still, "total_seconds": round(time.time() - t_start, 1)}
    (OUT / "summary.json").write_text(json.dumps(summary, indent=1, default=str))
    C.log(f"selftest done in {summary['total_seconds']}s ({device}); outputs in {OUT}")
    return K.summary()


if __name__ == "__main__":
    try:
        ok = main()
    except Exception:
        traceback.print_exc()
        print("FAIL selftest: exception (see traceback above)", flush=True)
        ok = False
    sys.exit(0 if ok else 1)
