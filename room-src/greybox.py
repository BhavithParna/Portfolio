"""Greybox + dusk lighting sketch of the room (tasks T-102/T-103).

Builds the room from plan/room-spec.md at true size out of simple shapes, lights it
as a dusk sketch and renders three candidate cameras (colour, clay, value) to
.work/greybox/.  Plain bpy, no dependency on room-src/lib.

Run (from the project root):
    flock /tmp/room-gpu.lock /usr/bin/blender -b -P room-src/greybox.py
Options after `--`:
    --cams A,B,C   --passes color,clay   --samples 192   --clay-samples 160
    --pct 100      --out <dir>           --no-blend      --cpu      --extra

Colour management: the Fedora build of Blender 5.2.2 links OpenColorIO 2.4.2,
which cannot read Blender's own 2.5 config, so it silently falls back to
"Standard" only.  When AgX is missing this script writes a patched copy of the
config (profile version 2.4, the 2.5-only keys removed) to .work/greybox/ocio/
and re-runs itself with OCIO pointing at it.
"""
import bpy, bmesh, math, os, sys, time, json, random, subprocess, argparse
from mathutils import Vector, Matrix, Euler

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
REF = os.path.join(HERE, "ref")
OUT_DEFAULT = os.path.join(ROOT, ".work", "greybox")

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--cams", default="A,B,C")
ap.add_argument("--passes", default="color,clay")
ap.add_argument("--samples", type=int, default=192)
ap.add_argument("--clay-samples", type=int, default=160)
ap.add_argument("--pct", type=int, default=100)
ap.add_argument("--out", default=OUT_DEFAULT)
ap.add_argument("--no-blend", action="store_true")
ap.add_argument("--cpu", action="store_true")
ap.add_argument("--extra", action="store_true", help="also render the out-of-brief wide view")
ap.add_argument("--solo", default="", help="diagnostics: keep only these lights (comma list)")
args = ap.parse_args(argv)
OUT = os.path.abspath(args.out)
os.makedirs(OUT, exist_ok=True)


# --------------------------------------------------------------------------- AgX
def write_patched_ocio():
    src_dir = "/usr/share/blender/%d.%d/datafiles/colormanagement" % bpy.app.version[:2]
    src = os.path.join(src_dir, "config.ocio")
    dst_dir = os.path.join(OUT_DEFAULT, "ocio")
    os.makedirs(dst_dir, exist_ok=True)
    dst = os.path.join(dst_dir, "config.ocio")
    out, skip_indent = [], None
    for line in open(src):
        if skip_indent is not None:
            ind = len(line) - len(line.lstrip())
            if line.strip() and ind > skip_indent:
                continue
            skip_indent = None
        s = line.strip()
        if line.startswith("ocio_profile_version:"):
            line = "ocio_profile_version: 2.4\n"
        elif line.startswith("search_path:"):
            line = 'search_path: "%s/icc:%s/luts:%s/filmic"\n' % (src_dir, src_dir, src_dir)
        elif s.startswith("interop_id:"):
            continue
        elif s.startswith("interchange:"):
            skip_indent = len(line) - len(line.lstrip())
            continue
        out.append(line)
    open(dst, "w").writelines(out)
    return dst


def agx_available():
    try:
        bpy.context.scene.view_settings.view_transform = "AgX"
        return True
    except TypeError:
        return False


def gpu_backends():
    try:
        cp = bpy.context.preferences.addons["cycles"].preferences
    except Exception:
        return []
    ok = []
    for t in ("OPTIX", "CUDA"):
        try:
            cp.compute_device_type = t
            ok.append(t)
        except TypeError:
            pass
    return ok


# Fedora's /usr/bin/blender 5.2.2 has no CUDA/OptiX kernels (only HIP) and cannot load its
# own OCIO config.  The official 5.2.2 LTS build that the toolchain task unpacked into
# .work/tools has both, so hand the run to it when it exists; otherwise patch OCIO and use CPU.
OFFICIAL = os.path.join(ROOT, ".work", "tools", "blender-5.2.2-linux-x64", "blender")
if not os.environ.get("GREYBOX_CHILD"):
    me = os.path.abspath(__file__)
    if not args.cpu and not gpu_backends() and os.access(OFFICIAL, os.X_OK):
        print("GREYBOX: %s has no OptiX/CUDA; re-running under %s" % (bpy.app.binary_path, OFFICIAL), flush=True)
        env = dict(os.environ, GREYBOX_CHILD="1")
        env.pop("OCIO", None)
        sys.exit(subprocess.call([OFFICIAL, "-b", "--factory-startup", "-P", me, "--"] + argv, env=env))
    if not agx_available():
        cfg = write_patched_ocio()
        print("GREYBOX: AgX missing (OCIO fallback). Re-running with OCIO=%s" % cfg, flush=True)
        env = dict(os.environ, OCIO=cfg, GREYBOX_CHILD="1")
        sys.exit(subprocess.call([bpy.app.binary_path, "-b", "--factory-startup", "-P", me, "--"] + argv, env=env))
if not agx_available():
    print("GREYBOX: AgX unavailable in this Blender even after the OCIO fallback", flush=True)
    sys.exit(2)
print("GREYBOX: running in %s %s" % (bpy.app.binary_path, bpy.app.version_string), flush=True)

T_START = time.time()

# --------------------------------------------------------------------------- scene reset
for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
for coll_ in list(bpy.data.collections):
    bpy.data.collections.remove(coll_)
for blocks in (bpy.data.meshes, bpy.data.materials, bpy.data.lights, bpy.data.cameras, bpy.data.images):
    for b in list(blocks):
        blocks.remove(b)

SC = bpy.context.scene
COLLS = {}


def coll(name):
    if name not in COLLS:
        c = bpy.data.collections.new(name)
        SC.collection.children.link(c)
        COLLS[name] = c
    return COLLS[name]


# --------------------------------------------------------------------------- colour + materials
def lin(h, a=1.0):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    c = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return (c[0], c[1], c[2], a)


MATS = {}


def pmat(name, color, rough=0.6, metal=0.0, coat=0.0, trans=0.0, thin=False, translucent=0.0,
         emit=None, strength=0.0, spec=0.5):
    """Principled flat-colour material (optionally a translucent mix)."""
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    p = nt.nodes.new("ShaderNodeBsdfPrincipled")
    p.inputs["Base Color"].default_value = lin(color)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    p.inputs["Specular IOR Level"].default_value = spec
    if coat:
        p.inputs["Coat Weight"].default_value = coat
        p.inputs["Coat Roughness"].default_value = 0.15
    if trans:
        p.inputs["Transmission Weight"].default_value = trans
        p.inputs["IOR"].default_value = 1.49
    if thin:
        p.inputs["Thin Wall"].default_value = True
    if emit:
        p.inputs["Emission Color"].default_value = lin(emit)
        p.inputs["Emission Strength"].default_value = strength
    sh = p.outputs["BSDF"]
    if translucent:
        tl = nt.nodes.new("ShaderNodeBsdfTranslucent")
        tl.inputs["Color"].default_value = lin(color)
        mx = nt.nodes.new("ShaderNodeMixShader")
        mx.inputs["Fac"].default_value = translucent
        nt.links.new(sh, mx.inputs[1])
        nt.links.new(tl.outputs["BSDF"], mx.inputs[2])
        sh = mx.outputs["Shader"]
    nt.links.new(sh, out.inputs["Surface"])
    m.diffuse_color = lin(color)
    MATS[name] = m
    return m


def emat(name, color, strength, sample=True):
    """Pure emission material (screens, LEDs, bulb)."""
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    e = nt.nodes.new("ShaderNodeEmission")
    e.inputs["Color"].default_value = lin(color)
    e.inputs["Strength"].default_value = strength
    nt.links.new(e.outputs["Emission"], out.inputs["Surface"])
    m.diffuse_color = lin(color)
    if not sample:
        try:
            m.cycles.emission_sampling = "NONE"
        except Exception:
            pass
    MATS[name] = m
    return m


# ---- light levels (tuned by eye against the renders; see report) -------------
LV = dict(
    lamp_w=2200.0,         # spot inside the shade
    lamp_glow_w=60.0,      # light-linked warm spill on the two corner walls
    window_w=450.0,        # dusk-blue portal-sized area light
    sky=0.36,              # backdrop emission strength
    monitor=0.9, laptop=0.7, wall_screen=0.6, tv=0.18, phone=0.5,
    led=14.0, bulb=40.0, shade_inner=2.2, shade_rim=0.6,
    world=0.0015,
)

P = {}


def palette():
    P["plaster"] = pmat("navy_plaster", "#1b3350", 0.92)
    P["ceiling"] = pmat("ceiling", "#e4ded2", 0.9)
    P["skirting"] = pmat("skirting", "#c8c1b1", 0.55)
    P["oak"] = [pmat("oak_a", "#4a3423", 0.5), pmat("oak_b", "#553c27", 0.5), pmat("oak_c", "#42301f", 0.55)]
    P["underlay"] = pmat("floor_gap", "#120c08", 0.9)
    P["walnut"] = pmat("walnut", "#5e3b23", 0.45)
    P["walnut_top"] = pmat("walnut_top", "#6e4529", 0.35, coat=0.25)
    P["walnut_dark"] = pmat("walnut_dark", "#432a1a", 0.5)
    P["frame"] = pmat("walnut_frame", "#4f321f", 0.45)
    P["steel"] = pmat("black_steel", "#1b1b1d", 0.42, metal=0.7)
    P["chrome"] = pmat("chrome", "#b9b9b9", 0.25, metal=1.0)
    P["brass"] = pmat("brass", "#b08a48", 0.32, metal=1.0)
    P["cream"] = pmat("cream", "#f4ecd8", 0.7)
    P["paper"] = pmat("paper", "#ece3cc", 0.8)
    P["ink"] = pmat("ink", "#55524c", 0.8)
    P["ember"] = pmat("ember", "#e8763f", 0.55)
    P["note_y"] = pmat("note_yellow", "#e6d488", 0.8)
    P["rug"] = pmat("rug_rust", "#8c4631", 0.95)
    P["rug_cream"] = pmat("rug_cream", "#b9a888", 0.95)
    P["rug_dark"] = pmat("rug_dark", "#5a2a20", 0.95)
    P["blanket"] = pmat("blanket_wool", "#92442b", 0.95)
    P["pillow"] = pmat("pillow", "#e6ddc9", 0.9)
    P["mattress"] = pmat("mattress", "#cfc6b4", 0.9)
    P["linen"] = pmat("blind_linen", "#d9cba9", 0.9, translucent=0.1)
    P["black"] = pmat("plastic_black", "#151517", 0.45)
    P["grey"] = pmat("plastic_grey", "#3c3c40", 0.5)
    P["lightgrey"] = pmat("plastic_light", "#8d8c88", 0.5)
    P["alu"] = pmat("aluminium", "#9a9a98", 0.35, metal=1.0)
    P["fabric"] = pmat("grille_fabric", "#2a2826", 1.0)
    P["chair"] = pmat("chair_fabric", "#3d3835", 0.95)
    P["hoodie"] = pmat("hoodie", "#8a6a3a", 0.95)
    P["shade"] = pmat("lamp_enamel", "#c27026", 0.32)
    P["helmet"] = pmat("helmet_paint", "#7b2f1f", 0.38, coat=0.4)
    P["strap"] = pmat("strap_white", "#e6e2d8", 0.8)
    P["perf"] = pmat("perfboard", "#b8743a", 0.6)
    P["pcb_g"] = pmat("pcb_green", "#2d5a35", 0.5)
    P["pcb_b"] = pmat("pcb_blue", "#1f4f8a", 0.5)
    P["pcb_k"] = pmat("pcb_black", "#202224", 0.5)
    P["eeg"] = pmat("eeg_blue", "#2a46a6", 0.4)
    P["white"] = pmat("board_white", "#f0efea", 0.5)
    P["acrylic"] = pmat("acrylic", "#f2f4f4", 0.04, trans=1.0, thin=True)
    P["terracotta"] = pmat("terracotta", "#a65a3c", 0.8)
    P["leaf"] = pmat("leaf", "#3d5a2a", 0.6)
    P["leaf2"] = pmat("leaf_light", "#55763a", 0.6)
    P["soil"] = pmat("soil", "#24190f", 1.0)
    P["coffee"] = pmat("coffee", "#22120a", 0.1)
    P["ceramic"] = pmat("ceramic_cream", "#ebe0c8", 0.22)
    P["stain"] = pmat("ring_stain", "#3c2416", 0.8)
    P["cork"] = pmat("cork", "#a67c55", 0.95)
    P["ball"] = pmat("basketball", "#b4552a", 0.7)
    P["dogbed"] = pmat("dogbed", "#7a6c5c", 0.95)
    P["dogbed_in"] = pmat("dogbed_cushion", "#a39380", 0.95)
    P["lead"] = pmat("lead_rope", "#9b3b28", 0.8)
    P["kraft"] = pmat("kraft", "#9a7650", 0.85)
    P["masonite"] = pmat("masonite", "#7c5636", 0.6)
    P["red"] = pmat("arcade_red", "#b4332a", 0.3)
    P["bnc"] = pmat("bnc_silver", "#c8c8c8", 0.3, metal=1.0)
    P["lcd_off"] = pmat("lcd_dark", "#18261f", 0.2)
    P["plate"] = pmat("well_plate", "#e8ecec", 0.15, trans=0.6, thin=True)
    P["media"] = pmat("well_media", "#d77a86", 0.3)
    P["lego"] = {k: pmat("lego_" + k, v, 0.3) for k, v in dict(
        red="#a8352c", yellow="#d4a33c", blue="#2c4f8a", white="#e6e3dc", grey="#7c7e80",
        dkgrey="#4a4c4f", tan="#c9b089", green="#5c7a46").items()}
    P["books"] = [pmat("book_%d" % i, c, 0.75) for i, c in enumerate(
        ["#6b2b25", "#2f4a3a", "#d8cdb3", "#a8742f", "#1f1e1c", "#b8573a", "#7a6a55",
         "#4d3a5a", "#c9b48a", "#355a6a", "#8a2f2f", "#e2d6bc", "#5a4632", "#9c8a5a"])]
    P["photos"] = [pmat("print_%d" % i, c, 0.4) for i, c in enumerate(
        ["#a88a6a", "#6a7a5a", "#c9a27a", "#8a6a5a", "#b9a58c", "#5d6e7a", "#c7b08e", "#7c5b45"])]
    # emissive
    P["scr_mon_bg"] = emat("scr_monitor_bg", "#123a42", LV["monitor"] * 0.35)
    P["scr_mon_tr"] = emat("scr_monitor_trace", "#c9fff2", LV["monitor"])
    P["scr_lap_bg"] = emat("scr_laptop_bg", "#1d2a38", LV["laptop"] * 0.5)
    P["scr_lap_ui"] = emat("scr_laptop_ui", "#b9d2e0", LV["laptop"])
    P["scr_wall_bg"] = emat("scr_wall_bg", "#14222e", LV["wall_screen"] * 0.5)
    P["scr_wall_ui"] = emat("scr_wall_tiles", "#8fb4c4", LV["wall_screen"])
    P["scr_wall_em"] = emat("scr_wall_ember", "#e8763f", LV["wall_screen"])
    P["scr_tv"] = emat("scr_tv", "#5d7464", LV["tv"])
    P["scr_tv2"] = emat("scr_tv_dark", "#2a3a32", LV["tv"])
    P["scr_phone"] = emat("scr_phone", "#9fb6d6", LV["phone"])
    P["led_lcd"] = emat("led_lcd_yg", "#b8e05a", LV["led"] * 0.12)
    P["led_ember"] = emat("led_ember", "#ff6a2a", LV["led"], sample=False)
    P["led_green"] = emat("led_green", "#46ff6a", LV["led"], sample=False)
    P["led_amber"] = emat("led_amber", "#ffae3a", LV["led"], sample=False)
    P["led_red"] = emat("led_red", "#ff2a1a", LV["led"] * 0.5, sample=False)
    P["bulb"] = emat("lamp_bulb", "#ffd9a0", LV["bulb"], sample=False)
    P["shade_in"] = emat("lamp_shade_inner", "#ffc888", LV["shade_inner"], sample=False)
    P["shade_rim"] = emat("lamp_shade_rim", "#ff9a40", LV["shade_rim"], sample=False)


