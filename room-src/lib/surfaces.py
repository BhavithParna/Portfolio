"""Surface detail for the large surfaces (floor planks, walnut desk top, cabinet, shelves, rug
weave, blind linen). glTF cannot carry Blender's procedural shaders, so each of these gets a
base-colour texture on UV0 (TEXCOORD_0), exported inside the glb as a JPEG:

  * floor / walnut surfaces: a procedural Cycles material (object coordinates) is baked
    (DIFFUSE, colour only) into the object's UV0 layout by bake_albedo(), then the object's
    material is swapped for an image-textured one (Cycles renders and bakes light with the same
    texture the browser shows);
  * rug / blind: the pattern is generated in numpy straight into an image (rug space).

Objects that need a texture carry the custom property `albedo` = texture size; build.py calls
bake_all_albedo() before light-map unwrapping.

Public API
  floor_material(), walnut_material(name, tone), rug_material(), blind_material()
  planar_uv0(obj, axis, rect)          UV0 = planar projection normalised to rect
  unwrap_uv0(obj, size)                UV0 = smart projection packed into 0..1
  bake_albedo(obj, size, quality)      procedural -> JPEG -> image material
  bake_all_albedo(objs)
"""
from __future__ import annotations

import json
import math
import subprocess
from pathlib import Path

import bmesh
import bpy
import numpy as np

from . import common as C
from . import materials as M

TEX_DIR = C.WORK / "build" / "tex"
FLOOR = dict(size=2048, quality=84)
WALNUT = dict(size=1024, quality=86)
RUG = dict(size=1024, quality=86)
BLIND = dict(size=1024, quality=95)


def _system_python():
    return C.helper_python()