# --------------------------------------------------------------------------- geometry helpers
def TRS(t=(0, 0, 0), r=(0, 0, 0), s=(1, 1, 1)):
    return (Matrix.Translation(Vector(t)) @ Euler([math.radians(a) for a in r], "XYZ").to_matrix().to_4x4()
            @ Matrix.Diagonal(Vector((s[0], s[1], s[2], 1.0))))


def catmull(pts, n=6):
    P_ = [Vector(p) for p in pts]
    if len(P_) < 3:
        return P_
    out = []
    for i in range(len(P_) - 1):
        p0 = P_[i - 1] if i > 0 else P_[i] + (P_[i] - P_[i + 1])
        p1, p2 = P_[i], P_[i + 1]
        p3 = P_[i + 2] if i + 2 < len(P_) else P_[i + 1] + (P_[i + 1] - P_[i])
        for k in range(n):
            t = k / n
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
                              + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(P_[-1])
    return out


class MB:
    """Accumulates primitives (with per-face materials) into one mesh object."""

    def __init__(self, loc=(0, 0, 0), rot=(0, 0, 0)):
        self.bm = bmesh.new()
        self.mats = []
        self.M = TRS(loc, rot)
        self.Minv = self.M.inverted()

    def L(self, p):
        """world point -> local"""
        return self.Minv @ Vector(p)

    def _mi(self, m):
        if m not in self.mats:
            self.mats.append(m)
        return self.mats.index(m)

    def _faces_of(self, verts):
        fs = set()
        for v in verts:
            fs.update(v.link_faces)
        return fs

    def _tag(self, faces, m, smooth):
        mi = self._mi(m)
        for f in faces:
            f.material_index = mi
            f.smooth = smooth
        return faces

    def _sharp_ngons(self, faces):
        for f in faces:
            if len(f.verts) > 4:
                f.smooth = False
                for e in f.edges:
                    e.smooth = False

    # primitives ---------------------------------------------------------
    def box(self, m, c, size, r=(0, 0, 0), M=None):
        mtx = (M or Matrix()) @ TRS(c, r, size)
        v = bmesh.ops.create_cube(self.bm, size=1.0, matrix=mtx)["verts"]
        return self._tag(self._faces_of(v), m, False)

    def boxb(self, m, x0, x1, y0, y1, z0, z1, M=None):
        return self.box(m, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), M=M)

    def cyl(self, m, c, r, h, r2=None, rot=(0, 0, 0), seg=24, smooth=True, M=None, caps=True):
        mtx = (M or Matrix()) @ TRS(c, rot)
        v = bmesh.ops.create_cone(self.bm, cap_ends=caps, cap_tris=False, segments=seg, radius1=r,
                                  radius2=(r if r2 is None else r2), depth=h, matrix=mtx)["verts"]
        fs = self._tag(self._faces_of(v), m, smooth)
        if smooth:
            self._sharp_ngons(fs)
        return fs

    def ell(self, m, c, radii, rot=(0, 0, 0), seg=24, rings=12, M=None, cut_below=None):
        mtx = (M or Matrix()) @ TRS(c, rot, radii)
        v = bmesh.ops.create_uvsphere(self.bm, u_segments=seg, v_segments=rings, radius=1.0, matrix=Matrix())["verts"]
        if cut_below is not None:
            kill = [x for x in v if x.co.z < cut_below - 1e-6]
            bmesh.ops.delete(self.bm, geom=kill, context="VERTS")
            v = [x for x in v if x.is_valid]
        for x in v:
            x.co = mtx @ x.co
        return self._tag(self._faces_of(v), m, True)

    def tube(self, m, pts, r, seg=8, smooth_pts=True, cap=True, flat=1.0, up=None, n=6):
        Pp = catmull(pts, n) if smooth_pts else [Vector(p) for p in pts]
        if len(Pp) < 2:
            return set()
        T = []
        for i in range(len(Pp)):
            if i == 0:
                t = Pp[1] - Pp[0]
            elif i == len(Pp) - 1:
                t = Pp[-1] - Pp[-2]
            else:
                t = Pp[i + 1] - Pp[i - 1]
            T.append(t.normalized() if t.length > 1e-9 else Vector((0, 0, 1)))
        upv = Vector(up) if up else (Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0)))
        N = T[0].cross(upv)
        N = N.normalized() if N.length > 1e-9 else Vector((1, 0, 0))
        rings_ = []
        for i in range(len(Pp)):
            if i > 0:
                b = T[i - 1].cross(T[i])
                if b.length > 1e-9:
                    N = Matrix.Rotation(T[i - 1].angle(T[i]), 3, b.normalized()) @ N
            B = T[i].cross(N).normalized()
            ring = []
            for k in range(seg):
                a = 2 * math.pi * k / seg
                ring.append(self.bm.verts.new(Pp[i] + N * (math.cos(a) * r) + B * (math.sin(a) * r * flat)))
            rings_.append(ring)
        faces = []
        for i in range(len(rings_) - 1):
            for k in range(seg):
                faces.append(self.bm.faces.new((rings_[i][k], rings_[i][(k + 1) % seg],
                                                rings_[i + 1][(k + 1) % seg], rings_[i + 1][k])))
        if cap:
            faces.append(self.bm.faces.new(rings_[0][::-1]))
            faces.append(self.bm.faces.new(rings_[-1]))
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        return self._tag(faces, m, True)

    def lathe(self, m, prof, seg=32, M=None, closed=False, smooth=True, sharp_deg=35):
        mtx = M or Matrix()
        rings_ = []
        for (r, z) in prof:
            if r < 1e-7:
                rings_.append([self.bm.verts.new(mtx @ Vector((0, 0, z)))])
            else:
                rings_.append([self.bm.verts.new(mtx @ Vector((r * math.cos(2 * math.pi * k / seg),
                                                               r * math.sin(2 * math.pi * k / seg), z)))
                               for k in range(seg)])
        pairs = list(zip(rings_[:-1], rings_[1:]))
        if closed:
            pairs.append((rings_[-1], rings_[0]))
        faces = []
        for a, b in pairs:
            if len(a) == 1 and len(b) == 1:
                continue
            for k in range(seg):
                k1 = (k + 1) % seg
                if len(a) == 1:
                    faces.append(self.bm.faces.new((a[0], b[k], b[k1])))
                elif len(b) == 1:
                    faces.append(self.bm.faces.new((a[k], a[k1], b[0])))
                else:
                    faces.append(self.bm.faces.new((a[k], a[k1], b[k1], b[k])))
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        self._tag(faces, m, smooth)
        # sharp creases where the profile turns hard
        n = len(prof)
        for i in range(n):
            if not closed and (i == 0 or i == n - 1):
                continue
            a, b, c = Vector((*prof[i - 1], 0)), Vector((*prof[i], 0)), Vector((*prof[(i + 1) % n], 0))
            d1, d2 = (b - a), (c - b)
            if d1.length < 1e-9 or d2.length < 1e-9 or len(rings_[i]) == 1:
                continue
            if math.degrees(d1.angle(d2)) > sharp_deg:
                ring = rings_[i]
                for k in range(seg):
                    e = self.bm.edges.get((ring[k], ring[(k + 1) % seg]))
                    if e:
                        e.smooth = False
        return faces

    def prism(self, m, poly, z0, z1, M=None):
        mtx = M or Matrix()
        bot = [self.bm.verts.new(mtx @ Vector((x, y, z0))) for x, y in poly]
        top = [self.bm.verts.new(mtx @ Vector((x, y, z1))) for x, y in poly]
        faces = [self.bm.faces.new(bot[::-1]), self.bm.faces.new(top)]
        n = len(poly)
        for i in range(n):
            j = (i + 1) % n
            faces.append(self.bm.faces.new((bot[i], bot[j], top[j], top[i])))
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        return self._tag(faces, m, False)

    def quad(self, m, pts):
        vs = [self.bm.verts.new(Vector(p)) for p in pts]
        f = self.bm.faces.new(vs)
        return self._tag({f}, m, False)

    def ribbon(self, m, pts, w, normal=(0, 1, 0)):
        nrm = Vector(normal)
        Pp = [Vector(p) for p in pts]
        left, right = [], []
        for i in range(len(Pp)):
            t = (Pp[min(i + 1, len(Pp) - 1)] - Pp[max(i - 1, 0)]).normalized()
            side = nrm.cross(t).normalized() * (w / 2)
            left.append(self.bm.verts.new(Pp[i] + side))
            right.append(self.bm.verts.new(Pp[i] - side))
        faces = []
        for i in range(len(Pp) - 1):
            faces.append(self.bm.faces.new((left[i], right[i], right[i + 1], left[i + 1])))
        return self._tag(faces, m, False)

    def finish(self, name, collection, props=None, bevel=None, bevel_seg=2, solidify=None):
        me = bpy.data.meshes.new(name)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        self.bm.free()
        for m in self.mats:
            me.materials.append(m)
        ob = bpy.data.objects.new(name, me)
        coll(collection).objects.link(ob)
        ob.matrix_world = self.M
        for k, v in (props or {}).items():
            ob[k] = v
        if solidify:
            md = ob.modifiers.new("solidify", "SOLIDIFY")
            md.thickness = solidify
            md.offset = -1
        if bevel:
            md = ob.modifiers.new("bevel", "BEVEL")
            md.width = bevel
            md.segments = bevel_seg
            md.limit_method = "ANGLE"
            md.angle_limit = math.radians(40)
        return ob


def PROP(pid, **kw):
    d = {"prop": pid}
    d.update(kw)
    return d


def PART(name):
    return {"part": name}


# --------------------------------------------------------------------------- nudges (recorded)
NUDGES = []


def nudge(obj_id, dx=0.0, dy=0.0, dz=0.0, why=""):
    NUDGES.append({"id": obj_id, "delta_m": [round(dx, 3), round(dy, 3), round(dz, 3)], "why": why})
    return Vector((dx, dy, dz))


# =========================================================================== SHELL
def build_shell():
    rnd = random.Random(11)
    # floor: dark oak planks along X, 0.12 wide, staggered joints
    mb = MB()
    mb.boxb(P["underlay"], -0.12, 4.02, -0.12, 3.72, -0.03, -0.0215)
    for i in range(30):
        y0 = i * 0.12
        x = -0.12 - rnd.uniform(0.0, 0.9)
        while x < 4.02:
            x1 = min(x + rnd.uniform(0.9, 1.7), 4.02)
            xa = max(x, -0.12)
            if x1 - xa > 0.05:
                mb.boxb(rnd.choice(P["oak"]), xa + 0.0015, x1 - 0.0015, y0 + 0.0015, y0 + 0.1185, -0.021, 0.0)
            x = x1
    mb.finish("shell_floor", "shell", PART("floor"))

    W = P["plaster"]
    mb = MB()  # back wall (window wall) with the opening
    mb.boxb(W, -0.12, 0.78, -0.12, 0.0, 0.0, 2.7)
    mb.boxb(W, 2.12, 4.02, -0.12, 0.0, 0.0, 2.7)
    mb.boxb(W, 0.78, 2.12, -0.12, 0.0, 0.0, 1.02)
    mb.boxb(W, 0.78, 2.12, -0.12, 0.0, 2.18, 2.7)
    mb.finish("shell_back_wall", "shell", PART("back_wall"))
    mb = MB()
    mb.boxb(W, -0.12, 0.0, 0.0, 3.72, 0.0, 2.7)
    mb.finish("shell_left_wall", "shell", PART("left_wall"))
    mb = MB()
    mb.boxb(W, 3.9, 4.02, -0.12, 3.72, 0.0, 2.7)
    mb.finish("shell_right_wall", "shell", PART("right_wall"))
    mb = MB()
    mb.boxb(W, -0.12, 4.02, 3.6, 3.72, 0.0, 2.7)
    mb.finish("shell_front_wall", "shell", PART("front_wall"))
    mb = MB()
    mb.boxb(P["ceiling"], -0.12, 4.02, -0.12, 3.72, 2.7, 2.82)
    mb.finish("shell_ceiling", "shell", PART("ceiling"))

    mb = MB()  # skirting on the two visible walls
    mb.boxb(P["skirting"], 0.0, 3.9, 0.0, 0.015, 0.0, 0.09)
    mb.boxb(P["skirting"], 0.0, 0.015, 0.0, 3.6, 0.0, 0.09)
    mb.finish("skirting", "shell", PART("skirting"), bevel=0.003)

    # window: frame in the opening, mullion, casing, sill
    F = P["frame"]
    mb = MB()
    yf0, yf1 = -0.09, -0.03
    mb.boxb(F, 0.78, 0.84, yf0, yf1, 1.02, 2.18)
    mb.boxb(F, 2.06, 2.12, yf0, yf1, 1.02, 2.18)
    mb.boxb(F, 0.78, 2.12, yf0, yf1, 2.12, 2.18)
    mb.boxb(F, 0.78, 2.12, yf0, yf1, 1.02, 1.08)
    mb.boxb(F, 1.42, 1.48, yf0 + 0.005, yf1 - 0.005, 1.08, 2.12)       # mullion
    # interior casing (room side)
    mb.boxb(F, 0.73, 0.78, 0.0, 0.016, 0.99, 2.23)
    mb.boxb(F, 2.12, 2.17, 0.0, 0.016, 0.99, 2.23)
    mb.boxb(F, 0.73, 2.17, 0.0, 0.016, 2.18, 2.23)
    # sill board projecting into the room, and a small apron below it
    mb.boxb(F, 0.70, 2.20, -0.06, 0.16, 0.99, 1.02)
    mb.boxb(F, 0.75, 2.15, 0.0, 0.016, 0.93, 0.99)
    mb.finish("window", "props", PROP("window"), bevel=0.004)

    # roller blind: linen rolled a third of the way down, with roller, bar and cord
    mb = MB()
    yb = -0.022
    mb.boxb(P["linen"], 0.80, 2.10, yb - 0.0015, yb + 0.0015, 1.825, 2.15)
    mb.cyl(P["cream"], (1.45, yb - 0.005, 2.155), 0.022, 1.32, rot=(0, 90, 0), seg=20)
    mb.cyl(P["frame"], (1.45, yb, 1.822), 0.008, 1.30, rot=(0, 90, 0), seg=12)
    mb.boxb(P["steel"], 0.785, 0.80, yb - 0.03, yb + 0.012, 2.12, 2.18)
    mb.boxb(P["steel"], 2.10, 2.115, yb - 0.03, yb + 0.012, 2.12, 2.18)
    mb.tube(P["cream"], [(1.92, yb + 0.004, 1.82), (1.921, yb + 0.006, 1.70), (1.922, yb + 0.006, 1.58)], 0.0015, seg=6)
    mb.cyl(P["frame"], (1.922, yb + 0.006, 1.565), 0.006, 0.03, seg=10)
    mb.finish("window_blind", "props", PROP("window"))

    # sky backdrop: 6 x 4 plane at y=-2.2 emitting the hero photo
    img_path = os.path.join(REF, "hero-bg.jpg")
    img = bpy.data.images.load(img_path, check_existing=True)
    try:
        img.colorspace_settings.name = "sRGB"
    except Exception:
        pass
    m = bpy.data.materials.new("sky_photo")
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.extension = "EXTEND"
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value = LV["sky"]
    nt.links.new(tex.outputs["Color"], em.inputs["Color"])
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    m.cycles.emission_sampling = "NONE"     # not a light source: the window area light lights the room
    MATS["sky_photo"] = m
    bm = bmesh.new()
    x0, x1, z0, z1, y = 1.45 - 3.0, 1.45 + 3.0, 1.9 - 2.0, 1.9 + 2.0, -2.2
    vs = [bm.verts.new(p) for p in ((x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1))]
    f = bm.faces.new(vs)
    uvl = bm.loops.layers.uv.new("UVMap")
    for lp in f.loops:
        lp[uvl].uv = ((lp.vert.co.x - x0) / 6.0, (lp.vert.co.z - z0) / 4.0)
    me = bpy.data.meshes.new("sky_backdrop")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(m)
    ob = bpy.data.objects.new("sky_backdrop", me)
    coll("shell").objects.link(ob)
    ob["live"] = 1
    ob["part"] = "sky_backdrop"
    # the window area light does the room lighting; the photo is seen by camera + reflections only
    ob.visible_diffuse = False
    ob.visible_shadow = False

    # rug: 2.0 x 1.4, centred (1.75, 1.55), rotated 8 deg, faded rust/cream weave
    mb = MB((1.75, 1.55, 0.0), (0, 0, 8))
    # dark rust border (the lamp's knee-space spill lands on this corner), thin cream band, rust field
    mb.boxb(P["rug_dark"], -1.0, 1.0, -0.7, 0.7, 0.0, 0.012)
    mb.boxb(P["rug_cream"], -0.88, 0.88, -0.58, 0.58, 0.0, 0.0124)
    mb.boxb(P["rug"], -0.85, 0.85, -0.55, 0.55, 0.0, 0.0126)
    mb.boxb(P["rug_dark"], -0.80, 0.80, -0.50, 0.50, 0.0, 0.0127)
    mb.boxb(P["rug"], -0.77, 0.77, -0.47, 0.47, 0.0, 0.0128)
    for k in range(-3, 4):
        mb.boxb(P["rug_cream"], -0.70, 0.70, k * 0.12 - 0.012, k * 0.12 + 0.012, 0.0, 0.0131)
    for side in (-1, 1):  # fringe
        for k in range(28):
            yy = -0.675 + k * 0.05
            mb.boxb(P["rug_cream"], side * 1.0 - 0.025 + side * 0.025, side * 1.0 + 0.025 + side * 0.025, yy - 0.004, yy + 0.004, 0.0, 0.003)
    mb.finish("rug", "furniture", PART("rug"))


# =========================================================================== FURNITURE
def build_furniture():
    # L-shaped desk top
    mb = MB()
    poly = [(0.02, 0.02), (2.20, 0.02), (2.20, 0.74), (0.66, 0.74), (0.66, 2.15), (0.02, 2.15)]
    mb.prism(P["walnut_top"], poly, 0.715, 0.75)
    mb.finish("desk", "furniture", PART("desk"), bevel=0.01, bevel_seg=3)
    # black steel frame legs + aprons
    mb = MB()
    S = P["steel"]
    for (x, y) in ((2.16, 0.06), (2.16, 0.70), (0.06, 0.06), (0.62, 0.70), (0.06, 2.11), (0.62, 2.11)):
        mb.boxb(S, x - 0.02, x + 0.02, y - 0.02, y + 0.02, 0.0, 0.715)
    mb.boxb(S, 0.06, 2.16, 0.04, 0.07, 0.655, 0.715)
    mb.boxb(S, 0.04, 0.07, 0.06, 2.11, 0.655, 0.715)
    mb.boxb(S, 2.14, 2.18, 0.06, 0.70, 0.655, 0.715)
    mb.boxb(S, 0.06, 0.62, 2.09, 2.13, 0.655, 0.715)
    mb.boxb(S, 0.60, 0.64, 0.70, 2.11, 0.655, 0.715)
    mb.boxb(S, 0.62, 2.16, 0.68, 0.72, 0.655, 0.715)
    mb.finish("desk_frame", "furniture", PART("desk"))

    # drawer unit under the long arm (carcass + top and bottom fronts)
    mb = MB((1.92, 0.36, 0.0))
    W = P["walnut"]
    mb.boxb(W, -0.22, 0.22, -0.30, 0.28, 0.03, 0.68)
    mb.boxb(P["walnut_dark"], -0.21, 0.21, -0.29, 0.27, 0.0, 0.03)
    for (z0, z1) in ((0.465, 0.675), (0.035, 0.235)):
        mb.boxb(W, -0.215, 0.215, 0.28, 0.30, z0, z1)
        zc = (z0 + z1) / 2 + 0.06
        mb.boxb(P["steel"], -0.06, 0.06, 0.30, 0.315, zc - 0.006, zc + 0.006)
    mb.finish("drawers", "furniture", PART("drawers"), bevel=0.004)
    # the locked middle drawer (prop `drawer`)
    mb = MB((1.92, 0.36, 0.0))
    mb.boxb(W, -0.215, 0.215, 0.28, 0.30, 0.24, 0.46)
    mb.boxb(P["ember"], -0.20, 0.20, 0.300, 0.302, 0.315, 0.345)          # CLASSIFIED strip
    for k in range(9):                                                      # stencil blocks on the strip
        mb.boxb(P["black"], -0.17 + k * 0.038, -0.148 + k * 0.038, 0.302, 0.3025, 0.323, 0.337)
    mb.cyl(P["brass"], (0.0, 0.305, 0.41), 0.009, 0.012, rot=(90, 0, 0), seg=16)
    mb.boxb(P["black"], -0.0012, 0.0012, 0.3105, 0.3115, 0.404, 0.416)
    mb.boxb(P["steel"], -0.06, 0.06, 0.30, 0.315, 0.28, 0.292)
    mb.finish("drawer", "props", PROP("drawer"), bevel=0.003)

    # chair: task chair, pushed back and turned 32 deg toward the camera, hoodie over the back
    chair_at = Vector((1.55, 1.38, 0.0)) + nudge("chair", dx=0.11, dy=-0.10, why="camera B: the backrest and hoodie hid the rehab controller on the bench")
    mb = MB(tuple(chair_at), (0, 0, 32))
    for k in range(5):
        a = math.radians(90 + k * 72)
        tip = Vector((math.cos(a) * 0.30, math.sin(a) * 0.30, 0.055))
        mb.tube(P["steel"], [(0, 0, 0.10), tuple(tip)], 0.016, seg=8, smooth_pts=False, flat=0.6)
        mb.ell(P["black"], (tip.x, tip.y, 0.028), (0.026, 0.026, 0.026), seg=12, rings=8)
    mb.cyl(P["steel"], (0, 0, 0.10), 0.045, 0.06, seg=16)
    mb.cyl(P["chrome"], (0, 0, 0.26), 0.022, 0.28, seg=16)
    mb.boxb(P["steel"], -0.12, 0.12, -0.12, 0.14, 0.385, 0.40)
    mb.box(P["chair"], (0, 0, 0.43), (0.50, 0.48, 0.065))
    # back support post and backrest (behind the sitter = local +Y)
    mb.tube(P["steel"], [(0, 0.12, 0.39), (0, 0.24, 0.40), (0, 0.27, 0.52)], 0.018, seg=8, flat=0.5)
    mb.box(P["chair"], (0, 0.255, 0.71), (0.45, 0.055, 0.38), r=(-8, 0, 0))
    # hoodie draped over the backrest top
    H = P["hoodie"]
    mb.cyl(H, (0, 0.27, 0.905), 0.045, 0.43, rot=(0, 90, 0), seg=14)
    mb.box(H, (0.0, 0.215, 0.80), (0.42, 0.035, 0.22), r=(-8, 0, 2))
    mb.box(H, (0.01, 0.31, 0.75), (0.44, 0.04, 0.32), r=(-6, 0, -2))
    mb.ell(H, (0.0, 0.335, 0.86), (0.13, 0.06, 0.09))                      # hood bunched at the back
    mb.tube(H, [(0.20, 0.25, 0.88), (0.25, 0.24, 0.74), (0.26, 0.22, 0.58), (0.25, 0.20, 0.47)], 0.035, seg=10)
    mb.tube(H, [(-0.19, 0.30, 0.86), (-0.24, 0.32, 0.70), (-0.245, 0.33, 0.56)], 0.033, seg=10)
    mb.box(P["hoodie"], (0.0, 0.335, 0.60), (0.40, 0.03, 0.06), r=(0, 0, -2))   # ribbed hem
    mb.finish("chair", "furniture", PART("chair"), bevel=0.012)

    # wall shelves on the left wall
    mb = MB()
    mb.boxb(P["walnut"], 0.0, 0.24, 0.80, 2.10, 1.42, 1.45)
    for y in (0.92, 1.98):
        mb.boxb(P["steel"], 0.0, 0.006, y - 0.012, y + 0.012, 1.28, 1.42)
        mb.boxb(P["steel"], 0.0, 0.20, y - 0.012, y + 0.012, 1.412, 1.42)
        mb.tube(P["steel"], [(0.006, y, 1.30), (0.17, y, 1.415)], 0.004, seg=6, smooth_pts=False)
    mb.finish("shelf_a", "furniture", PART("shelf_a"), bevel=0.003)
    mb = MB()
    mb.boxb(P["walnut"], 0.0, 0.22, 1.00, 1.90, 1.86, 1.89)
    for y in (1.10, 1.80):
        mb.boxb(P["steel"], 0.0, 0.006, y - 0.012, y + 0.012, 1.74, 1.86)
        mb.boxb(P["steel"], 0.0, 0.18, y - 0.012, y + 0.012, 1.852, 1.86)
        mb.tube(P["steel"], [(0.006, y, 1.76), (0.15, y, 1.855)], 0.004, seg=6, smooth_pts=False)
    mb.finish("shelf_b", "furniture", PART("shelf_b"), bevel=0.003)

    # low cabinet with two doors and short legs (carries the TV)
    mb = MB((2.72, 0.22, 0.0))
    mb.boxb(P["walnut"], -0.40, 0.40, -0.20, 0.18, 0.08, 0.48)
    for sx in (-1, 1):
        mb.boxb(P["walnut"], (0.003 if sx > 0 else -0.395), (0.395 if sx > 0 else -0.003), 0.18, 0.20, 0.095, 0.465)
        mb.ell(P["brass"], (sx * 0.035, 0.208, 0.33), (0.009, 0.009, 0.009), seg=10, rings=6)
        for sy in (-1, 1):
            mb.cyl(P["walnut_dark"], (sx * 0.35, sy * 0.15, 0.04), 0.018, 0.08, r2=0.012, seg=12)
    mb.finish("cabinet", "furniture", PART("cabinet"), bevel=0.004)

    # bed corner in the near right: walnut frame, mattress, ember-rust blanket, cream pillow
    mb = MB()
    mb.boxb(P["walnut"], 3.30, 3.92, 2.50, 3.62, 0.08, 0.30)
    for (x, y) in ((3.34, 2.54),):
        mb.boxb(P["walnut_dark"], x - 0.03, x + 0.03, y - 0.03, y + 0.03, 0.0, 0.08)
    mb.boxb(P["mattress"], 3.33, 3.92, 2.53, 3.62, 0.30, 0.48)
    mb.finish("bed", "furniture", PART("bed"), bevel=0.01)
    mb = MB()
    B_ = P["blanket"]
    mb.boxb(B_, 3.29, 3.92, 2.49, 3.40, 0.47, 0.51)
    mb.boxb(B_, 3.27, 3.30, 2.49, 3.40, 0.22, 0.51)
    mb.boxb(B_, 3.27, 3.92, 2.47, 2.50, 0.20, 0.51)
    rnd = random.Random(5)
    for k in range(7):
        mb.ell(B_, (rnd.uniform(3.4, 3.85), rnd.uniform(2.6, 3.3), 0.505), (rnd.uniform(0.08, 0.16), rnd.uniform(0.05, 0.12), 0.035))
    mb.box(P["pillow"], (3.66, 3.48, 0.54), (0.55, 0.22, 0.10), r=(6, 0, 3))
    mb.finish("bed_blanket", "furniture", PART("bed"), bevel=0.02)