def save_jpeg(arr8, path, quality=86):
    """HxWx3 uint8 (row 0 = top) -> JPEG via the system Pillow (Blender's Python may lack it)."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".npy")
    np.save(tmp, np.ascontiguousarray(arr8))
    code = ("import numpy as np,sys;from PIL import Image;a=np.load(sys.argv[1]);"
            "Image.fromarray(a).save(sys.argv[2],'JPEG',quality=int(sys.argv[3]),optimize=True,progressive=True,subsampling=0)")
    p = subprocess.run([_system_python(), "-P", "-c", code, str(tmp), str(path), str(quality)], capture_output=True, text=True)
    tmp.unlink(missing_ok=True)
    if p.returncode != 0:
        raise RuntimeError(f"jpeg save failed: {p.stderr[-800:]}")
    return path


def _lin_to_srgb8(x):
    x = np.clip(x, 0.0, 1.0)
    y = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)
    return np.clip(np.rint(y * 255.0), 0, 255).astype(np.uint8)


def linear_twin(img):
    """A float, linear copy of an 8-bit sRGB image for Cycles. This Blender's OCIO config does not
    load, and its fallback reads 8-bit textures as linear whatever their colour space says (an
    sRGB navy rendered 6x too bright), so materials sample this copy; build.export_prep swaps
    the original JPEG back in for the glTF. The original stays in material['export_image']."""
    name = img.name + "__lin"
    tw = bpy.data.images.get(name)
    if tw is not None:
        return tw
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(-1, 4)
    c = px[:, :3]
    px[:, :3] = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    tw = bpy.data.images.new(name, w, h, alpha=True, float_buffer=True)
    try:
        tw.colorspace_settings.name = "Linear"
    except TypeError:
        pass
    tw.pixels.foreach_set(px.ravel())
    tw.pack()
    return tw


def image_material(name, jpg, roughness=0.6, metallic=0.0):
    """Principled material with a base-colour image on UV0 (what the glTF exporter writes)."""
    mat = bpy.data.materials.get(name)
    if mat is not None:
        bpy.data.materials.remove(mat)
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    p = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    img = bpy.data.images.load(str(jpg), check_existing=False)
    img.name = Path(jpg).stem
    try:
        img.colorspace_settings.name = "sRGB"
    except TypeError:
        pass
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = linear_twin(img)
    tex.interpolation = "Linear"
    mat["export_image"] = img.name
    # look pass 8: the original is referenced only by name (above), so it has no users and a saved
    # .blend (the build cache's scene) would drop it; the glb then shipped the float twins
    img.use_fake_user = True
    uvn = nt.nodes.new("ShaderNodeUVMap")
    uvn.uv_map = C.UV0
    nt.links.new(uvn.outputs["UV"], tex.inputs["Vector"])
    nt.links.new(tex.outputs["Color"], p.inputs["Base Color"])
    p.inputs["Roughness"].default_value = roughness
    p.inputs["Metallic"].default_value = metallic
    mat.use_backface_culling = True
    mat["albedo_tex"] = str(jpg)
    return mat


# ----------------------------------------------------------------------------- procedural (Cycles)

def _new_proc(name, roughness):
    mat = bpy.data.materials.get(name)
    if mat is not None:
        return mat, None
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    p = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Roughness"].default_value = roughness
    mat.use_backface_culling = True
    mat["albedo_src"] = 1
    return mat, nt


def _rgba(hexs):
    return (*M.srgb(hexs), 1.0)


def _mix_multiply(nt, a_out, b_out):
    """Colour multiply node; sockets found by name and type (indices differ between versions)."""
    mx = nt.nodes.new("ShaderNodeMix")
    mx.data_type = "RGBA"
    mx.blend_type = "MULTIPLY"
    fac = next(s for s in mx.inputs if s.name == "Factor" and s.type == "VALUE")
    fac.default_value = 1.0
    a = next(s for s in mx.inputs if s.name == "A" and s.type == "RGBA")
    b = next(s for s in mx.inputs if s.name == "B" and s.type == "RGBA")
    nt.links.new(a_out, a)
    nt.links.new(b_out, b)
    return next(s for s in mx.outputs if s.type == "RGBA")


def floor_material():
    """Dark oak planks along X, 0.12 m wide, staggered joints, per-plank tone, grain."""
    mat, nt = _new_proc("floor_oak_proc", 0.5)
    if nt is None:
        return mat
    p = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    br = nt.nodes.new("ShaderNodeTexBrick")
    br.offset = 0.37
    br.offset_frequency = 2
    br.squash = 1.0
    br.squash_frequency = 1
    br.inputs["Color1"].default_value = _rgba("#4c3524")
    br.inputs["Color2"].default_value = _rgba("#5d4029")
    br.inputs["Mortar"].default_value = _rgba("#1a110a")
    br.inputs["Scale"].default_value = 1.0
    br.inputs["Mortar Size"].default_value = 0.0016
    br.inputs["Mortar Smooth"].default_value = 0.3
    br.inputs["Bias"].default_value = 0.0
    br.inputs["Brick Width"].default_value = 1.31
    br.inputs["Row Height"].default_value = 0.12
    nt.links.new(tc.outputs["Object"], br.inputs["Vector"])
    # grain: stretched noise + wave bands along X
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1.2, 26.0, 26.0)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    wv = nt.nodes.new("ShaderNodeTexWave")
    wv.wave_type = "BANDS"
    wv.bands_direction = "Y"
    wv.inputs["Scale"].default_value = 2.2
    wv.inputs["Distortion"].default_value = 5.0
    wv.inputs["Detail"].default_value = 3.0
    wv.inputs["Detail Scale"].default_value = 1.2
    nt.links.new(mp.outputs["Vector"], wv.inputs["Vector"])
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 1.4
    nz.inputs["Detail"].default_value = 4.0
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.15
    ramp.color_ramp.elements[0].color = (0.70, 0.66, 0.62, 1)
    ramp.color_ramp.elements[1].position = 0.9
    ramp.color_ramp.elements[1].color = (1.12, 1.10, 1.06, 1)
    nt.links.new(wv.outputs["Fac"], ramp.inputs["Fac"])
    mul_out = _mix_multiply(nt, br.outputs["Color"], ramp.outputs["Color"])
    ramp2 = nt.nodes.new("ShaderNodeValToRGB")
    ramp2.color_ramp.elements[0].color = (0.82, 0.82, 0.82, 1)
    ramp2.color_ramp.elements[1].color = (1.12, 1.1, 1.08, 1)
    nt.links.new(nz.outputs["Fac"], ramp2.inputs["Fac"])
    out2 = _mix_multiply(nt, mul_out, ramp2.outputs["Color"])
    nt.links.new(out2, p.inputs["Base Color"])
    return mat


def walnut_material(name="walnut_proc", tone=1.0, roughness=0.42, axis="X"):
    """Walnut: distorted bands along `axis`, darker streaks, slow tone drift."""
    mat, nt = _new_proc(name, roughness)
    if nt is None:
        return mat
    p = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1.0, 14.0, 14.0) if axis == "X" else (14.0, 1.0, 14.0)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    wv = nt.nodes.new("ShaderNodeTexWave")
    wv.wave_type = "BANDS"
    wv.bands_direction = "Y" if axis == "X" else "X"
    wv.inputs["Scale"].default_value = 1.6
    wv.inputs["Distortion"].default_value = 7.0
    wv.inputs["Detail"].default_value = 4.0
    wv.inputs["Detail Scale"].default_value = 1.5
    nt.links.new(mp.outputs["Vector"], wv.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    els = ramp.color_ramp.elements
    els[0].position = 0.1
    els[0].color = tuple(c * tone for c in _rgba("#3f2616")[:3]) + (1,)
    els[1].position = 0.85
    els[1].color = tuple(c * tone for c in _rgba("#7a4b2c")[:3]) + (1,)
    mid = els.new(0.5)
    mid.color = tuple(c * tone for c in _rgba("#5d3a22")[:3]) + (1,)
    nt.links.new(wv.outputs["Fac"], ramp.inputs["Fac"])
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 2.0
    nz.inputs["Detail"].default_value = 3.0
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    r2 = nt.nodes.new("ShaderNodeValToRGB")
    r2.color_ramp.elements[0].color = (0.85, 0.85, 0.85, 1)
    r2.color_ramp.elements[1].color = (1.1, 1.08, 1.05, 1)
    nt.links.new(nz.outputs["Fac"], r2.inputs["Fac"])
    out = _mix_multiply(nt, ramp.outputs["Color"], r2.outputs["Color"])
    nt.links.new(out, p.inputs["Base Color"])
    return mat


# ----------------------------------------------------------------------------- generated images

def _fbm(h, w, seed, octaves=5, base=4):
    """Smooth value-noise fractal in [0, 1], shape (h, w)."""
    rng = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float64)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        gh, gw = base * 2 ** o + 1, int(base * 2 ** o * w / h) + 2
        g = rng.random((gh, gw))
        ys = np.linspace(0, gh - 1.001, h)
        xs = np.linspace(0, gw - 1.001, w)
        y0 = ys.astype(int); x0 = xs.astype(int)
        fy = ys - y0; fx = xs - x0
        fy = fy * fy * (3 - 2 * fy); fx = fx * fx * (3 - 2 * fx)
        a = g[y0][:, x0] * (1 - fx) + g[y0][:, x0 + 1] * fx
        b = g[y0 + 1][:, x0] * (1 - fx) + g[y0 + 1][:, x0 + 1] * fx
        out += amp * (a * (1 - fy[:, None]) + b * fy[:, None])
        tot += amp
        amp *= 0.5
    return out / tot


def _lin(hexs):
    return np.array(M.srgb(hexs), np.float64)


def make_rug_texture(path):
    """A worn flat-weave (kilim) in faded rust, madder and cream with a little indigo, in rug
    space: u along the 2.0 m length, v along the 1.4 m width. Look pass 2: stepped (woven) motifs
    instead of v1's plain stripes: a dark outer border, a band of small hooked diamonds, and a
    field with three nested stepped lozenges down the middle and half-lozenges at the ends;
    abrash (colour drift between dye lots), weave, wear in the middle."""
    W_, H_ = RUG["size"], int(RUG["size"] * 0.7)
    Lx, Ly = 2.0, 1.4
    y, x = np.mgrid[0:H_, 0:W_]
    X = (x + 0.5) / W_ * Lx - Lx / 2
    Y = (0.5 - (y + 0.5) / H_) * Ly      # row 0 = top = +Y
    ax, ay = np.abs(X), np.abs(Y)
    C_ = {k: _lin(v) for k, v in dict(rust="#8a4430", madder="#6e2a22", cream="#bfae8e", ochre="#9c7038",
                                      brown="#3b2119", indigo="#2e3a54", pink="#9b6252").items()}
    img = np.empty((H_, W_, 3))
    img[:] = C_["rust"]

    def frame(ox, oy):                       # inside the rectangle inset (ox, oy) from the edges
        return (ax <= Lx / 2 - ox) & (ay <= Ly / 2 - oy)

    img[~frame(0.045, 0.045)] = C_["brown"]
    img[frame(0.045, 0.045) & ~frame(0.058, 0.058)] = C_["cream"]
    band = frame(0.058, 0.058) & ~frame(0.14, 0.14)
    img[band] = C_["ochre"]
    img[frame(0.14, 0.14) & ~frame(0.152, 0.152)] = C_["cream"]
    img[frame(0.152, 0.152) & ~frame(0.165, 0.165)] = C_["brown"]
    # hooked diamonds along the band, stepped on a 1.2 cm weave grid
    q = 0.012
    Xq, Yq = (np.floor(X / q) + 0.5) * q, (np.floor(Y / q) + 0.5) * q
    pitch = 0.11
    on_long = band & (np.abs(Yq) > Ly / 2 - 0.14)
    on_short = band & ~on_long
    for m_, along, across, c0 in ((on_long, Xq, np.abs(Yq) - (Ly / 2 - 0.099), 0), (on_short, Yq, np.abs(Xq) - (Lx / 2 - 0.099), 1)):
        k = np.round(along / pitch)
        d = np.abs(along - k * pitch) / 0.034 + np.abs(across) / 0.030
        col = np.where((k.astype(int) + c0) % 2 == 0, 0, 1)
        img[m_ & (d <= 1.0) & (col == 0)] = C_["madder"]
        img[m_ & (d <= 1.0) & (col == 1)] = C_["indigo"]
        img[m_ & (d <= 0.45)] = C_["cream"]
    # field: three nested stepped lozenges down the long axis, half ones at the ends
    field = frame(0.165, 0.165)
    for cx_, sc in ((-0.52, 0.8), (0.0, 1.0), (0.52, 0.8)):
        d = np.abs(Xq - cx_) / (0.24 * sc) + np.abs(Yq) / (0.36 * sc)
        img[field & (d <= 1.0)] = C_["madder"]
        img[field & (d <= 0.82)] = C_["cream"]
        img[field & (d <= 0.70)] = C_["rust"]
        img[field & (d <= 0.46)] = C_["indigo"]
        img[field & (d <= 0.30)] = C_["ochre"]
        img[field & (d <= 0.13)] = C_["cream"]
    for sx in (-1, 1):
        d = np.abs(Xq - sx * (Lx / 2 - 0.165)) / 0.12 + np.abs(Yq) / 0.26
        img[field & (d <= 1.0)] = C_["madder"]
        img[field & (d <= 0.7)] = C_["pink"]
    # small stepped crosses scattered in the field corners
    for (cx_, cy_) in ((-0.26, 0.40), (0.26, 0.40), (-0.26, -0.40), (0.26, -0.40), (-0.78, 0.38), (0.78, -0.38),
                       (-0.78, -0.38), (0.78, 0.38)):
        cr = ((np.abs(Xq - cx_) <= 0.012) & (np.abs(Yq - cy_) <= 0.042)) | ((np.abs(Xq - cx_) <= 0.042) & (np.abs(Yq - cy_) <= 0.012))
        img[field & cr] = C_["cream"]
    # abrash: horizontal drift between dye lots, across the weft
    rng = np.random.default_rng(3)
    lots = _fbm(H_, W_, 31, octaves=2, base=2)
    abr = 1.0 + 0.06 * (np.sin(Y * 9.0 + 1.0) * 0.5 + (lots - 0.5))
    # weave: warp/weft threads and grain
    wx = 0.5 + 0.5 * np.sin(x * 2 * np.pi / 2.6)
    wy = 0.5 + 0.5 * np.sin(y * 2 * np.pi / 3.4)
    weave = 0.92 + 0.10 * (0.6 * wx + 0.4 * wy)
    grain = 1.0 + 0.07 * (rng.random((H_, W_)) - 0.5)
    fade = _fbm(H_, W_, 11, octaves=4, base=3)
    wear = 1.0 + 0.10 * np.exp(-(X / 0.7) ** 2 - (Y / 0.45) ** 2)        # walked on, sun-faded in the middle
    img = img * (abr * weave * grain)[..., None]
    img = img * (0.84 + 0.22 * fade[..., None])
    img = img * wear[..., None]
    lum = (img * np.array([0.2126, 0.7152, 0.0722])).sum(-1, keepdims=True)
    img = img * 0.86 + lum * 0.14                                         # faded dyes
    # soften the woven edges a touch (a 3-tap blur along both axes)
    img = (img + np.roll(img, 1, 1) + np.roll(img, -1, 1)) / 3.0
    img = (img + np.roll(img, 1, 0) + np.roll(img, -1, 0)) / 3.0
    return save_jpeg(_lin_to_srgb8(img), path, RUG["quality"])


def make_blind_texture(path):
    """Linen roller blind. Look pass 3: v2's 3-px thread pattern at JPEG q86 broke into green and
    purple 8x8 chroma blocks that read as ghost letters across the blind. Now a coarser weave at
    low contrast, the variation in luminance only, saved at q95 without chroma subsampling; and
    the linen is darker (#8e8470, ~0.22 albedo: it is backlit by the sky; from the room only the lamp's
    ceiling bounce reaches its front, and it sits right under the ceiling that bounce comes from)."""
    W_, H_ = BLIND["size"], BLIND["size"] // 4
    y, x = np.mgrid[0:H_, 0:W_]
    base = _lin("#8e8470")
    rng = np.random.default_rng(5)
    rows = 1.0 + 0.03 * (rng.random(H_) - 0.5)
    slub = _fbm(H_, W_, 21, octaves=3, base=2)
    thread = 0.97 + 0.04 * (0.5 + 0.5 * np.sin(x * np.pi / 3.0)) * (0.5 + 0.5 * np.sin(y * np.pi / 3.0))
    k = rows[:, None] * thread * (0.96 + 0.06 * slub)
    img = base[None, None, :] * k[..., None]
    return save_jpeg(_lin_to_srgb8(img), path, 95)


RUG_VERSION = 2            # bump to regenerate the cached rug.jpg


def rug_material():
    jpg = TEX_DIR / "rug.jpg"
    stamp = TEX_DIR / "rug.version"
    if not jpg.exists() or not stamp.exists() or stamp.read_text().strip() != str(RUG_VERSION):
        make_rug_texture(jpg)
        stamp.write_text(str(RUG_VERSION))
    return bpy.data.materials.get("rug_tex") or image_material("rug_tex", jpg, roughness=0.95)


BLIND_VERSION = 5          # bump to regenerate the cached blind.jpg


def blind_material():
    jpg = TEX_DIR / "blind.jpg"
    stamp = TEX_DIR / "blind.version"
    if not jpg.exists() or not stamp.exists() or stamp.read_text().strip() != str(BLIND_VERSION):
        make_blind_texture(jpg)
        stamp.write_text(str(BLIND_VERSION))
    return bpy.data.materials.get("blind_tex") or image_material("blind_tex", jpg, roughness=0.9)


WEAR_VERSION = 2           # bump to regenerate walls.jpg / floor.jpg (lib/weartex.py)


def _wear_texture(kind):
    """Look pass 7: the worn wall / floor base colour, drawn by lib/weartex.py (system python)."""
    jpg = TEX_DIR / f"{kind}.jpg"
    stamp = TEX_DIR / f"{kind}.version"
    src = Path(__file__).resolve().with_name("weartex.py")
    want = f"{WEAR_VERSION}:{src.stat().st_mtime_ns}"
    if not jpg.exists() or not stamp.exists() or stamp.read_text().strip() != want:
        jpg.parent.mkdir(parents=True, exist_ok=True)
        p = subprocess.run([_system_python(), "-P", str(src), kind, str(jpg)], capture_output=True, text=True)
        if p.returncode != 0:
            raise RuntimeError(f"{kind} texture failed: {p.stderr[-1200:]}")
        stamp.write_text(want)
    return jpg


def wall_material():
    return bpy.data.materials.get("walls_tex") or image_material("walls_tex", _wear_texture("walls"), roughness=0.95)


def floor_tex_material():
    return bpy.data.materials.get("floor_tex") or image_material("floor_tex", _wear_texture("floor"), roughness=0.72)


# ----------------------------------------------------------------------------- framed print
# Look pass 3: a print for the empty window wall (props/dressing.framed_print): the 10-20 system
# electrode chart, drawn with the system Pillow (fonts: JetBrains Mono, Noto Serif).
PRINT = dict(w=600, h=840, quality=92, version=2)   # v2: toned paper (~0.55), so it stays quiet

_PRINT_CODE = r"""
import math, sys
from PIL import Image, ImageDraw, ImageFont
W, H = int(sys.argv[2]), int(sys.argv[3])
S = 3                                        # supersample, then downsize
w, h = W * S, H * S
paper = (204, 194, 170); ink = (40, 52, 74); faint = (150, 150, 150); ember = (186, 96, 58)
im = Image.new("RGB", (w, h), paper)
d = ImageDraw.Draw(im)
def font(path, size):
    path, idx = path.rsplit("#", 1)
    return ImageFont.truetype(path, size, index=int(idx))