# =========================================================================== PROPS
def build_props():
    rnd = random.Random(23)

    # 2 monitor ---------------------------------------------------------------
    mon_loc, mon_rot = (1.10, 0.22, 0.75), (0, 0, -12)
    mb = MB(mon_loc, mon_rot)
    mb.box(P["steel"], (0, -0.03, 0.006), (0.24, 0.17, 0.012))
    mb.box(P["steel"], (0, -0.055, 0.15), (0.05, 0.025, 0.28))
    mb.box(P["steel"], (0, -0.035, 0.29), (0.12, 0.03, 0.10))
    mb.box(P["black"], (0, 0, 0.295), (0.55, 0.03, 0.33))
    mb.finish("monitor", "props", PROP("monitor"), bevel=0.003)
    mb = MB(mon_loc, mon_rot)
    mb.boxb(P["scr_mon_bg"], -0.265, 0.265, 0.0150, 0.0155, 0.150, 0.448)
    for ch in range(6):
        z = 0.42 - ch * 0.046
        pts = []
        ph = rnd.uniform(0, 6)
        for i in range(90):
            x = -0.25 + 0.5 * i / 89
            v = 0.009 * math.sin(x * 70 + ph) + 0.006 * math.sin(x * 190 + ph * 2) + rnd.uniform(-0.004, 0.004)
            pts.append((x, 0.0158, z + v))
        mb.ribbon(P["scr_mon_tr"], pts, 0.0022)
    mb.finish("monitor_screen", "props", PROP("monitor", screen="monitor", live=1))

    # 1 EEG headset over the monitor's top-right corner ------------------------
    mb = MB((1.33, 0.21, 1.07), (0, 14, -12))
    rx, ry, rz, zc = 0.10, 0.11, 0.15, 0.026
    def ep(th, ph_):
        t, p_ = math.radians(th), math.radians(ph_)
        return Vector((rx * math.sin(t) * math.cos(p_), ry * math.sin(t) * math.sin(p_), zc + rz * math.cos(t)))
    for k in range(10):
        ph_ = k * 36
        mb.tube(P["eeg"], [ep(th, ph_) for th in range(4, 104, 10)], 0.0045, seg=6, n=2)
    for th in (38, 66, 100):
        mb.tube(P["eeg"], [ep(th, ph_) for ph_ in range(0, 361, 15)], 0.0045, seg=6, n=2)
    for k in range(10):
        for th in (52, 84):
            pnt = ep(th, k * 36 + 18)
            nrm = (pnt - Vector((0, 0, zc))).normalized()
            q = nrm.to_track_quat("Z", "Y").to_matrix().to_4x4()
            mb.cyl(P["black"], (0, 0, 0), 0.0065, 0.022, seg=8, M=Matrix.Translation(pnt) @ q)
    pnt = ep(30, 270)
    nrm = (pnt - Vector((0, 0, zc))).normalized()
    q = nrm.to_track_quat("Z", "Y").to_matrix().to_4x4()
    mb.cyl(P["white"], (0, 0, 0.004), 0.042, 0.005, seg=8, M=Matrix.Translation(pnt) @ q, smooth=False)
    mb.finish("eeg_headset", "props", PROP("eeg_headset"))
    mb = MB()
    for i, col in enumerate((P["ember"], P["note_y"], P["pcb_g"], P["red"], P["white"])):
        x = 1.385 + i * 0.006
        mb.tube(col, [(1.33, 0.17, 1.22), (x + 0.03, 0.15 + i * 0.008, 1.16), (x + 0.045, 0.16 + i * 0.01, 1.0),
                      (x + 0.04, 0.17 + i * 0.012, 0.85), (x + 0.05 + i * 0.01, 0.20 + i * 0.01, 0.755)], 0.0022, seg=6)
    mb.finish("eeg_headset_leads", "props", PROP("eeg_headset"))

    # 1b drone on shelf_b -------------------------------------------------------
    mb = MB((0.12, 1.30, 1.89))
    mb.box(P["grey"], (0, 0, 0.03), (0.07, 0.09, 0.028))
    mb.box(P["pcb_k"], (0, 0.005, 0.05), (0.05, 0.06, 0.012))
    for sx in (-1, 1):
        mb.box(P["black"], (sx * 0.03, 0, 0.008), (0.006, 0.08, 0.016))
        for sy in (-1, 1):
            end = Vector((sx * 0.07, sy * 0.07, 0.034))
            mb.tube(P["black"], [(0, 0, 0.034), tuple(end)], 0.006, seg=6, smooth_pts=False)
            mb.cyl(P["grey"], (end.x, end.y, 0.045), 0.011, 0.02, seg=12)
            mb.box(P["black"], (end.x, end.y, 0.057), (0.085, 0.008, 0.002), r=(0, 0, 30 * sx * sy))
            mb.lathe(P["black"], [(0.050, 0.035), (0.054, 0.035), (0.054, 0.06), (0.050, 0.06)], seg=28,
                     M=Matrix.Translation((end.x, end.y, 0.0)), closed=True)
    mb.cyl(P["black"], (0, 0.05, 0.03), 0.008, 0.012, rot=(90, 0, 0), seg=10)
    mb.finish("drone", "props", PROP("drone"))

    # 3 rehab controller on the bench -----------------------------------------
    mb = MB((0.36, 0.90, 0.75), (0, 0, 8))
    mb.lathe(P["fabric"], [(0.040, -0.09), (0.046, -0.09), (0.046, 0.09), (0.040, 0.09)], seg=20,
             M=TRS((0, 0, 0.032), (0, 90, 0), (0.7, 1.0, 1.0)), closed=True)
    mb.box(P["black"], (0.0, 0.0, 0.058), (0.075, 0.048, 0.022))
    mb.box(P["white"], (0.0, -0.032, 0.0425), (0.16, 0.012, 0.002), r=(8, 0, 0))
    mb.cyl(P["ember"], (-0.015, 0.0, 0.071), 0.007, 0.006, seg=12)
    mb.cyl(P["cream"], (0.012, 0.0, 0.071), 0.007, 0.006, seg=12)
    mb.box(P["grey"], (0.0, 0.03, 0.035), (0.05, 0.02, 0.005))
    mb.finish("rehab_controller", "props", PROP("rehab_controller"), bevel=0.002)

    # 3b certificate pinned on the left wall above the bench -------------------
    mb = MB()
    mb.boxb(P["cream"], 0.002, 0.006, 0.98 - 0.1485, 0.98 + 0.1485, 1.06, 1.27)
    mb.boxb(P["brass"], 0.006, 0.0068, 0.84, 1.12, 1.245, 1.25)
    mb.boxb(P["brass"], 0.006, 0.0068, 0.84, 1.12, 1.08, 1.085)
    mb.boxb(P["ink"], 0.006, 0.0066, 0.90, 1.06, 1.19, 1.205)
    for k in range(3):
        mb.boxb(P["ink"], 0.006, 0.0066, 0.88, 1.08, 1.15 - k * 0.018, 1.155 - k * 0.018)
    mb.cyl(P["ember"], (0.0068, 1.07, 1.10), 0.018, 0.0016, rot=(0, 90, 0), seg=16)
    for (y, z) in ((0.84, 1.26), (1.12, 1.26)):
        mb.ell(P["ember"], (0.010, y, z), (0.005, 0.005, 0.005), seg=8, rings=5)
    mb.finish("certificate", "props", PROP("certificate"))

    # 4 TEER device + well plate ------------------------------------------------
    mb = MB((0.26, 1.28, 0.75), (0, 0, -90))     # front panel faces +X
    mb.box(P["lightgrey"], (0, 0, 0.045), (0.20, 0.16, 0.09))
    mb.box(P["grey"], (0, 0.081, 0.045), (0.19, 0.003, 0.08))
    mb.box(P["lcd_off"], (-0.045, 0.083, 0.06), (0.07, 0.002, 0.03))
    for i, x in enumerate((0.02, 0.05, 0.08)):
        mb.cyl(P["bnc"], (x, 0.088, 0.035), 0.0065, 0.012, rot=(90, 0, 0), seg=12)
    mb.cyl(P["black"], (-0.06, 0.085, 0.025), 0.007, 0.008, rot=(90, 0, 0), seg=12)
    mb.finish("teer_device", "props", PROP("teer_device"), bevel=0.003)
    mb = MB((0.47, 1.22, 0.75), (0, 0, 90))
    mb.box(P["plate"], (0, 0, 0.01), (0.128, 0.085, 0.02))
    for i in range(4):
        for j in range(3):
            mb.cyl(P["media"], (-0.045 + i * 0.03, -0.026 + j * 0.026, 0.017), 0.010, 0.006, seg=14)
    mb.finish("teer_plate", "props", PROP("teer_device"))
    mb = MB()   # chopstick electrodes on a lead, resting across the plate
    for dx in (-0.006, 0.006):
        mb.cyl(P["chrome"], (0.47 + dx, 1.20, 0.785), 0.0022, 0.13, rot=(80, 0, 0), seg=8)
    mb.box(P["black"], (0.47, 1.135, 0.775), (0.026, 0.022, 0.012))
    mb.tube(P["black"], [(0.47, 1.125, 0.775), (0.42, 1.10, 0.758), (0.37, 1.20, 0.755), (0.345, 1.26, 0.78)], 0.0025, seg=6)
    mb.finish("teer_electrodes", "props", PROP("teer_device"))

    # 5 laptop (screen faces +X, 20 deg toward -Y) -----------------------------
    lap_loc, lap_rot = (0.34, 1.68, 0.75), (0, 0, -110)
    mb = MB(lap_loc, lap_rot)
    mb.box(P["alu"], (0, 0, 0.008), (0.32, 0.22, 0.016))
    mb.box(P["black"], (0, 0.01, 0.0162), (0.28, 0.10, 0.001))
    mb.box(P["grey"], (0, 0.075, 0.0162), (0.10, 0.06, 0.0008))
    hinge = Vector((0, -0.11, 0.016))
    Rl = TRS(tuple(hinge), (15, 0, 0))
    mb.box(P["alu"], (0, 0.0, 0.105), (0.32, 0.006, 0.21), M=Rl)
    mb.finish("laptop", "props", PROP("laptop"), bevel=0.002)
    mb = MB(lap_loc, lap_rot)
    mb.box(P["scr_lap_bg"], (0, 0.0032, 0.11), (0.29, 0.0004, 0.18), M=Rl)
    mb.box(P["scr_lap_ui"], (-0.09, 0.0036, 0.11), (0.09, 0.0004, 0.16), M=Rl)
    mb.box(P["scr_lap_ui"], (0.05, 0.0036, 0.16), (0.16, 0.0004, 0.05), M=Rl)
    pts = [(0.05 - 0.07 + 0.14 * i / 30, 0.0038, 0.07 + 0.025 * math.exp(-((i - 15) / 6.0) ** 2) + 0.004 * math.sin(i)) for i in range(31)]
    pts = [tuple(Rl @ Vector(p)) for p in pts]
    mb.ribbon(P["scr_lap_ui"], pts, 0.002, normal=tuple((Rl.to_3x3() @ Vector((0, 1, 0)))))
    mb.finish("laptop_screen", "props", PROP("laptop", screen="laptop", live=1))

    # 6 helmet on a wall hook ---------------------------------------------------
    mb = MB((2.48, 0.14, 1.52), (-8, 0, 0))
    hm = TRS((0, 0, 0.07), (0, 0, 0), (0.13, 0.15, 0.15))
    bm = mb.bm
    v = bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=1.0)["verts"]
    kill = [x for x in v if x.co.z < -0.45 or (x.co.y > 0.15 and x.co.z < 0.05) or (x.co.y > 0.55 and x.co.z < 0.2)]
    bmesh.ops.delete(bm, geom=kill, context="VERTS")
    v = [x for x in v if x.is_valid]
    for x in v:
        x.co = hm @ x.co
    mb._tag(mb._faces_of(v), P["helmet"], True)
    mb.finish("helmet", "props", PROP("helmet"), solidify=0.008)
    mb = MB((2.48, 0.14, 1.52), (-8, 0, 0))
    q = TRS((0.128, -0.01, 0.07), (0, 90, 0))
    mb.box(P["perf"], (0, 0, 0.004), (0.10, 0.075, 0.003), M=q @ TRS((0, 0, 0), (0, 0, 0)))
    mb.box(P["pcb_b"], (0.02, 0.015, 0.012), (0.03, 0.02, 0.010), M=q)
    mb.box(P["pcb_k"], (-0.025, -0.012, 0.012), (0.025, 0.018, 0.012), M=q)
    mb.box(P["pcb_b"], (0.015, -0.025, 0.010), (0.02, 0.015, 0.008), M=q)
    mb.tube(P["red"], [(0.14, 0.01, 0.05), (0.16, 0.03, 0.02), (0.14, 0.05, -0.01)], 0.0018, seg=5)
    mb.tube(P["pcb_b"], [(0.14, -0.02, 0.05), (0.165, 0.0, 0.0), (0.15, 0.02, -0.03)], 0.0018, seg=5)
    mb.tube(P["strap"], [(0.12, 0.02, -0.01), (0.11, 0.05, -0.10), (0.0, 0.07, -0.16), (-0.11, 0.05, -0.10), (-0.12, 0.02, -0.01)],
            0.009, seg=8, flat=0.25)
    mb.finish("helmet_parts", "props", PROP("helmet"))
    mb = MB()
    mb.cyl(P["steel"], (2.48, 0.04, 1.72), 0.03, 0.006, rot=(90, 0, 0), seg=16)
    mb.tube(P["steel"], [(2.48, 0.0, 1.72), (2.48, 0.08, 1.72), (2.48, 0.12, 1.74)], 0.006, seg=8)
    mb.finish("helmet_hook", "props", PROP("helmet"))

    # 7 reaction timer: clear acrylic sandwich, LCD, arcade button, LED ---------
    mb = MB((1.52, 0.52, 0.75), (0, 0, -15))
    for y in (-0.045, 0.045):
        mb.box(P["acrylic"], (0, y, 0.037), (0.16, 0.003, 0.07))
    for sx in (-1, 1):
        for sz in (0.008, 0.066):
            mb.cyl(P["brass"], (sx * 0.072, 0, sz), 0.003, 0.088, rot=(90, 0, 0), seg=8)
    mb.box(P["pcb_b"], (0.01, -0.015, 0.035), (0.068, 0.002, 0.053))
    mb.box(P["black"], (0.0, -0.01, 0.045), (0.018, 0.008, 0.01))
    mb.box(P["pcb_g"], (-0.03, 0.036, 0.040), (0.080, 0.002, 0.036))
    mb.box(P["black"], (-0.03, 0.0385, 0.040), (0.074, 0.002, 0.028))
    mb.box(P["led_lcd"], (-0.03, 0.0405, 0.040), (0.068, 0.0006, 0.022))
    mb.cyl(P["black"], (0.048, 0.050, 0.035), 0.016, 0.008, rot=(90, 0, 0), seg=20)
    mb.ell(P["red"], (0.048, 0.054, 0.035), (0.0125, 0.008, 0.0125), rot=(0, 0, 0), seg=16, rings=8)
    mb.ell(P["led_red"], (0.048, 0.049, 0.062), (0.0035, 0.0035, 0.0035), seg=10, rings=6)
    for i, col in enumerate((P["ember"], P["pcb_g"], P["note_y"], P["red"])):
        mb.tube(col, [(0.0, -0.013, 0.02 + i * 0.008), (-0.02, 0.01, 0.01 + i * 0.006), (-0.04, 0.035, 0.02 + i * 0.01)], 0.0012, seg=5)
    mb.finish("reaction_timer", "props", PROP("reaction_timer"))

    # 8 hydro rig on the sill: pot + plant, Pi + camera on a gantry, lanyard ----
    mb = MB((1.80, 0.08, 1.02))
    mb.lathe(P["terracotta"], [(0, 0), (0.055, 0), (0.07, 0.11), (0.075, 0.11), (0.075, 0.125), (0.064, 0.125), (0.062, 0.115), (0, 0.115)], seg=28, M=Matrix.Translation((0.03, 0, 0)))
    leaves = [((0.03, 0.0, 0.20), (0.035, 0.020, 0.08), (10, 0, 0)), ((0.06, 0.03, 0.19), (0.03, 0.018, 0.07), (25, 20, 40)),
              ((0.00, -0.03, 0.18), (0.03, 0.02, 0.07), (-20, -15, 0)), ((0.07, -0.025, 0.24), (0.025, 0.015, 0.06), (-10, 30, 20)),
              ((-0.005, 0.03, 0.25), (0.03, 0.018, 0.06), (25, -25, 60)), ((0.035, 0.0, 0.28), (0.022, 0.014, 0.045), (0, 10, 90)),
              ((0.09, 0.01, 0.17), (0.03, 0.016, 0.06), (0, 50, 10))]
    for c, rr, rot in leaves:
        mb.ell(P["leaf"] if c[2] < 0.22 else P["leaf2"], c, rr, rot=rot, seg=14, rings=8)
    mb.tube(P["leaf"], [(0.03, 0, 0.115), (0.032, 0.0, 0.2), (0.035, 0, 0.27)], 0.004, seg=6)
    mb.box(P["black"], (-0.04, 0.0, 0.003), (0.18, 0.12, 0.006))
    mb.box(P["alu"], (-0.09, -0.03, 0.135), (0.016, 0.016, 0.26))
    mb.box(P["alu"], (-0.03, -0.03, 0.255), (0.14, 0.016, 0.014))
    mb.box(P["pcb_g"], (-0.055, -0.03, 0.272), (0.085, 0.056, 0.004))
    mb.box(P["chrome"], (-0.08, -0.03, 0.282), (0.02, 0.016, 0.014))
    mb.box(P["black"], (-0.035, -0.025, 0.279), (0.014, 0.014, 0.009))
    mb.ell(P["led_green"], (-0.02, -0.052, 0.276), (0.003, 0.003, 0.003), seg=8, rings=5)
    mb.box(P["pcb_g"], (0.032, -0.03, 0.245), (0.025, 0.025, 0.003))
    mb.cyl(P["black"], (0.032, -0.03, 0.238), 0.006, 0.008, seg=10)
    mb.tube(P["pcb_b"], [(-0.02, -0.03, 0.262), (-0.025, 0.01, 0.20), (-0.03, 0.03, 0.12), (-0.04, 0.035, 0.09)],
            0.008, seg=6, flat=0.2, up=(0, 1, 0))
    mb.tube(P["pcb_b"], [(-0.045, -0.03, 0.262), (-0.05, -0.065, 0.20), (-0.045, -0.07, 0.14), (-0.04, 0.035, 0.09)],
            0.008, seg=6, flat=0.2, up=(0, 1, 0))
    mb.box(P["white"], (-0.04, 0.042, 0.06), (0.055, 0.004, 0.08), r=(-8, 0, 0))
    mb.finish("hydro_rig", "props", PROP("hydro_rig"))

    # 9 phone leaning on a small stand, yawed toward camera A ------------------
    yaw = -math.degrees(math.atan2(2.75 - 1.72, 3.05 - 0.30))
    mb = MB((1.72, 0.30, 0.75), (0, 0, yaw))
    mb.box(P["black"], (0, 0.0, 0.004), (0.07, 0.08, 0.008))
    mb.box(P["black"], (0, -0.02, 0.05), (0.06, 0.01, 0.10), r=(-22, 0, 0))
    mb.box(P["grey"], (0, 0.004, 0.084), (0.072, 0.009, 0.15), r=(-20, 0, 0))
    mb.finish("phone", "props", PROP("phone"), bevel=0.002)
    mb = MB((1.72, 0.30, 0.75), (0, 0, yaw))
    Rp = TRS((0, 0.004, 0.084), (-20, 0, 0))
    mb.box(P["scr_phone"], (0, 0.0047, 0), (0.064, 0.0004, 0.138), M=Rp)
    mb.finish("phone_screen", "props", PROP("phone", screen="phone", live=1))

    # 10 wall screen (dashboard) on the back wall ------------------------------
    mb = MB()
    mb.boxb(P["black"], 0.13, 0.59, 0.015, 0.045, 1.28, 1.55)
    mb.boxb(P["steel"], 0.30, 0.42, 0.0, 0.015, 1.36, 1.47)
    mb.finish("wall_screen", "props", PROP("wall_screen"), bevel=0.002)
    mb = MB()
    yy = 0.0455
    mb.boxb(P["scr_wall_bg"], 0.14, 0.58, 0.045, yy, 1.29, 1.54)
    for (x0, x1, z0, z1, mm) in ((0.15, 0.30, 1.43, 1.53, "scr_wall_ui"), (0.31, 0.45, 1.43, 1.53, "scr_wall_ui"),
                                  (0.46, 0.57, 1.43, 1.53, "scr_wall_em"), (0.15, 0.40, 1.30, 1.42, "scr_wall_ui"),
                                  (0.41, 0.57, 1.30, 1.42, "scr_wall_ui")):
        mb.boxb(P[{"scr_wall_ui": "scr_wall_ui", "scr_wall_em": "scr_wall_em"}[mm]], x0, x1, yy, yy + 0.0004, z0, z1)
    mb.finish("wall_screen_display", "props", PROP("wall_screen", screen="wall_screen", live=1))

    # 12 books on shelf_a with two bookends --------------------------------------
    mb = MB()
    y = 0.865
    mb.boxb(P["steel"], 0.04, 0.17, y, y + 0.003, 1.45, 1.452)
    mb.boxb(P["steel"], 0.04, 0.17, y, y + 0.003, 1.45, 1.60)
    y += 0.006
    books = []
    for i in range(14):
        t = rnd.uniform(0.032, 0.058)
        h = rnd.uniform(0.17, 0.23)
        d = rnd.uniform(0.14, 0.19)
        books.append((t, h, d))
    for i, (t, h, d) in enumerate(books):
        if i == 9:
            # lying stack of three
            for k in range(3):
                hh = 0.035
                mb.boxb(P["books"][(i + k + 3) % 14], 0.03, 0.03 + 0.20 - k * 0.02, y, y + 0.16 - k * 0.015,
                        1.45 + k * hh, 1.45 + (k + 1) * hh - 0.002)
            y += 0.165
        col = P["books"][i % 14]
        lean = 0.0
        if i == 13:
            lean = 12
        mb.box(col, (0.03 + d / 2, y + t / 2, 1.45 + h / 2), (d, t, h), r=(lean, 0, 0))
        if i % 3 == 0:
            mb.box(P["cream"] if i % 2 else P["brass"], (0.03 + d + 0.0005, y + t / 2, 1.45 + h * 0.78), (0.001, t * 0.9, 0.012))
        y += t + 0.002
    yend = min(y + 0.03, 1.82)
    mb.boxb(P["steel"], 0.04, 0.17, yend - 0.003, yend, 1.45, 1.452)
    mb.boxb(P["steel"], 0.04, 0.17, yend - 0.003, yend, 1.45, 1.60)
    mb.finish("books", "props", PROP("books"))

    # 13 TV on the cabinet ---------------------------------------------------------
    mb = MB((2.72, 0.20, 0.48), (0, 0, 10))
    mb.box(P["black"], (0, 0, 0.175), (0.50, 0.045, 0.29))
    for sx in (-1, 1):
        mb.box(P["black"], (sx * 0.18, 0.0, 0.01), (0.05, 0.12, 0.02))
    mb.finish("tv", "props", PROP("tv"), bevel=0.003)
    mb = MB((2.72, 0.20, 0.48), (0, 0, 10))
    mb.box(P["scr_tv"], (0, 0.0228, 0.18), (0.47, 0.0004, 0.26))
    mb.box(P["scr_tv2"], (0, 0.0232, 0.13), (0.47, 0.0004, 0.07))
    mb.finish("tv_screen", "props", PROP("tv", screen="tv", live=1))

    # 14 speaker on the desk corner ------------------------------------------------
    mb = MB((0.20, 0.20, 0.75), (0, 0, -45))
    mb.box(P["walnut"], (0, 0, 0.11), (0.14, 0.14, 0.22))
    mb.box(P["fabric"], (0, 0.0705, 0.13), (0.124, 0.004, 0.15))
    mb.cyl(P["chrome"], (-0.03, 0.073, 0.03), 0.011, 0.012, rot=(90, 0, 0), seg=16)
    mb.ell(P["led_amber"], (0.035, 0.0705, 0.03), (0.0035, 0.0035, 0.0035), seg=8, rings=5)
    mb.finish("speaker", "props", PROP("speaker"), bevel=0.004)

    # 15 lego: half-built set on a base plate, loose bricks, booklet ----------------
    mb = MB((0.38, 1.98, 0.75), (0, 0, 6))
    LG = P["lego"]
    mb.box(LG["green"], (0, 0, 0.002), (0.25, 0.25, 0.004))
    bw, bh = 0.032, 0.0096
    cols = ["white", "white", "grey", "white", "tan", "white", "grey"]
    for lvl in range(7):
        z = 0.004 + lvl * bh + bh / 2
        n_back = 5 if lvl < 5 else 3
        for i in range(n_back):
            off = (bw / 2) * (lvl % 2)
            mb.box(LG[cols[(i + lvl) % len(cols)]], (-0.08 + off + i * bw, -0.06, z), (bw - 0.0006, 0.016, bh - 0.0004))
        if lvl < 4:
            for i in range(4):
                mb.box(LG[cols[(i + lvl + 2) % len(cols)]], (-0.088, -0.06 + 0.024 + i * bw - (bw / 2) * (lvl % 2), z), (0.016, bw - 0.0006, bh - 0.0004))
        if lvl < 2:
            for i in range(3):
                mb.box(LG["grey"], (-0.08 + 0.016 + i * bw, 0.07, z), (bw - 0.0006, 0.016, bh - 0.0004))
    for lvl in range(13):     # a tower at the back corner to 0.13
        z = 0.004 + lvl * bh + bh / 2
        mb.box(LG["dkgrey"] if lvl % 4 == 3 else LG["grey"], (0.075, -0.07, z), (0.032, 0.032, bh - 0.0004))
    mb.box(LG["red"], (0.075, -0.07, 0.004 + 13 * bh + 0.008), (0.036, 0.036, 0.016))
    mb.box(LG["blue"], (-0.02, 0.0, 0.004 + 0.003), (0.064, 0.064, 0.0032))
    for (x, y_, c, rz) in ((0.10, 0.09, "red", 20), (0.06, 0.11, "yellow", -15), (0.115, 0.03, "blue", 50),
                           (-0.03, 0.11, "white", 5), (0.14, -0.13, "yellow", 30), (0.16, 0.06, "red", -40)):
        mb.box(LG[c], (x, y_, 0.004 + bh / 2), (bw, 0.016, bh), r=(0, 0, rz))
    mb.box(P["cream"], (-0.12, -0.13, 0.0035), (0.15, 0.21, 0.004), r=(0, 0, -18))
    mb.box(LG["blue"], (-0.12, -0.13, 0.0058), (0.13, 0.09, 0.0006), r=(0, 0, -18))
    mb.finish("lego", "props", PROP("lego"))

    # 16 mug with coffee and three older ring stains ---------------------------------
    mb = MB((0.80, 0.50, 0.75))
    mb.lathe(P["ceramic"], [(0, 0), (0.040, 0), (0.0425, 0.004), (0.0425, 0.095), (0.0395, 0.095), (0.0395, 0.008), (0, 0.008)], seg=32)
    mb.cyl(P["coffee"], (0, 0, 0.075), 0.0396, 0.002, seg=32)
    mb.tube(P["ceramic"], [(0.040, 0, 0.078), (0.066, 0, 0.072), (0.068, 0, 0.040), (0.040, 0, 0.026)], 0.0055, seg=8)
    mb.finish("mug", "props", PROP("mug"))
    mb = MB()
    for (x, y_) in ((0.90, 0.58), (0.70, 0.62), (0.93, 0.42)):
        mb.lathe(P["stain"], [(0.036, 0.0), (0.041, 0.0), (0.041, 0.0004), (0.036, 0.0004)], seg=32,
                 M=Matrix.Translation((x, y_, 0.75)), closed=True)
    mb.finish("mug_stains", "props", PROP("mug"))

    # 17 Luca's bed, lead and collar on a hook, chew toy ---------------------------
    lb = Vector((3.38, 0.52, 0.0)) + nudge("luca_bed", dx=0.09, why="clears the cabinet corner (bed r 0.35 overlapped the cabinet by ~7 cm)")
    mb = MB(tuple(lb))
    mb.lathe(P["dogbed"], [(0, 0), (0.35, 0), (0.352, 0.09), (0.33, 0.155), (0.28, 0.16), (0.245, 0.12), (0.235, 0.08), (0, 0.075)], seg=40)
    mb.cyl(P["dogbed_in"], (0, 0, 0.082), 0.235, 0.014, seg=40)
    mb.finish("luca_bed", "props", PROP("luca_bed"))
    mb = MB()
    mb.tube(P["steel"], [(3.80, 0.0, 1.10), (3.80, 0.05, 1.10), (3.80, 0.07, 1.125)], 0.006, seg=8)
    mb.tube(P["lead"], [(3.79, 0.06, 1.105), (3.75, 0.05, 0.90), (3.78, 0.04, 0.72), (3.83, 0.04, 0.88), (3.81, 0.06, 1.105)], 0.006, seg=8)
    mb.lathe(P["lead"], [(0.055, -0.008), (0.062, -0.008), (0.062, 0.008), (0.055, 0.008)], seg=24,
             M=TRS((3.80, 0.035, 1.04), (80, 0, 0)), closed=True)
    mb.cyl(P["brass"], (3.80, 0.04, 0.975), 0.012, 0.004, rot=(90, 0, 0), seg=12)
    mb.tube(P["ember"], [(3.05, 0.92, 0.02), (3.10, 0.95, 0.02), (3.15, 0.93, 0.02)], 0.016, seg=8)
    mb.ell(P["ember"], (3.04, 0.92, 0.022), (0.024, 0.024, 0.022), seg=10, rings=6)
    mb.ell(P["ember"], (3.16, 0.93, 0.022), (0.024, 0.024, 0.022), seg=10, rings=6)
    mb.finish("luca_bed_things", "props", PROP("luca_bed"))

    # 17b Luca's pinboard with ~14 photo prints -------------------------------------
    mb = MB()
    mb.boxb(P["walnut"], 2.98, 3.68, 0.0, 0.022, 1.18, 1.68)
    mb.boxb(P["cork"], 3.00, 3.66, 0.0, 0.024, 1.20, 1.66)
    k = 0
    for r_ in range(3):
        for c_ in range(5):
            if k >= 14:
                break
            cx = 3.07 + c_ * 0.13 + rnd.uniform(-0.015, 0.015)
            cz = 1.59 - r_ * 0.145 + rnd.uniform(-0.012, 0.012)
            land = (k % 3 != 1)
            w, h = (0.10, 0.075) if land else (0.075, 0.10)
            rot = rnd.uniform(-7, 7)
            mb.box(P["paper"], (cx, 0.0255, cz), (w, 0.001, h), r=(0, rot, 0))
            mb.box(P["photos"][k % 8], (cx, 0.0262, cz + 0.004), (w - 0.012, 0.0006, h - 0.02), r=(0, rot, 0))
            mb.ell(P["ember"] if k % 2 else P["cream"], (cx, 0.03, cz + h / 2 - 0.01), (0.005, 0.005, 0.005), seg=8, rings=5)
            k += 1
    mb.finish("luca_board", "props", PROP("luca_board"))

    # 18 basketball ---------------------------------------------------------------
    mb = MB((0.30, 2.52, 0.12), (10, 20, 30))
    mb.ell(P["ball"], (0, 0, 0), (0.12, 0.12, 0.12), seg=32, rings=16)
    mb.lathe(P["black"], [(0.1202, -0.0025), (0.1205, 0.0), (0.1202, 0.0025)], seg=48, closed=True)
    mb.lathe(P["black"], [(0.1202, -0.0025), (0.1205, 0.0), (0.1202, 0.0025)], seg=48, closed=True, M=TRS((0, 0, 0), (90, 0, 0)))
    for sgn in (-1, 1):
        mb.lathe(P["black"], [(0.085, -0.0025), (0.0852, 0.0), (0.085, 0.0025)], seg=40, closed=True,
                 M=TRS((sgn * 0.085, 0, 0), (0, 90, 0)))
    mb.finish("basketball", "props", PROP("basketball"))

    # 19 envelope with ember seal dot and a pen across it -------------------------------
    mb = MB((1.95, 0.56, 0.75), (0, 0, -12))
    mb.box(P["cream"], (0, 0, 0.002), (0.22, 0.11, 0.004))
    mb.prism(P["paper"], [(-0.11, 0.055), (0.11, 0.055), (0.0, -0.005)], 0.004, 0.0046)
    mb.cyl(P["ember"], (0, -0.004, 0.0052), 0.012, 0.003, seg=18)
    mb.cyl(P["black"], (0.02, 0.0, 0.0115), 0.0045, 0.14, rot=(0, 90, 28), seg=10)
    mb.cyl(P["brass"], (0.083, 0.033, 0.0115), 0.0047, 0.015, rot=(0, 90, 28), seg=10)
    mb.finish("envelope", "props", PROP("envelope"))

    # 20 CV clipboard propped against the wall at 70 deg ------------------------------
    mb = MB((2.05, 0.10, 0.75))
    R = TRS((0, 0.02, 0.0), (20, 0, 0))
    mb.box(P["masonite"], (0, 0, 0.16), (0.23, 0.006, 0.32), M=R)
    mb.box(P["paper"], (0, 0.004, 0.15), (0.21, 0.001, 0.28), M=R)
    for i in range(12):
        w = 0.15 if i % 4 else 0.09
        mb.box(P["ink"], (-0.08 + w / 2, 0.0047, 0.26 - i * 0.017), (w, 0.0004, 0.004), M=R)
    mb.box(P["steel"], (0, 0.007, 0.305), (0.09, 0.012, 0.03), M=R)
    mb.finish("cv_clipboard", "props", PROP("cv_clipboard"))

    # 21 photo frame with strut ------------------------------------------------------
    mb = MB((0.52, 0.14, 0.75), (0, 0, -25))
    R = TRS((0, 0, 0), (10, 0, 0))
    mb.box(P["black"], (0, 0, 0.09), (0.13, 0.016, 0.18), M=R)
    mb.box(P["cream"], (0, 0.0082, 0.09), (0.11, 0.0006, 0.16), M=R)
    mb.box(P["photos"][2], (0, 0.0087, 0.09), (0.08, 0.0006, 0.12), M=R)
    mb.box(P["photos"][5], (0, 0.0090, 0.07), (0.08, 0.0006, 0.05), M=R)
    mb.box(P["black"], (0, -0.045, 0.06), (0.03, 0.004, 0.13), r=(-30, 0, 0))
    mb.finish("photo_frame", "props", PROP("photo_frame"))

    # 22 lamp: weighted base, two-part arm, amber enamel cone shade ---------------------
    base = Vector((0.50, 0.42, 0.75))
    elbow = Vector((0.45, 0.35, 1.12))
    shade_c = Vector((0.62, 0.62, 1.16))
    aim = Vector((0.62, 0.66, 0.75)) + nudge("lamp (light aim point)", dx=-0.12, dy=0.06,
                                              why="the cone spilled past the desk's inner corner and lit the rug "
                                                  "brighter than the desk; aim moved onto the corner/bench start")
    sh_dir = (shade_c - aim).normalized()        # shade axis, apex direction (light axis = -sh_dir)
    apex = shade_c + sh_dir * 0.085
    pivot = apex + sh_dir * 0.02
    mb = MB()
    mb.lathe(P["steel"], [(0, 0), (0.068, 0), (0.07, 0.006), (0.066, 0.022), (0.03, 0.028), (0, 0.028)], seg=32, M=Matrix.Translation(base))
    mb.cyl(P["steel"], tuple(base + Vector((0, 0, 0.036))), 0.012, 0.018, rot=(90, 0, 0), seg=12)
    mb.tube(P["steel"], [tuple(base + Vector((0, 0, 0.036))), tuple(elbow)], 0.0065, seg=8, smooth_pts=False)
    mb.tube(P["steel"], [tuple(base + Vector((0.012, 0, 0.036))), tuple(elbow + Vector((0.012, 0, 0)))], 0.003, seg=6, smooth_pts=False)
    mb.ell(P["steel"], tuple(elbow), (0.013, 0.013, 0.013), seg=12, rings=8)
    mb.tube(P["steel"], [tuple(elbow), tuple(pivot)], 0.0065, seg=8, smooth_pts=False)
    mb.ell(P["steel"], tuple(pivot), (0.012, 0.012, 0.012), seg=12, rings=8)
    q = (-sh_dir).to_track_quat("Z", "Y").to_matrix().to_4x4()
    Msh = Matrix.Translation(apex) @ q          # local +Z points down the shade toward the opening
    # outer enamel shell (amber) with a closed top
    mb.lathe(P["shade"], [(0, -0.012), (0.03, -0.012), (0.034, 0.0), (0.074, 0.165), (0.076, 0.167)], seg=40, M=Msh, sharp_deg=30)
    mb.finish("lamp", "props", PROP("lamp"))
    # inner cream glow layer, bulb and translucent rim: seen by camera only
    mb = MB()
    mb.lathe(P["shade_in"], [(0.031, 0.002), (0.0715, 0.165)], seg=40, M=Msh)
    mb.ell(P["bulb"], tuple(Msh @ Vector((0, 0, 0.045))), (0.022, 0.022, 0.026), seg=16, rings=8)
    mb.lathe(P["shade_rim"], [(0.0755, 0.157), (0.0765, 0.1675)], seg=40, M=Msh)
    glow = mb.finish("lamp_glow_parts", "props", PROP("lamp", live=1))
    glow.visible_diffuse = False
    glow.visible_glossy = False
    glow.visible_transmission = False
    glow.visible_shadow = False
    LAMP["bulb_pos"] = Msh @ Vector((0, 0, 0.04))
    LAMP["aim"] = aim

    # 24 wall clock -----------------------------------------------------------------
    mb = MB((0.36, 0.0, 1.98))
    Rc = TRS((0, 0, 0), (-90, 0, 0))   # lathe axis +Z -> +Y (out of the wall)
    mb.lathe(P["black"], [(0, 0.0), (0.13, 0.0), (0.13, 0.04), (0.118, 0.04), (0.118, 0.032), (0, 0.032)], seg=48, M=Rc)
    mb.cyl(P["cream"], (0, 0.0325, 0), 0.117, 0.001, rot=(90, 0, 0), seg=48, smooth=False)
    for h_ in range(12):
        a = math.radians(h_ * 30)
        L_ = 0.018 if h_ % 3 == 0 else 0.009
        mb.box(P["black"], (math.sin(a) * (0.105 - L_ / 2), 0.0338, math.cos(a) * (0.105 - L_ / 2)), (0.004, 0.0008, L_), r=(0, a * 180 / math.pi, 0))
    for (ang, L_, w) in ((230.0, 0.065, 0.006), (240.0, 0.095, 0.004)):
        a = math.radians(ang)
        mb.box(P["black"], (math.sin(a) * L_ / 2, 0.035 + w * 0.05, math.cos(a) * L_ / 2), (w, 0.0008, L_), r=(0, ang, 0))
    mb.cyl(P["ember"], (0, 0.036, 0), 0.006, 0.002, rot=(90, 0, 0), seg=12)
    mb.finish("clock", "props", PROP("clock"))


LAMP = {}


# =========================================================================== SET DRESSING
def build_dressing():
    rnd = random.Random(41)
    D = "dressing"
    NP = {"dressing": 1}
    # keyboard, mouse
    mb = MB((1.10, 0.50, 0.75), (0, 0, -4))
    mb.box(P["grey"], (0, 0, 0.009), (0.36, 0.13, 0.018), r=(3, 0, 0))
    for r_ in range(5):
        for c_ in range(14):
            mb.box(P["black"], (-0.162 + c_ * 0.025, -0.045 + r_ * 0.023, 0.019 + r_ * 0.0012), (0.021, 0.019, 0.006))
    mb.finish("dressing_keyboard", D, NP, bevel=0.0015)
    mb = MB((1.40, 0.46, 0.75), (0, 0, -8))
    mb.ell(P["black"], (0, 0, 0.0), (0.03, 0.05, 0.034), seg=20, rings=10, cut_below=0.0)
    mb.finish("dressing_mouse", D, NP)
    # headphones lying on the desk
    mb = MB((0.72, 0.22, 0.75), (0, 0, 15))
    for sx in (-1, 1):
        mb.cyl(P["black"], (sx * 0.085, 0, 0.018), 0.045, 0.036, seg=24)
        mb.cyl(P["fabric"], (sx * 0.085, 0, 0.038), 0.036, 0.006, seg=24)
    mb.tube(P["black"], [(-0.085, 0.04, 0.03), (-0.07, 0.12, 0.012), (0.0, 0.16, 0.009), (0.07, 0.12, 0.012), (0.085, 0.04, 0.03)], 0.009, seg=8, flat=0.5)
    mb.finish("dressing_headphones", D, NP)
    # stack of 3 notebooks in the lamp pool
    mb = MB((0.30, 0.62, 0.75), (0, 0, 15))
    for k, (col, rz) in enumerate(((P["black"], 0), (P["kraft"], 6), (P["cream"], -4))):
        mb.box(col, (k * 0.006, k * 0.004, 0.0075 + k * 0.015), (0.15, 0.21, 0.014), r=(0, 0, rz))
        mb.box(P["paper"], (k * 0.006 + 0.003, k * 0.004, 0.0075 + k * 0.015), (0.146, 0.206, 0.010), r=(0, 0, rz))
    mb.box(P["ember"], (0.012, -0.06, 0.046), (0.02, 0.006, 0.0006), r=(0, 0, -4))
    mb.finish("dressing_notebooks", D, NP, bevel=0.002)
    # pen pot
    mb = MB((1.40, 0.10, 0.75))
    mb.lathe(P["ceramic"], [(0, 0), (0.038, 0), (0.038, 0.10), (0.034, 0.10), (0.034, 0.006), (0, 0.006)], seg=24)
    for i, (col, ax, ay) in enumerate(((P["black"], 8, 4), (P["ember"], -6, 10), (P["pcb_b"], 3, -9), (P["note_y"], -10, -4))):
        mb.cyl(col, (0.008 * math.cos(i * 1.7), 0.008 * math.sin(i * 1.7), 0.11), 0.0045, 0.15, rot=(ax, ay, 0), seg=8)
    mb.finish("dressing_pen_pot", D, NP)
    # tape roll
    mb = MB((1.30, 0.66, 0.75))
    mb.lathe(P["black"], [(0.019, 0), (0.030, 0), (0.030, 0.019), (0.019, 0.019)], seg=28, closed=True)
    mb.finish("dressing_tape", D, NP)
    # sticky notes: back wall (x 0.62-0.72), left wall above the bench, monitor bezel
    mb = MB()
    cols = [P["note_y"], P["cream"], P["ember"], P["note_y"], P["cream"], P["note_y"], P["ember"]]
    for i, (x, z, r) in enumerate(((0.655, 1.41, 4), (0.675, 1.31, -6), (0.66, 1.20, 3), (0.672, 1.09, -3))):
        mb.box(cols[i], (x, 0.0012, z), (0.076, 0.0012, 0.076), r=(0, r, 0))
    for i, (y, z, r) in enumerate(((1.22, 1.13, 5), (1.33, 1.21, -4), (1.50, 1.09, 7))):
        mb.box(cols[i + 4], (0.0012, y, z), (0.0012, 0.076, 0.076), r=(r, 0, 0))
    mb.finish("dressing_notes_wall", D, NP)
    mb = MB((1.10, 0.22, 0.75), (0, 0, -12))
    mb.box(P["note_y"], (-0.245, 0.0168, 0.43), (0.06, 0.0008, 0.06), r=(0, 8, 0))
    mb.box(P["ember"], (0.245, 0.0168, 0.15), (0.06, 0.0008, 0.06), r=(0, -6, 0))
    mb.finish("dressing_notes_monitor", D, NP)

    # bench: breadboards with jumper wires, multimeter, solder, iron, helping hands, drawers
    def breadboard(loc, rz, nwires=7):
        mb = MB(loc, (0, 0, rz))
        mb.box(P["white"], (0, 0, 0.005), (0.165, 0.055, 0.01))
        mb.box(P["lightgrey"], (0, 0, 0.0102), (0.16, 0.004, 0.0004))
        wc = [P["ember"], P["red"], P["pcb_b"], P["note_y"], P["pcb_g"], P["black"], P["white"]]
        for i in range(nwires):
            x0 = rnd.uniform(-0.07, 0.07)
            x1 = x0 + rnd.uniform(-0.05, 0.05)
            y0 = rnd.choice((-0.02, 0.02))
            mb.tube(wc[i % len(wc)], [(x0, y0, 0.010), (x0 * 0.5 + x1 * 0.5, 0.0, 0.010 + rnd.uniform(0.012, 0.03)), (x1, -y0, 0.010)], 0.0017, seg=5)
        mb.box(P["pcb_k"], (rnd.uniform(-0.04, 0.04), 0, 0.013), (0.02, 0.008, 0.005))
        return mb
    breadboard((0.58, 1.60, 0.75), 92).finish("dressing_breadboard_1", D, NP)
    bb2 = breadboard((0.56, 1.02, 0.75), 88)
    bb2.box(P["pcb_g"], (0.03, 0.0, 0.03), (0.08, 0.036, 0.002), r=(70, 0, 0))   # 16x2 LCD propped up
    bb2.finish("dressing_breadboard_2", D, NP)
    # multimeter standing on its tilt foot, facing +X, with leads
    mb = MB((0.10, 1.45, 0.75), (0, 0, -90))
    R = TRS((0, 0, 0), (25, 0, 0))
    mb.box(P["note_y"], (0, 0, 0.09), (0.09, 0.04, 0.18), M=R)
    mb.box(P["black"], (0, 0.0205, 0.13), (0.07, 0.002, 0.04), M=R)
    mb.cyl(P["black"], (0, 0.022, 0.07), 0.022, 0.006, rot=(90, 0, 0), seg=20, M=R)
    mb.finish("dressing_multimeter", D, NP)
    mb = MB()
    mb.tube(P["red"], [(0.13, 1.47, 0.77), (0.20, 1.50, 0.752), (0.32, 1.47, 0.753), (0.45, 1.52, 0.755), (0.54, 1.57, 0.765)], 0.0022, seg=6)
    mb.tube(P["black"], [(0.13, 1.44, 0.77), (0.22, 1.42, 0.752), (0.30, 1.44, 0.753), (0.40, 1.42, 0.752), (0.55, 1.36, 0.755)], 0.0022, seg=6)
    mb.finish("dressing_meter_leads", D, NP)
    # solder spool
    mb = MB((0.58, 1.78, 0.75))
    mb.lathe(P["black"], [(0, 0), (0.032, 0), (0.032, 0.004), (0.02, 0.004), (0.02, 0.031), (0.032, 0.031), (0.032, 0.035), (0, 0.035)], seg=28)
    mb.cyl(P["chrome"], (0, 0, 0.0175), 0.029, 0.026, seg=28)
    mb.tube(P["chrome"], [(0.029, 0, 0.02), (0.05, 0.02, 0.003), (0.08, 0.0, 0.002)], 0.0012, seg=5)
    mb.finish("dressing_solder", D, NP)
    # soldering iron in its stand
    mb = MB((0.58, 1.36, 0.75), (0, 0, 90))
    mb.box(P["black"], (0, 0, 0.006), (0.11, 0.07, 0.012))
    mb.box(P["note_y"], (-0.03, 0, 0.016), (0.035, 0.035, 0.01))
    helix = [(0.03 + 0.06 * t / 40, 0.012 * math.cos(t * 0.9), 0.04 + 0.03 * t / 40 + 0.012 * math.sin(t * 0.9)) for t in range(41)]
    mb.tube(P["chrome"], helix, 0.0012, seg=5, smooth_pts=False)
    mb.tube(P["chrome"], [(0.03, 0, 0.012), (0.03, 0, 0.04)], 0.003, seg=6, smooth_pts=False)
    mb.cyl(P["pcb_b"], (0.03, 0, 0.065), 0.009, 0.10, rot=(0, 62, 0), seg=10)
    mb.cyl(P["chrome"], (0.09, 0, 0.095), 0.003, 0.05, rot=(0, 62, 0), seg=8)
    mb.finish("dressing_iron", D, NP)
    # helping hands
    mb = MB((0.11, 1.98, 0.75))
    mb.cyl(P["steel"], (0, 0, 0.01), 0.045, 0.02, seg=24)
    mb.cyl(P["chrome"], (0, 0, 0.09), 0.004, 0.16, seg=8)
    for sx in (-1, 1):
        mb.tube(P["chrome"], [(0, 0, 0.15), (sx * 0.05, 0.02, 0.17), (sx * 0.08, 0.06, 0.13)], 0.003, seg=6)
        mb.box(P["chrome"], (sx * 0.085, 0.065, 0.125), (0.008, 0.025, 0.006), r=(40, 0, 0))
    mb.lathe(P["black"], [(0.040, -0.004), (0.046, -0.004), (0.046, 0.004), (0.040, 0.004)], seg=28,
             M=TRS((0.02, 0.03, 0.22), (70, 0, 20)), closed=True)
    mb.cyl(P["acrylic"], (0.02, 0.03, 0.22), 0.040, 0.004, rot=(70, 0, 20), seg=28)
    mb.finish("dressing_helping_hands", D, NP)
    # component drawers at the back of the bench
    mb = MB((0.08, 0.93, 0.75), (0, 0, -90))
    mb.box(P["lightgrey"], (0, 0, 0.08), (0.20, 0.12, 0.16))
    for r_ in range(4):
        for c_ in range(4):
            mb.box(P["acrylic"] if (r_ + c_) % 3 else P["cream"], (-0.075 + c_ * 0.05, 0.061, 0.022 + r_ * 0.038), (0.044, 0.003, 0.032))
            mb.box(P["ember"] if (r_ * 4 + c_) % 5 == 0 else P["pcb_b"], (-0.075 + c_ * 0.05, 0.05, 0.018 + r_ * 0.038), (0.03, 0.02, 0.01))
    mb.finish("dressing_component_drawers", D, NP)
    # power strip + cable tangle under the bench
    mb = MB((0.36, 1.30, 0.0), (0, 0, 90))
    mb.box(P["white"], (0, 0, 0.02), (0.30, 0.06, 0.04))
    for i in range(4):
        mb.box(P["black"], (-0.09 + i * 0.05, 0, 0.041), (0.03, 0.03, 0.002))
    mb.box(P["led_ember"], (0.125, 0, 0.043), (0.02, 0.012, 0.006))
    mb.finish("dressing_power_strip", D, NP)
    mb = MB()
    C = [P["black"], P["grey"], P["black"], P["white"], P["black"]]
    paths = [
        [(0.24, 1.36, 0.03), (0.18, 1.25, 0.012), (0.08, 1.10, 0.02), (0.05, 1.00, 0.30), (0.05, 1.10, 0.66), (0.08, 1.25, 0.74)],
        [(0.26, 1.40, 0.03), (0.22, 1.55, 0.012), (0.12, 1.70, 0.015), (0.06, 1.75, 0.40), (0.09, 1.70, 0.74)],
        [(0.47, 1.30, 0.03), (0.55, 1.20, 0.01), (0.52, 1.00, 0.012), (0.30, 0.90, 0.02), (0.10, 0.80, 0.35), (0.05, 0.70, 0.70)],
        [(0.45, 1.27, 0.03), (0.60, 1.40, 0.012), (0.64, 1.60, 0.25), (0.63, 1.62, 0.70)],
        [(0.28, 1.22, 0.03), (0.35, 1.05, 0.012), (0.70, 0.95, 0.01), (0.95, 0.60, 0.012), (1.05, 0.10, 0.2), (1.08, 0.05, 0.70)],
    ]
    for i, pth in enumerate(paths):
        mb.tube(C[i], pth, 0.0035, seg=6)
    for i in range(3):   # loose loops on the floor
        cx, cy = 0.30 + i * 0.12, 1.55 - i * 0.18
        mb.tube(P["black"], [(cx + 0.06 * math.cos(a / 3), cy + 0.05 * math.sin(a / 3), 0.006) for a in range(0, 20)], 0.0035, seg=6, smooth_pts=False)
    mb.finish("dressing_cables", D, NP)
    # small trailing plant on shelf_b
    mb = MB((0.11, 1.72, 1.89))
    mb.lathe(P["cream"], [(0, 0), (0.045, 0), (0.055, 0.09), (0.05, 0.09), (0.05, 0.08), (0, 0.08)], seg=24)
    for (c, rr, rot) in (((0.0, 0.0, 0.11), (0.05, 0.04, 0.04), (0, 0, 0)), ((0.03, 0.02, 0.12), (0.04, 0.03, 0.03), (0, 20, 30)),
                         ((-0.02, -0.03, 0.12), (0.04, 0.03, 0.03), (10, 0, 60))):
        mb.ell(P["leaf"], c, rr, rot=rot, seg=14, rings=8)
    for k in range(3):
        pts = [(0.05 + 0.03 * k, -0.04 + 0.04 * k, 0.09), (0.14, -0.05 + 0.05 * k, 0.02), (0.16, -0.06 + 0.06 * k, -0.15 - 0.06 * k), (0.17, -0.05 + 0.05 * k, -0.28 - 0.08 * k)]
        mb.tube(P["leaf"], pts, 0.003, seg=5)
        for t in range(1, 9):
            pp = catmull(pts, 3)[min(t, len(catmull(pts, 3)) - 1)]
            mb.ell(P["leaf2"] if t % 2 else P["leaf"], tuple(pp), (0.016, 0.01, 0.006), rot=(rnd.uniform(-40, 40), rnd.uniform(-40, 40), rnd.uniform(0, 180)), seg=8, rings=5)
    mb.finish("dressing_plant", D, NP)