mono, monob, serif_i = sys.argv[5], sys.argv[6], sys.argv[7]
fT = font(monob, 30 * S); fS = font(serif_i, 24 * S); fL = font(mono, 15 * S); fC = font(mono, 13 * S)
def ctext(y, s, f, fill, track=0):
    if track:
        widths = [d.textlength(c, font=f) for c in s]
        tw = sum(widths) + track * (len(s) - 1)
        x = (w - tw) / 2
        for c, cw in zip(s, widths):
            d.text((x, y), c, font=f, fill=fill)
            x += cw + track
    else:
        tw = d.textlength(s, font=f)
        d.text(((w - tw) / 2, y), s, font=f, fill=fill)
lw = 2 * S
# registration marks and a hairline border
m = 26 * S
d.rectangle([m, m, w - m, h - m], outline=faint, width=S)
for (x, y) in ((m, m), (w - m, m), (m, h - m), (w - m, h - m)):
    d.line([x - 12 * S, y, x + 12 * S, y], fill=ink, width=S)
    d.line([x, y - 12 * S, x, y + 12 * S], fill=ink, width=S)
ctext(70 * S, "THE 10-20 SYSTEM", fT, ink, track=6 * S)
ctext(118 * S, "of electrode placement", fS, ink)
d.line([w / 2 - 60 * S, 166 * S, w / 2 + 60 * S, 166 * S], fill=ember, width=S * 2)
# head
cx, cy, R = w / 2, 470 * S, 205 * S
d.ellipse([cx - R, cy - R, cx + R, cy + R], outline=ink, width=lw)
d.polygon([(cx - 22 * S, cy - R + 4 * S), (cx, cy - R - 30 * S), (cx + 22 * S, cy - R + 4 * S)], outline=ink, width=lw)
for sx in (-1, 1):
    ex = cx + sx * (R + 4 * S)
    d.arc([ex - 18 * S, cy - 42 * S, ex + 18 * S, cy + 42 * S], 270 if sx > 0 else 90, 90 if sx > 0 else 270, fill=ink, width=lw)
# guides: the 80 % ring, midline and coronal line, dashed
def dashed(p0, p1, n=40):
    for k in range(n):
        if k % 2:
            continue
        a, b = k / n, (k + 1) / n
        d.line([p0[0] + (p1[0] - p0[0]) * a, p0[1] + (p1[1] - p0[1]) * a, p0[0] + (p1[0] - p0[0]) * b, p0[1] + (p1[1] - p0[1]) * b], fill=faint, width=S)
r8 = 0.8 * R
for k in range(72):
    if k % 2:
        continue
    a0, a1 = 5 * k, 5 * k + 5
    d.arc([cx - r8, cy - r8, cx + r8, cy + r8], a0, a1, fill=faint, width=S)
dashed((cx, cy - R), (cx, cy + R)); dashed((cx - R, cy), (cx + R, cy))
pts = {}
for name, ang in (("Fp2", 72), ("Fp1", 108), ("F8", 36), ("F7", 144), ("T4", 0), ("T3", 180), ("T6", -36), ("T5", 216), ("O2", -72), ("O1", 252)):
    a = math.radians(ang); pts[name] = (cx + r8 * math.cos(a), cy - r8 * math.sin(a))
for name, (x, y) in (("Fz", (0, 0.4)), ("Cz", (0, 0)), ("Pz", (0, -0.4)), ("C3", (-0.4, 0)), ("C4", (0.4, 0)), ("F3", (-0.33, 0.43)),
                     ("F4", (0.33, 0.43)), ("P3", (-0.33, -0.43)), ("P4", (0.33, -0.43))):
    pts[name] = (cx + x * R, cy - y * R)