# =========================================================================== LIGHTS
def build_lights():
    # lamp: spot inside the shade, aimed down at (0.62, 0.66) on the desk
    ld = bpy.data.lights.new("lamp_light", "SPOT")
    ld.energy = LV["lamp_w"]
    ld.color = lin("#ffb060")[:3]
    ld.spot_size = math.radians(70)     # the shade itself cuts the beam at ~30 deg half-angle
    ld.spot_blend = 0.35
    ld.shadow_soft_size = 0.022
    lo = bpy.data.objects.new("lamp_light", ld)
    coll("lights").objects.link(lo)
    lo.location = LAMP["bulb_pos"]
    lo.rotation_euler = (LAMP["aim"] - LAMP["bulb_pos"]).to_track_quat("-Z", "Y").to_euler()
    lo["prop"] = "lamp"
    lo["state"] = "on"

    # lamp spill: a small warm point light, light-linked to the two corner walls and
    # the shade-blocked surfaces only, standing in for light leaking through the enamel
    if LV["lamp_glow_w"] > 0:
        gd = bpy.data.lights.new("lamp_spill", "POINT")
        gd.energy = LV["lamp_glow_w"]
        gd.color = lin("#ffb060")[:3]
        gd.shadow_soft_size = 0.09
        go = bpy.data.objects.new("lamp_spill", gd)
        coll("lights").objects.link(go)
        go.location = LAMP["bulb_pos"] + Vector((0, 0, 0.04))
        go["prop"] = "lamp"
        go["state"] = "on"
        rc = bpy.data.collections.new("lamp_spill_receivers")
        for n in ("shell_back_wall", "shell_left_wall", "certificate", "wall_screen", "clock", "dressing_notes_wall", "skirting"):
            rc.objects.link(bpy.data.objects[n])
        go.light_linking.receiver_collection = rc
        bc = bpy.data.collections.new("lamp_spill_blockers")
        for ob in bpy.data.objects:
            if ob.type == "MESH" and ob.name not in ("lamp", "lamp_glow_parts", "sky_backdrop"):
                bc.objects.link(ob)
        go.light_linking.blocker_collection = bc

    # window: dusk-blue area light filling the opening, facing into the room
    wd = bpy.data.lights.new("window_light", "AREA")
    wd.shape = "RECTANGLE"
    wd.size = 1.34
    wd.size_y = 1.16
    wd.energy = LV["window_w"]
    wd.color = lin("#3f62a8")[:3]
    wo = bpy.data.objects.new("window_light", wd)
    coll("lights").objects.link(wo)
    wo.location = (1.45, -0.10, 1.60)
    wo.rotation_euler = (math.radians(90), 0, 0)
    wo.visible_camera = False
    wo["prop"] = "window"

    # world: near-black
    w = bpy.data.worlds.get("World") or bpy.data.worlds.new("World")
    SC.world = w
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = lin("#0b1626")
    bg.inputs["Strength"].default_value = LV["world"]


# =========================================================================== CAMERAS
CAMS = {
    "A": dict(name="cam_A_doorway", pos=(2.75, 3.05, 1.52), tgt=(1.02, 0.50, 0.98), lens=32.0),
    "B": dict(name="cam_B_bed", pos=(3.05, 2.75, 1.08), tgt=(1.05, 0.45, 1.00), lens=35.0),
    "C": dict(name="cam_C_bench", pos=(2.20, 2.55, 1.42), tgt=(0.85, 0.45, 0.98), lens=36.0),
}
CAM_NUDGES = {}   # filled when a camera is moved (<= 0.25 m)
# dolly back along the view axis (target unchanged); reasons recorded in run_meta.json
CAM_DOLLY = {
    "A": (0.25, "frame edges cropped the lego (right) and left slivers of helmet/TV; +8% field"),
    "B": (0.25, "laptop and lego fell off the right edge; +8% field"),
    "C": (0.25, "tight crop cut the window head and bench end; +10% field (clock still out of frame)"),
}
EXTRA_CAMS = {
    # not in the brief: a wider view from the far corner that actually holds the whole picture
    "W": dict(name="cam_W_corner_wide", pos=(3.62, 3.42, 1.50), tgt=(1.30, 0.70, 0.95), lens=24.0),
}