er = 17 * S
for name, (x, y) in pts.items():
    d.ellipse([x - er, y - er, x + er, y + er], fill=paper, outline=ink, width=lw)
    tw = d.textlength(name, font=fL)
    d.text((x - tw / 2, y - 10 * S), name, font=fL, fill=(ember if name == "Cz" else ink))
for sx, name in ((-1, "A1"), (1, "A2")):
    x, y = cx + sx * (R + 40 * S), cy
    d.ellipse([x - er * 0.8, y - er * 0.8, x + er * 0.8, y + er * 0.8], outline=ink, width=S)
    tw = d.textlength(name, font=fC)
    d.text((x - tw / 2, y + er + 2 * S), name, font=fC, fill=ink)
ctext(cy - R - 62 * S, "NASION", fC, ink, track=3 * S)
ctext(cy + R + 18 * S, "INION", fC, ink, track=3 * S)
ctext(h - 92 * S, "PLATE IV  .  JASPER, 1958", fC, ink, track=3 * S)
im = im.resize((W, H), Image.LANCZOS)
im.save(sys.argv[1], "JPEG", quality=int(sys.argv[4]), subsampling=0, optimize=True)
"""


def make_print_texture(path):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    from . import prints as PRN
    faces = ["%s#%d" % PRN.font_file(k) for k in ("mono", "mono_m", "serif_i")]
    p = subprocess.run([_system_python(), "-P", "-c", _PRINT_CODE, str(path), str(PRINT["w"]), str(PRINT["h"]),
                        str(PRINT["quality"]), *faces], capture_output=True, text=True)
    if p.returncode != 0:
        raise RuntimeError(f"print texture failed: {p.stderr[-800:]}")
    return path


def print_material():
    jpg = TEX_DIR / "print_1020.jpg"
    stamp = TEX_DIR / "print_1020.version"
    if not jpg.exists() or not stamp.exists() or stamp.read_text().strip() != str(PRINT["version"]):
        make_print_texture(jpg)
        stamp.write_text(str(PRINT["version"]))
    return bpy.data.materials.get("print_tex") or image_material("print_tex", jpg, roughness=0.85)


# ----------------------------------------------------------------------------- UV0 helpers

def planar_uv0(obj, axis, rect):
    """UV0 = planar projection along `axis` ('x'|'y'|'z'), normalised so rect (a0, b0, a1, b1)
    maps to 0..1 (local coordinates of the mesh)."""
    me = obj.data
    if C.UV0 not in me.uv_layers:
        me.uv_layers.new(name=C.UV0)
    uv = me.uv_layers[C.UV0].data
    a, b = {"x": (1, 2), "y": (0, 2), "z": (0, 1)}[axis]
    a0, b0, a1, b1 = rect
    for li, lp in enumerate(me.loops):
        v = me.vertices[lp.vertex_index].co
        uv[li].uv = ((v[a] - a0) / (a1 - a0), (v[b] - b0) / (b1 - b0))
    return obj


def unwrap_uv0(obj, margin=0.004, angle_deg=66.0):
    """Smart-project UV0 into 0..1 (texture layout for an albedo bake)."""
    C.sync()
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    for o in bpy.context.scene.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    obj.data.uv_layers.active = obj.data.uv_layers[C.UV0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.reveal()
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle_deg), island_margin=margin, area_weight=0.0,
                             correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(udim_source="CLOSEST_UDIM", rotate=True, rotate_method="CARDINAL", scale=True,
                            merge_overlap=False, margin_method="FRACTION", margin=margin, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")
    obj.select_set(False)
    return obj


def _principled(m):
    return next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None) if m and m.node_tree else None


# ----------------------------------------------------------------------------- numpy wood
# Look pass 2. The walnut surfaces (desk, cabinet, shelves) get their base colour from a solid
# wood function evaluated in numpy at every texel's object-space position, instead of a Cycles
# DIFFUSE bake. Two reasons:
#   * the bake only fills texels covered by faces; prop footprints (faces removed by
#     prop.remove_buried_faces) and island margins were filled by EXTEND margins, which drew
#     dark X streaks out of every hole corner. Here every texel takes the affine UV -> 3D map
#     of its nearest triangle, so the grain runs on unbroken through holes and margins;
#   * the old wave-band shader read as a harsh, high-contrast stripe (corduroy). This is fine,
#     low-contrast grain: growth rings with cathedral arches, pores, slow figure, glued boards.

def _hash01(ix, iy, iz, seed):
    h = (ix * np.int64(73856093)) ^ (iy * np.int64(19349663)) ^ (iz * np.int64(83492791)) ^ np.int64(seed * 2654435761 % 2 ** 31)
    h = (h ^ (h >> 13)) * np.int64(1274126177)
    h = h ^ (h >> 16)
    return (h & 0xFFFFFF).astype(np.float64) / 16777216.0


def _vnoise3(p, seed):
    """Smooth 3D value noise in [0, 1]; p (n, 3)."""
    f = np.floor(p)
    t = p - f
    i = f.astype(np.int64)
    s = t * t * (3.0 - 2.0 * t)
    out = np.zeros(len(p))
    for dx in (0, 1):
        wx = s[:, 0] if dx else 1.0 - s[:, 0]
        for dy in (0, 1):
            wy = s[:, 1] if dy else 1.0 - s[:, 1]
            for dz in (0, 1):
                wz = s[:, 2] if dz else 1.0 - s[:, 2]
                out += wx * wy * wz * _hash01(i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz, seed)
    return out


def _fbm3(p, seed, octaves=4):
    tot, amp, norm = 0.0, 1.0, 0.0
    for o in range(octaves):
        tot = tot + amp * _vnoise3(p * (2.0 ** o), seed + 101 * o)
        norm += amp
        amp *= 0.5
    return tot / norm


def _smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


WOOD = {
    # base walnut (sRGB hex), latewood darkening per channel, ring spacing (m), board widths (m)
    "desk": dict(base="#5c3a23", tone=1.0, boards=(0.155, 0.13, 0.175, 0.145, 0.16, 0.135), seed=11),
    "cabinet": dict(base="#553621", tone=1.0, boards=None, seed=23),
    "shelf": dict(base="#5a3923", tone=1.0, boards=None, seed=37),
}
# faint cup rings on the desk top (x, y, radius): partial, low contrast (look pass 2)
DESK_STAINS = [(0.905, 0.585, 0.039, 0.0), (0.70, 0.62, 0.0385, 2.1), (0.93, 0.43, 0.040, 4.0),
               (1.52, 0.30, 0.041, 1.0), (1.86, 0.40, 0.037, 3.3), (0.44, 1.06, 0.039, 5.0), (0.30, 1.78, 0.042, 0.6),
               (1.24, 0.60, 0.036, 2.8), (0.52, 0.93, 0.040, 4.4)]
RAW_WOOD = "#9c7b54"       # look pass 7: the pale wood under the varnish, where it is worn through


def _wood_wear(key, P, N, out, seed):
    """Look pass 7 (owner: 'very polished smooth no textures'): the varnish is old. Blotchy
    fading, fine scratches across the grain, dull dusty tops, and the edges and corners rubbed
    through to pale wood in ragged chips."""
    n = len(P)
    raw = np.array(M.srgb(RAW_WOOD))
    CH = 400000
    for a in range(0, n, CH):
        s = slice(a, a + CH)
        q, nz = P[s], N[s]
        blot = _fbm3(q * 5.0, seed + 11, 3) - 0.5
        out[s] *= (1.0 + 0.34 * blot)[:, None]
        dark = _smooth(0.60, 0.74, _fbm3(q * 3.1 + 7.0, seed + 12, 3))
        out[s] *= (1.0 - 0.30 * dark)[:, None]
        # scratches: level lines of two stretched noises (long hairlines at two angles)
        for j, sc in enumerate(((7.0, 55.0, 30.0), (48.0, 9.0, 30.0))):
            v = _fbm3(q * np.array(sc), seed + 13 + j, 2)
            line = np.exp(-(((v * 5.0) % 1.0 - 0.5) / 0.03) ** 2) * _smooth(0.45, 0.62, _fbm3(q * 4.0 + 3.0 * j, seed + 15 + j, 2))
            out[s] = out[s] * (1.0 - 0.36 * line[:, None]) + raw[None, :] * 0.7 * (0.36 * line[:, None])
        top = nz[:, 2] > 0.9
        dust = _fbm3(q * 2.2 + 11.0, seed + 17, 3)
        dk = np.where(top, 0.10 + 0.22 * _smooth(0.45, 0.75, dust), 0.0)[:, None]
        grey = out[s].mean(axis=1, keepdims=True) * np.array([1.25, 1.18, 1.05])[None, :] + 0.012
        out[s] = out[s] * (1.0 - dk) + grey * dk
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    if key == "desk":
        # distance to the L's outer edges (front of both arms, the two ends), top and side faces
        d = np.minimum.reduce([np.where(x > 0.64, np.abs(y - 0.74), 9.0), np.abs(x - 2.20),
                               np.where(y > 0.72, np.abs(x - 0.66), 9.0), np.abs(y - 2.15)])
        d = np.where(N[:, 2] > 0.9, d, np.maximum(0.0, 0.75 - z) * 2.5)
        rag = _fbm3(P * 38.0, seed + 19, 3)
        w = (1.0 - _smooth(0.0, 0.03, d)) * _smooth(0.50, 0.62, rag + 0.10 * (1.0 - _smooth(0.0, 0.008, d)))
        # worn where the forearms rest, in front of the keyboard and at the bench
        for (cx, cy, rx, ry) in ((1.15, 0.64, 0.42, 0.10), (0.56, 1.45, 0.10, 0.40)):
            w = np.maximum(w, 0.45 * np.exp(-((x - cx) / rx) ** 2 - ((y - cy) / ry) ** 2) * _smooth(0.30, 0.75, _fbm3(P * 9.0, seed + 21, 3)) * (N[:, 2] > 0.9))
    else:
        # shelves and cabinet: every exposed edge, found from the object's own bounds
        lo, hi = P.min(axis=0), P.max(axis=0)
        dd = np.sort(np.minimum(P - lo[None, :], hi[None, :] - P), axis=1)
        d = dd[:, 1]                                   # second-nearest bound: small only at edges
        rag = _fbm3(P * 42.0, seed + 19, 3)
        w = (1.0 - _smooth(0.0, 0.022, d)) * _smooth(0.48, 0.60, rag + 0.10 * (1.0 - _smooth(0.0, 0.006, d)))
    w = np.clip(w, 0.0, 1.0)[:, None] * 0.55
    out[:] = out * (1.0 - w) + raw[None, :] * w
    return out


def _wood_frame(key, P, N):
    """Per texel: (U along the grain, V across it in the face, W into the board, group id)."""
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    ax = np.abs(N)
    if key == "desk":
        short = (y > 0.7405) & (x < 0.66)           # short arm, butt-jointed to the long arm at y 0.74
        return np.where(short, y, x), np.where(short, x, y), z, short.astype(np.int64)
    if key == "shelf":                              # placed yaw 90: the board runs along world Y
        return y, x, z, np.zeros(len(P), np.int64)
    if key == "cabinet":                            # top: grain along X; doors and sides: vertical
        top = ax[:, 2] > 0.7
        front = ax[:, 1] >= ax[:, 0]
        U = np.where(top, x, z)
        V = np.where(top, y, np.where(front, x, y))
        W = np.where(top, z, np.where(front, y, x))
        G = np.where(top, 0, np.where(front, 1 + (x > 0), 3))
        return U, V, W, G.astype(np.int64)
    raise ValueError(key)


def wood_rgb(key, P, N):
    """Linear RGB of the wood `key` at object-space points P (n, 3) with face normals N."""
    spec = WOOD[key]
    seed = spec["seed"]
    U, V, Wd, G = _wood_frame(key, P, N)
    n = len(P)
    # boards across the grain: index and per-board parameters
    if spec["boards"]:
        bw = np.array(spec["boards"])
        edges = np.concatenate([[0.0], np.cumsum(np.tile(bw, 8))]) - 0.05
        bi = np.clip(np.searchsorted(edges, V, side="right") - 1, 0, len(edges) - 2)
    else:
        bi = np.zeros(n, np.int64)
    key_b = bi + 37 * G
    rng = np.random.default_rng(seed)
    tab = rng.random((512, 6))
    pb = tab[key_b % 512]
    # ring centre: a log axis along U, off to one side of the board and below it, tilted a few
    # degrees so the rings cut the face in long cathedral arches
    if spec["boards"]:
        b_mid = (edges[bi] + edges[bi + 1]) / 2
    else:
        b_mid = np.zeros(n)
    v_c = b_mid + (pb[:, 0] - 0.5) * 0.35 + U * (pb[:, 1] - 0.5) * 0.06
    w_c = -0.10 - pb[:, 2] * 0.35 + U * (pb[:, 3] - 0.5) * 0.04
    spacing = 0.0034 + pb[:, 4] * 0.0026
    Q = np.stack([U, V, Wd], axis=1)
    out = np.empty((n, 3))
    base = np.array(M.srgb(spec["base"])) * spec["tone"]
    CH = 400000
    for a in range(0, n, CH):
        s = slice(a, a + CH)
        q = Q[s]
        warp = _fbm3(q * np.array([0.8, 9.0, 9.0]), seed + 1, 3) - 0.5
        r = np.hypot(V[s] - v_c[s], Wd[s] - w_c[s]) + 0.0055 * warp
        f = np.mod(r / spacing[s], 1.0)
        late = _smooth(0.58, 0.9, f) * (1.0 - _smooth(0.93, 1.0, f))
        pores = _fbm3(q * np.array([9.0, 420.0, 420.0]), seed + 2, 2) - 0.5
        streak = _fbm3(q * np.array([0.9, 34.0, 34.0]), seed + 3, 3) - 0.5
        figure = _fbm3(q * np.array([0.7, 5.0, 5.0]), seed + 4, 3) - 0.5
        lum = (1.0 - 0.10 * late) * (1.0 + 0.05 * pores) * (1.0 + 0.07 * streak) * (1.0 + 0.10 * figure)
        lum = lum * (0.955 + 0.09 * pb[s, 5])           # board-to-board tone
        warm = 1.0 + 0.03 * (pb[s, 5] - 0.5)              # boards differ a touch in hue too
        c = base[None, :] * lum[:, None]
        c[:, 0] *= warm
        c[:, 2] /= warm
        # latewood is a little redder and deeper than the earlywood
        c *= (1.0 - 0.02 * late)[:, None] * np.array([1.0, 0.985, 0.97])[None, :] ** late[:, None]
        out[s] = c
    if key == "desk":
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        on_top = (N[:, 2] > 0.9) & (z > 0.74)
        # the joint between the two arms: a hairline, slightly darker
        joint = on_top & (np.abs(y - 0.7405) < 0.0011) & (x < 0.66)
        out[joint] *= 0.86
        for k, (cx, cy, rr, ph) in enumerate(DESK_STAINS):
            d = np.hypot(x - cx, y - cy)
            m = on_top & (d < rr + 0.012)
            if not m.any():
                continue
            ang = np.arctan2(y[m] - cy, x[m] - cx)
            # broken ring: strong on part of the circumference, gone on the rest
            part = np.clip(0.55 + 0.6 * np.sin(ang + ph) + 0.3 * np.sin(3 * ang + 2 * ph), 0.0, 1.0)
            ring = np.exp(-((d[m] - rr) / 0.0016) ** 2) * part
            inner = (d[m] < rr) * 0.25
            out[m] *= (1.0 - 0.30 * ring - 0.05 * inner)[:, None]
    return _wood_wear(key, P, N, out, seed)


def _texel_map(obj, size, max_fill=160):
    """Object-space position and face normal for every texel of obj's UV0 (size x size, row 0 =
    v = 0). Covered texels interpolate their triangle; the rest take the affine map of the
    nearest triangle (dilation), so solid textures continue through holes and margins."""
    me = obj.data
    me.calc_loop_triangles()
    nt = len(me.loop_triangles)
    tl = np.empty(nt * 3, np.int64)
    me.loop_triangles.foreach_get("loops", tl)
    tl = tl.reshape(-1, 3)
    tv = np.empty(nt * 3, np.int64)
    me.loop_triangles.foreach_get("vertices", tv)
    tv = tv.reshape(-1, 3)
    tn = np.empty(nt * 3, np.float32)
    me.loop_triangles.foreach_get("normal", tn)
    tn = tn.reshape(-1, 3).astype(np.float64)
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers[C.UV0].data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2).astype(np.float64)
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3).astype(np.float64)
    T = uv[tl] * size                      # (nt, 3, 2) texel units; texel centres at k + 0.5
    TP = co[tv]                            # (nt, 3, 3)
    a, b, c = T[:, 0], T[:, 1], T[:, 2]
    det = (b[:, 1] - c[:, 1]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 1] - c[:, 1])
    ok = np.abs(det) > 1e-9
    # rasterise biggest first, so small triangles (bevels) win on shared texels
    order = np.argsort(-np.abs(det))
    tid = np.full((size, size), -1, np.int64)
    for t in order:
        if not ok[t]:
            continue
        xs = T[t, :, 0]
        ys = T[t, :, 1]
        x0, x1 = max(int(np.floor(xs.min() - 0.5)), 0), min(int(np.ceil(xs.max() - 0.5)), size - 1)
        y0, y1 = max(int(np.floor(ys.min() - 0.5)), 0), min(int(np.ceil(ys.max() - 0.5)), size - 1)
        if x1 < x0 or y1 < y0:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        l1 = ((b[t, 1] - c[t, 1]) * (X - c[t, 0]) + (c[t, 0] - b[t, 0]) * (Y - c[t, 1])) / det[t]
        l2 = ((c[t, 1] - a[t, 1]) * (X - c[t, 0]) + (a[t, 0] - c[t, 0]) * (Y - c[t, 1])) / det[t]
        inside = (l1 >= -1e-6) & (l2 >= -1e-6) & (1.0 - l1 - l2 >= -1e-6)
        sub = tid[y0:y1 + 1, x0:x1 + 1]
        sub[inside] = t
    covered = tid >= 0
    # dilate triangle ids into the empty texels (8-neighbourhood, padded, no wrap)
    for _ in range(max_fill):
        empty = tid < 0
        if not empty.any():
            break
        pad = np.pad(tid, 1, constant_values=-1)
        new = tid.copy()
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            nb = pad[1 + dy:1 + dy + size, 1 + dx:1 + dx + size]
            m = (new < 0) & (nb >= 0)
            new[m] = nb[m]
        if (new == tid).all():
            break
        tid = new
    valid = tid >= 0
    ti = tid[valid]
    yy, xx = np.nonzero(valid)
    X, Y = xx + 0.5, yy + 0.5
    l1 = ((b[ti, 1] - c[ti, 1]) * (X - c[ti, 0]) + (c[ti, 0] - b[ti, 0]) * (Y - c[ti, 1])) / det[ti]
    l2 = ((c[ti, 1] - a[ti, 1]) * (X - c[ti, 0]) + (a[ti, 0] - c[ti, 0]) * (Y - c[ti, 1])) / det[ti]
    l3 = 1.0 - l1 - l2
    Pp = l1[:, None] * TP[ti, 0] + l2[:, None] * TP[ti, 1] + l3[:, None] * TP[ti, 2]
    return dict(valid=valid, covered=covered, P=Pp, N=tn[ti], yy=yy, xx=xx)


def np_albedo(obj, key, size, quality=86):
    """Write obj's base colour from wood_rgb(key) into its UV0 layout; swap its procedural
    slots for the image material. Returns the JPEG path."""
    if not obj.get("uv0_ready"):
        unwrap_uv0(obj)
    t0 = __import__("time").time()
    tm = _texel_map(obj, size)
    rgb = wood_rgb(key, tm["P"], tm["N"])
    img = np.empty((size, size, 3))
    img[:] = rgb.mean(axis=0)
    img[tm["yy"], tm["xx"]] = rgb
    jpg = save_jpeg(_lin_to_srgb8(np.flipud(img)), TEX_DIR / f"{obj.name}.jpg", quality)
    for i, m in enumerate(obj.data.materials):
        if m.get("albedo_src"):
            p = _principled(m)
            rough = p.inputs["Roughness"].default_value if p else 0.5
            obj.data.materials[i] = image_material(f"{obj.name}_tex", jpg, roughness=rough)
    cov = tm["covered"].mean() * 100
    C.log(f"albedo {obj.name}: numpy wood '{key}' {size}px ({cov:.0f}% covered, rest continued) -> {jpg.name} "
          f"({jpg.stat().st_size / 1024:.0f} KiB, {__import__('time').time() - t0:.1f}s)")
    return jpg


def bake_albedo(obj, size, quality=86, samples=8):
    """Bake the procedural base colour of `obj` into its UV0 layout and swap every procedural
    slot for an image material. Returns the JPEG path. Objects tagged `albedo_np` (the walnut)
    get the numpy wood instead (np_albedo)."""
    s = bpy.context.scene
    if not any(m.get("albedo_src") for m in obj.data.materials):
        return None
    if obj.get("albedo_np"):
        return np_albedo(obj, obj["albedo_np"], size, quality)
    if not obj.get("uv0_ready"):
        unwrap_uv0(obj)
    img = bpy.data.images.new(f"_alb_{obj.name}", size, size, alpha=False, float_buffer=True)
    nodes = []
    for m in obj.data.materials:
        n = m.node_tree.nodes.new("ShaderNodeTexImage")
        n.image = img
        nodes.append((m, n, m.node_tree.nodes.active))
        m.node_tree.nodes.active = n
    for o in s.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    keep = s.cycles.samples
    s.cycles.samples = samples
    try:
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"}, uv_layer=C.UV0, margin=16, margin_type="EXTEND",
                            use_clear=True, target="IMAGE_TEXTURES", save_mode="INTERNAL")
    finally:
        s.cycles.samples = keep
        for m, n, act in nodes:
            m.node_tree.nodes.remove(n)
            m.node_tree.nodes.active = act
        obj.select_set(False)
    px = np.empty(size * size * 4, np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    rgb = np.flipud(px.reshape(size, size, 4)[..., :3])
    jpg = save_jpeg(_lin_to_srgb8(rgb), TEX_DIR / f"{obj.name}.jpg", quality)
    for i, m in enumerate(obj.data.materials):
        if m.get("albedo_src"):
            p = _principled(m)
            rough = p.inputs["Roughness"].default_value if p else 0.5
            obj.data.materials[i] = image_material(f"{obj.name}_tex", jpg, roughness=rough)
    C.log(f"albedo {obj.name}: {size}px -> {jpg.name} ({jpg.stat().st_size / 1024:.0f} KiB)")
    return jpg


def bake_all_albedo(objs=None):
    out = {}
    for o in list(objs or bpy.context.scene.objects):
        if o.type == "MESH" and o.get("albedo"):
            size = int(o["albedo"])
            q = FLOOR["quality"] if o.name == "floor" else WALNUT["quality"]
            j = bake_albedo(o, size, quality=q)
            if j:
                out[o.name] = str(j)
    # look pass 7: the walls and the floor carry ready-made worn textures (lib/weartex.py)
    for o in bpy.context.scene.objects:
        for m in (o.data.materials if o.type == "MESH" else ()):
            if m and m.name in ("walls_tex", "floor_tex"):
                out[o.name] = m["albedo_tex"]
    return out