def build_cameras(defs):
    out = {}
    for k, c in defs.items():
        cd = bpy.data.cameras.new(c["name"])
        cd.lens = c["lens"]
        cd.sensor_width = 36.0
        cd.sensor_fit = "HORIZONTAL"
        cd.clip_start = 0.05
        cd.clip_end = 40.0
        co = bpy.data.objects.new(c["name"], cd)
        coll("cameras").objects.link(co)
        pos = Vector(c["pos"])
        if k in CAM_DOLLY:
            d, why = CAM_DOLLY[k]
            delta = (pos - Vector(c["tgt"])).normalized() * d
            CAM_NUDGES[k] = {"delta_m": [round(x, 3) for x in delta], "new_pos": [round(x, 3) for x in pos + delta], "why": why}
            pos = pos + delta
        co.location = pos
        co.rotation_euler = (Vector(c["tgt"]) - pos).to_track_quat("-Z", "Y").to_euler()
        co["cam_id"] = k
        out[k] = co
    return out


# =========================================================================== RENDER SETUP
def setup_render():
    SC.render.engine = "CYCLES"
    dev = "CPU"
    if not args.cpu:
        prefs = bpy.context.preferences
        cp = prefs.addons["cycles"].preferences
        for t in ("OPTIX", "CUDA"):
            try:
                cp.compute_device_type = t
            except TypeError:
                continue
            try:
                cp.refresh_devices()
            except Exception:
                cp.get_devices()
            gpus = [d for d in cp.devices if d.type == t]
            if gpus:
                for d in cp.devices:
                    d.use = (d.type == t)
                dev = t
                break
    SC.cycles.device = "GPU" if dev != "CPU" else "CPU"
    r = SC.render
    r.resolution_x, r.resolution_y = 2000, 1125
    r.resolution_percentage = args.pct
    r.film_transparent = False
    cy = SC.cycles
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.012
    cy.use_denoising = True
    try:
        cy.denoiser = "OPTIX" if dev == "OPTIX" else "OPENIMAGEDENOISE"
    except TypeError:
        cy.denoiser = "OPENIMAGEDENOISE"
    try:
        cy.denoising_use_gpu = True
    except Exception:
        pass
    cy.max_bounces = 8
    cy.diffuse_bounces = 4
    cy.glossy_bounces = 3
    cy.transmission_bounces = 6
    cy.transparent_max_bounces = 8
    cy.sample_clamp_direct = 0.0
    cy.sample_clamp_indirect = 6.0
    cy.caustics_reflective = False
    cy.caustics_refractive = False
    vs = SC.view_settings
    vs.view_transform = "AgX"
    vs.look = "None"
    vs.exposure = 0.0
    vs.gamma = 1.0
    SC.display_settings.display_device = "sRGB"
    im = r.image_settings
    im.media_type = "IMAGE"
    im.file_format = "JPEG"
    im.color_mode = "RGB"
    im.quality = 92
    return dev


def render_still(cam, path, samples):
    SC.camera = cam
    SC.cycles.samples = samples
    SC.render.filepath = path
    t0 = time.time()
    bpy.ops.render.render(write_still=True)
    dt = time.time() - t0
    print("GREYBOX: wrote %s in %.1fs" % (path, dt), flush=True)
    return dt


CLAY_HIDE = ("shell_ceiling", "shell_right_wall", "shell_front_wall", "sky_backdrop")


def set_clay(on):
    vl = bpy.context.view_layer
    if on:
        cm = bpy.data.materials.get("clay") or bpy.data.materials.new("clay")
        nt = cm.node_tree
        nt.nodes.clear()
        o = nt.nodes.new("ShaderNodeOutputMaterial")
        d = nt.nodes.new("ShaderNodeBsdfDiffuse")
        d.inputs["Color"].default_value = (0.21, 0.21, 0.21, 1.0)
        nt.links.new(d.outputs["BSDF"], o.inputs["Surface"])
        vl.material_override = cm
    else:
        vl.material_override = None
    for ob in bpy.data.objects:
        if ob.type == "LIGHT":
            ob.hide_render = on
        if ob.name in CLAY_HIDE:
            ob.hide_render = on
    bg = next(n for n in SC.world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (1, 1, 1, 1) if on else lin("#0b1626")
    bg.inputs["Strength"].default_value = 1.6 if on else LV["world"]


# =========================================================================== FRAMING REPORT
def framing_report(cams):
    from bpy_extras.object_utils import world_to_camera_view
    dg = bpy.context.evaluated_depsgraph_get()
    rep = {}
    props = {}
    for ob in bpy.data.objects:
        if ob.type == "MESH" and "prop" in ob.keys():
            props.setdefault(ob["prop"], []).append(ob)
    for k, cam in cams.items():
        SC.camera = cam
        rep[k] = {}
        cpos = cam.matrix_world.translation
        for pid, obs in sorted(props.items()):
            pts = []
            for ob in obs:
                mw = ob.matrix_world
                bb = [mw @ Vector(c) for c in ob.bound_box]
                ctr = sum(bb, Vector()) / 8
                pts.append((ob, ctr))
                for c in bb:
                    pts.append((ob, ctr.lerp(c, 0.6)))
            inframe = vis = 0
            for ob, p in pts:
                v = world_to_camera_view(SC, cam, p)
                if 0 <= v.x <= 1 and 0 <= v.y <= 1 and v.z > 0:
                    inframe += 1
                    d = (p - cpos)
                    hit, loc, nrm, idx, hob, mtx = SC.ray_cast(dg, cpos, d.normalized(), distance=d.length + 0.02)
                    if hit and (hob.original.get("prop") == pid or (loc - p).length < 0.03):
                        vis += 1
            ctr = sum((p for _, p in pts), Vector()) / len(pts)
            v = world_to_camera_view(SC, cam, ctr)
            rep[k][pid] = dict(in_frame=round(inframe / len(pts), 2), visible=round(vis / len(pts), 2),
                               screen_xy=[round(v.x, 3), round(1 - v.y, 3)])
    return rep


# =========================================================================== MAIN
def main():
    palette()
    build_shell()
    build_furniture()
    build_props()
    build_dressing()
    build_lights()
    cams = build_cameras(CAMS)
    extra = build_cameras(EXTRA_CAMS) if args.extra else {}
    dev = setup_render()
    print("GREYBOX: device", dev, "build %.1fs" % (time.time() - T_START), flush=True)

    if args.solo:
        keep = set(args.solo.split(","))
        for ob in bpy.data.objects:
            if ob.type == "LIGHT" and ob.name not in keep:
                ob.hide_render = True
    rep = framing_report({**cams, **extra})
    with open(os.path.join(OUT, "framing.json"), "w") as f:
        json.dump(rep, f, indent=1)

    want = [c.strip() for c in args.cams.split(",") if c.strip()]
    passes = [p.strip() for p in args.passes.split(",")]
    timings = {"device": dev, "samples": args.samples, "clay_samples": args.clay_samples, "pct": args.pct, "stills": {}}
    if "color" in passes:
        for k in want:
            pth = os.path.join(OUT, "%s_color.jpg" % k)
            timings["stills"][os.path.basename(pth)] = round(render_still(cams[k], pth, args.samples), 1)
            vpth = os.path.join(OUT, "%s_value.jpg" % k)
            t0 = time.time()
            subprocess.check_call(["magick", pth, "-colorspace", "Gray", "-blur", "0x24", "-quality", "92", vpth])
            timings["stills"][os.path.basename(vpth)] = round(time.time() - t0, 1)
            # mirrored copy: the spec's prose describes the picture left-right flipped (see report)
            os.makedirs(os.path.join(OUT, "extra"), exist_ok=True)
            subprocess.check_call(["magick", pth, "-flop", "-quality", "92", os.path.join(OUT, "extra", "%s_color_mirrored.jpg" % k)])
        for k in extra:
            pth = os.path.join(OUT, "extra", "%s_color.jpg" % k)
            os.makedirs(os.path.dirname(pth), exist_ok=True)
            timings["stills"]["extra/" + os.path.basename(pth)] = round(render_still(extra[k], pth, args.samples), 1)
    if "clay" in passes:
        set_clay(True)
        for k in want:
            pth = os.path.join(OUT, "%s_clay.jpg" % k)
            timings["stills"][os.path.basename(pth)] = round(render_still(cams[k], pth, args.clay_samples), 1)
        set_clay(False)
    SC.camera = cams["A"]
    if not args.no_blend:
        bpy.ops.file.pack_all()
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "greybox.blend"), compress=True)
    timings["total_s"] = round(time.time() - T_START, 1)
    meta = {"nudges": NUDGES, "camera_nudges": CAM_NUDGES, "lights": LV, "timings": timings}
    tp = os.path.join(OUT, "run_meta.json" if args.pct == 100 else "run_meta_preview.json")
    with open(tp, "w") as f:
        json.dump(meta, f, indent=1)
    print("GREYBOX: done in %.1fs" % (time.time() - T_START), flush=True)


try:
    main()
except Exception:
    import traceback
    traceback.print_exc()
    sys.stdout.flush()
    sys.exit(1)
sys.exit(0)
