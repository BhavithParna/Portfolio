"""
The night city outside the room's window: a procedural city rendered in Cycles as equirectangular
layers seen from one point (the window), for site/lib/room/outside/.

    Blender -b --factory-startup -P scripts/city/build_city.py -- <out_dir> [--scale 1.0] [--samples 96]
            [--hero az el tan_half_width W H]

Writes, in <out_dir>:
  far.exr   the city behind the near rooftops (RGBA, Z, AOV `cand`): az AZ1..AZ0 left to right,
            el EL1..EL0 top to bottom, PXDEG pixels a degree (equirectangular)
  near.exr  the near rooftops alone (RGBA + `cand`), same mapping
  meta.json the mapping, aviation lights, car paths, all as (az, el, distance)
  (with --hero: hero_far.exr / hero_near.exr, a perspective view toward az, el instead)

Directions follow room-src/room.py _dome_dir: az in degrees from straight out of the window
(-Y) toward +X (which is picture-left looking out), el up from horizontal. Everything is our own
geometry; no third-party asset is used here.
"""
import bpy, math, json, random, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else '.'
def opt(name, n=1, cast=float, default=None):
    if name in argv:
        i = argv.index(name)
        v = [cast(x) for x in argv[i + 1:i + 1 + n]]
        return v if n > 1 else v[0]
    return default
SCALE = opt('--scale', default=1.0)
SAMPLES = int(opt('--samples', default=96))
HERO = opt('--hero', 5)          # az el tan(half width) W H: a perspective picture (the portfolio's hero)

CAM_H = 55.0
AZ0, AZ1 = -80.0, 56.0
EL0 = -40.0
PXDEG = 4096 / (AZ1 - AZ0)
H_PX = 1568
EL1 = EL0 + H_PX / PXDEG
THETA = math.radians(14.0)          # street grid against the view
SEED = 7
rnd = random.Random(SEED)

# --- scene reset ---------------------------------------------------------------------------------
sc = bpy.context.scene
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
sc.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL'
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == 'METAL'
sc.cycles.device = 'GPU'
sc.cycles.samples = SAMPLES
sc.cycles.use_denoising = True
sc.cycles.max_bounces = 4
sc.cycles.diffuse_bounces = 2
sc.cycles.glossy_bounces = 2
sc.cycles.transmission_bounces = 0
sc.cycles.volume_bounces = 0
sc.cycles.caustics_reflective = False
sc.cycles.caustics_refractive = False
sc.cycles.sample_clamp_indirect = 4.0
sc.render.film_transparent = True
sc.view_settings.view_transform = 'Standard'
sc.view_settings.look = 'None'
sc.view_settings.exposure = 0
sc.render.image_settings.media_type = 'MULTI_LAYER_IMAGE'
sc.render.image_settings.file_format = 'OPEN_EXR_MULTILAYER'
sc.render.image_settings.color_depth = '16'
sc.render.image_settings.exr_codec = 'ZIP'

def coll(name):
    c = bpy.data.collections.new(name)
    sc.collection.children.link(c)
    return c
C_FAR = coll('far')
C_NEAR = coll('near')

def link(ob, c):
    c.objects.link(ob)
    return ob

# --- helpers -------------------------------------------------------------------------------------
def to_world(gx, gy):
    c, s = math.cos(THETA), math.sin(THETA)
    return gx * c - gy * s, gx * s + gy * c

def az_el(p):
    x, y, z = p
    z -= CAM_H
    h = math.hypot(x, y)
    return math.degrees(math.atan2(x, -y)), math.degrees(math.atan2(z, h)), math.sqrt(h * h + z * z)

class MeshBuf:
    def __init__(self):
        self.v, self.f, self.seed, self.kind = [], [], [], []
    def box(self, x0, x1, y0, y1, z0, z1, seed=0.0, kind=0.0, bottom=False):
        b = len(self.v)
        self.v += [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
        fs = [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)]
        if bottom:
            fs.append((3, 2, 1, 0))
        for f in fs:
            self.f.append(tuple(b + i for i in f))
            self.seed.append(seed)
            self.kind.append(kind)
    def octa(self, c, r, seed=0.0, kind=0.0):
        b = len(self.v)
        x, y, z = c
        self.v += [(x + r, y, z), (x - r, y, z), (x, y + r, z), (x, y - r, z), (x, y, z + r), (x, y, z - r)]
        for f in ((0, 2, 4), (2, 1, 4), (1, 3, 4), (3, 0, 4), (2, 0, 5), (1, 2, 5), (3, 1, 5), (0, 3, 5)):
            self.f.append(tuple(b + i for i in f))
            self.seed.append(seed)
            self.kind.append(kind)
    def cyl(self, cx, cy, z0, z1, r, n=12, seed=0.0, kind=0.0, cone=0.0):
        b = len(self.v)
        for k in range(n):
            a = 2 * math.pi * k / n
            self.v.append((cx + r * math.cos(a), cy + r * math.sin(a), z0))
        for k in range(n):
            a = 2 * math.pi * k / n
            self.v.append((cx + r * math.cos(a), cy + r * math.sin(a), z1))
        for k in range(n):
            self.f.append((b + k, b + (k + 1) % n, b + n + (k + 1) % n, b + n + k))
            self.seed.append(seed); self.kind.append(kind)
        if cone > 0:
            t = len(self.v)
            self.v.append((cx, cy, z1 + cone))
            for k in range(n):
                self.f.append((b + n + k, b + n + (k + 1) % n, t))
                self.seed.append(seed); self.kind.append(kind)
        else:
            self.f.append(tuple(b + n + k for k in range(n)))
            self.seed.append(seed); self.kind.append(kind)
    def obj(self, name, mat, c, rotate=True):
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        me.update()
        for an, vals in (('bseed', self.seed), ('bkind', self.kind)):
            a = me.attributes.new(an, 'FLOAT', 'FACE')
            a.data.foreach_set('value', vals)
        me.materials.append(mat)
        ob = bpy.data.objects.new(name, me)
        if rotate:
            ob.rotation_euler = (0, 0, THETA)
        return link(ob, c)

# --- materials -----------------------------------------------------------------------------------
class NT:
    def __init__(self, mat):
        self.nt = mat.node_tree
        self.nt.nodes.clear()
    def n(self, kind, **kw):
        node = self.nt.nodes.new(kind)
        for k, v in kw.items():
            setattr(node, k, v)
        return node
    def sock(self, x, node, idx):
        s = node.inputs[idx]
        if isinstance(x, (int, float)):
            s.default_value = x
        elif isinstance(x, tuple):
            s.default_value = x if len(s.default_value) == len(x) else (*x, 1.0)[:len(s.default_value)]
        else:
            self.nt.links.new(x, s)
    def m(self, op, a, b=0.0, c=None):
        node = self.n('ShaderNodeMath', operation=op)
        self.sock(a, node, 0)
        self.sock(b, node, 1)
        if c is not None:
            self.sock(c, node, 2)
        return node.outputs[0]
    def v(self, op, a, b=None, scale=None):
        node = self.n('ShaderNodeVectorMath', operation=op)
        self.sock(a, node, 0)
        if b is not None:
            self.sock(b, node, 1)
        if scale is not None:
            self.sock(scale, node, 3)
        return node.outputs[0]
    def mix(self, a, b, f):        # floats: a + (b - a) f
        return self.m('ADD', a, self.m('MULTIPLY', self.m('SUBTRACT', b, a), f))
    def vmix(self, a, b, f):       # colours
        return self.v('ADD', a, self.v('SCALE', self.v('SUBTRACT', b, a), scale=f))
    def xyz(self, x, y, z):
        node = self.n('ShaderNodeCombineXYZ')
        for i, s in enumerate((x, y, z)):
            self.sock(s, node, i)
        return node.outputs[0]
    def sep(self, vec):
        node = self.n('ShaderNodeSeparateXYZ')
        self.sock(vec, node, 0)
        return node.outputs
    def noise4(self, vec, w):
        node = self.n('ShaderNodeTexWhiteNoise', noise_dimensions='4D')
        self.sock(vec, node, 0)
        self.sock(w, node, 1)
        return node.outputs['Value'], node.outputs['Color']
    def attr(self, name):
        return self.n('ShaderNodeAttribute', attribute_name=name).outputs['Fac']
    def step(self, edge, x):       # 1 where x >= edge
        return self.m('GREATER_THAN', x, self.m('SUBTRACT', edge, 1e-6))

def building_material():
    mat = bpy.data.materials.new('building')
    T = NT(mat)
    tc = T.n('ShaderNodeTexCoord')
    P = T.sep(tc.outputs['Object'])
    N = T.sep(tc.outputs['Normal'])
    seed = T.attr('bseed')
    kind = T.attr('bkind')                 # 0 city, 1 tower, 2 near
    tower = T.m('COMPARE', kind, 1.0, 0.1)
    near = T.m('COMPARE', kind, 2.0, 0.1)
    roof = T.m('GREATER_THAN', N[2], 0.5)
    nx = T.m('GREATER_THAN', T.m('ABSOLUTE', N[0]), 0.5)
    h = T.m('ADD', T.mix(P[0], P[1], nx), T.m('MULTIPLY', seed, 137.0))
    side = T.m('ADD', T.m('MULTIPLY', N[0], 2.0), T.m('MULTIPLY', N[1], 3.0))
    fr = lambda k: T.m('FRACT', T.m('MULTIPLY', seed, k))
    cw = T.mix(T.m('ADD', 1.9, T.m('MULTIPLY', fr(7.13), 1.6)), T.m('ADD', 1.5, T.m('MULTIPLY', fr(5.1), 0.4)), tower)
    fh = T.mix(T.m('ADD', 2.9, T.m('MULTIPLY', fr(3.7), 0.6)), 3.9, tower)
    zz = T.m('SUBTRACT', P[2], T.m('MULTIPLY', fr(2.9), 1.2))
    gx, gz = T.m('DIVIDE', h, cw), T.m('DIVIDE', zz, fh)
    cx, cz = T.m('FLOOR', gx), T.m('FLOOR', gz)
    fx, fz = T.m('FRACT', gx), T.m('FRACT', gz)
    wr = T.mix(T.m('ADD', 0.42, T.m('MULTIPLY', fr(9.3), 0.3)), T.m('ADD', 0.55, T.m('MULTIPLY', fr(4.4), 0.3)), tower)
    wh = T.mix(T.m('ADD', 0.45, T.m('MULTIPLY', fr(6.1), 0.17)), 0.7, tower)
    inx = T.m('LESS_THAN', T.m('ABSOLUTE', T.m('SUBTRACT', fx, 0.5)), T.m('MULTIPLY', wr, 0.5))
    z0 = T.m('MULTIPLY', T.m('SUBTRACT', 1.0, wh), 0.6)
    inz = T.m('MULTIPLY', T.step(z0, fz), T.m('LESS_THAN', fz, T.m('ADD', z0, wh)))
    above = T.m('GREATER_THAN', cz, 0.5)
    win = T.m('MULTIPLY', T.m('MULTIPLY', inx, inz), T.m('MULTIPLY', T.m('SUBTRACT', 1.0, roof), above))
    cell = T.xyz(cx, cz, side)
    r1, c1 = T.noise4(cell, T.m('MULTIPLY', seed, 1000.0))
    rf, _ = T.noise4(T.xyz(0.0, cz, side), T.m('ADD', T.m('MULTIPLY', seed, 1000.0), 0.5))
    c1s = T.sep(c1)
    plit = T.m('ADD', 0.04, T.m('MULTIPLY', T.m('POWER', fr(11.7), 1.5), 0.42))
    lit_res = T.m('LESS_THAN', r1, plit)
    floor_on = T.m('LESS_THAN', rf, T.m('ADD', 0.1, T.m('MULTIPLY', fr(3.3), 0.25)))
    lit_tow = T.mix(T.m('LESS_THAN', r1, 0.04), T.m('LESS_THAN', r1, 0.75), floor_on)
    lit = T.m('MULTIPLY', T.mix(lit_res, lit_tow, tower), win)
    # colour: warm tungsten, warm white, cool LED, the odd blue TV
    pick = c1s[0]
    warm, ww, cool, tv = (1.0, 0.40, 0.11), (1.0, 0.64, 0.33), (0.62, 0.76, 1.0), (0.3, 0.42, 1.0)
    col = T.vmix(warm, ww, T.m('GREATER_THAN', pick, 0.5))
    col = T.vmix(col, cool, T.m('GREATER_THAN', pick, 0.8))
    col = T.vmix(col, tv, T.m('GREATER_THAN', pick, 0.95))
    officecol = T.vmix((0.78, 0.88, 1.0), (1.0, 0.78, 0.5), T.m('GREATER_THAN', pick, 0.6))
    col = T.vmix(col, officecol, tower)
    # brightness: per window, the ceiling light toward the top, curtains on some
    bri = T.m('ADD', 0.08, T.m('MULTIPLY', T.m('POWER', c1s[1], 2.0), 0.95))
    top = T.m('ADD', 0.75, T.m('MULTIPLY', T.m('DIVIDE', T.m('SUBTRACT', fz, z0), wh), 0.5))
    curtain = T.m('LESS_THAN', c1s[2], 0.3)
    folds = T.m('ADD', 0.45, T.m('MULTIPLY', T.m('SINE', T.m('MULTIPLY', fx, 60.0)), 0.12))
    bri = T.m('MULTIPLY', T.m('MULTIPLY', bri, top), T.mix(1.0, folds, T.m('MULTIPLY', curtain, T.m('SUBTRACT', 1.0, tower))))
    strength = T.m('MULTIPLY', T.m('MULTIPLY', lit, bri), T.mix(10.0, 3.0, tower))
    # shop fronts at street level: warm, wide
    shop = T.m('MULTIPLY', T.m('MULTIPLY', T.m('LESS_THAN', P[2], 3.6), T.m('GREATER_THAN', P[2], 0.4)), T.m('SUBTRACT', 1.0, roof))
    shopon = T.m('LESS_THAN', T.noise4(T.xyz(T.m('FLOOR', T.m('DIVIDE', h, 7.0)), 0.0, side), T.m('MULTIPLY', seed, 1000.0))[0], 0.35)
    shopS = T.m('MULTIPLY', T.m('MULTIPLY', shop, shopon), 5.0)
    em_col = T.vmix(col, (1.0, 0.62, 0.3), T.m('GREATER_THAN', shopS, 0.0))
    em_str = T.m('ADD', strength, shopS)
    # facade: concrete, brick, dark glass for towers; a warm wash from the street lamps low down
    fac = T.vmix((0.05, 0.048, 0.046), (0.06, 0.035, 0.026), T.m('GREATER_THAN', fr(13.1), 0.6))
    fac = T.vmix(fac, (0.018, 0.02, 0.024), tower)
    fac = T.vmix(fac, (0.025, 0.024, 0.023), roof)
    base = T.vmix(fac, (0.012, 0.014, 0.018), win)
    rough = T.mix(0.85, 0.12, win)
    wash = T.m('MULTIPLY', T.m('EXPONENT', T.m('MULTIPLY', P[2], -0.09)), T.m('MULTIPLY', T.m('SUBTRACT', 1.0, win), 0.012))
    em_col = T.vmix(em_col, (1.0, 0.45, 0.16), T.m('DIVIDE', wash, T.m('ADD', wash, T.m('ADD', em_str, 1e-4))))
    em_str = T.m('ADD', em_str, wash)
    bsdf = T.n('ShaderNodeBsdfPrincipled')
    T.sock(base, bsdf, 'Base Color')
    T.sock(rough, bsdf, 'Roughness')
    T.sock(em_col, bsdf, 'Emission Color')
    T.sock(em_str, bsdf, 'Emission Strength')
    out = T.n('ShaderNodeOutputMaterial')
    T.nt.links.new(bsdf.outputs[0], out.inputs[0])
    # windows that may switch over the minutes: lit, in the near and middle city
    r5, _ = T.noise4(cell, T.m('ADD', T.m('MULTIPLY', seed, 1000.0), 0.25))
    cand_near = T.m('MULTIPLY', near, T.m('LESS_THAN', r5, 0.22))
    cand_mid = T.m('MULTIPLY', T.m('LESS_THAN', P[2], 1e9), T.m('LESS_THAN', r5, 0.05))
    cand = T.m('MULTIPLY', T.m('MULTIPLY', lit, T.m('SUBTRACT', 1.0, tower)), T.m('MAXIMUM', cand_near, T.m('MULTIPLY', cand_mid, T.m('GREATER_THAN', seed, 0.0))))
    aov = T.n('ShaderNodeOutputAOV', aov_name='cand')
    T.sock(cand, aov, 'Value')
    return mat

def simple(name, color, rough=0.8, emit=None, strength=0.0, metallic=0.0):
    mat = bpy.data.materials.new(name)
    T = NT(mat)
    b = T.n('ShaderNodeBsdfPrincipled')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metallic
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = strength
    o = T.n('ShaderNodeOutputMaterial')
    T.nt.links.new(b.outputs[0], o.inputs[0])
    return mat

def water_material():
    mat = bpy.data.materials.new('water')
    T = NT(mat)
    tc = T.n('ShaderNodeTexCoord')
    sc_ = T.v('MULTIPLY', tc.outputs['Object'], (0.08, 0.6, 1.0))
    noise = T.n('ShaderNodeTexNoise', noise_dimensions='3D')
    noise.inputs['Scale'].default_value = 1.2
    noise.inputs['Detail'].default_value = 6.0
    noise.inputs['Roughness'].default_value = 0.6
    T.sock(sc_, noise, 'Vector')
    bump = T.n('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.35
    bump.inputs['Distance'].default_value = 0.4
    T.sock(noise.outputs['Fac'], bump, 'Height')
    b = T.n('ShaderNodeBsdfPrincipled')
    b.inputs['Base Color'].default_value = (0.004, 0.006, 0.008, 1)
    b.inputs['Roughness'].default_value = 0.06
    b.inputs['Specular IOR Level'].default_value = 0.7
    T.nt.links.new(bump.outputs[0], b.inputs['Normal'])
    o = T.n('ShaderNodeOutputMaterial')
    T.nt.links.new(b.outputs[0], o.inputs[0])
    return mat

M_B = building_material()
M_GROUND = simple('ground', (0.02, 0.019, 0.018), rough=0.6)
M_WATER = water_material()
M_SODIUM = simple('sodium', (0, 0, 0), emit=(1.0, 0.42, 0.11), strength=60.0)
M_LED = simple('led', (0, 0, 0), emit=(0.85, 0.9, 1.0), strength=45.0)
M_TANK = simple('tank', (0.07, 0.045, 0.03), rough=0.9)
M_METAL = simple('metal', (0.05, 0.05, 0.055), rough=0.5, metallic=0.6)
M_TREE = simple('tree', (0.015, 0.02, 0.012), rough=1.0)
M_BRIDGE = simple('bridge', (0.09, 0.09, 0.095), rough=0.7)

# --- world: the night sky's light on the roofs and the water (the picture's sky is drawn live) ---
world = bpy.data.worlds.new('night')
sc.world = world
WT = NT(world)
tc = WT.n('ShaderNodeTexCoord')
zc = WT.sep(WT.v('NORMALIZE', tc.outputs['Generated']))[2]
k = WT.m('POWER', WT.m('SUBTRACT', 1.0, WT.m('MAXIMUM', zc, 0.0)), 6.0)
skycol = WT.vmix((0.004, 0.006, 0.012), (0.05, 0.028, 0.016), k)
bg = WT.n('ShaderNodeBackground')
WT.sock(skycol, bg, 'Color')
bg.inputs['Strength'].default_value = 0.4
wo = WT.n('ShaderNodeOutputWorld')
WT.nt.links.new(bg.outputs[0], wo.inputs[0])

# --- the city ------------------------------------------------------------------------------------
meta = {'cam_h': CAM_H, 'aviation': [], 'paths': {}, 'theta': math.degrees(THETA)}
far = MeshBuf()
nearb = MeshBuf()
props = MeshBuf()          # tanks and stair houses on the near roofs
metal = MeshBuf()          # masts, rails
trees = MeshBuf()
lamps_s = MeshBuf()
lamps_l = MeshBuf()
bridge = MeshBuf()
point_lamps = []

RIVER = (-655.0, -860.0)   # grid y of the near and far bank (the river runs along grid x)
PARK = -525.0
DOWNTOWN = [(-1720.0, -1700.0, 480.0, 1.0), (230.0, -3290.0, 380.0, 0.55), (-3300.0, -2600.0, 300.0, 0.4)]

def in_view(gx, gy, margin=10.0):
    x, y = to_world(gx, gy)
    az = math.degrees(math.atan2(x, -y))
    return AZ0 - margin <= az <= AZ1 + margin and y < 0

def tower_boost(gx, gy):
    best = 0.0
    for cx, cy, rad, k in DOWNTOWN:
        d = math.hypot(gx - cx, gy - cy)
        best = max(best, k * math.exp(-(d / rad) ** 2))
    return best

def sight_cap(r):
    # keep the riverside road visible over the middle city
    return CAM_H - (CAM_H - 1.0) * r / abs(RIVER[0]) - 1.5

def lamp(gx, gy, z, kind='sodium', point=False):
    (lamps_s if kind == 'sodium' else lamps_l).octa((gx, gy, z), 0.3)
    if point:
        point_lamps.append((gx, gy, z, kind))

BW, BD, ST = 64.0, 80.0, 16.0
nb = 0
for by in range(-90, 1):
    for bx in range(-110, 111):
        gx0 = bx * (BW + ST)
        gy0 = by * (BD + ST)
        gcx, gcy = gx0 + BW / 2, gy0 + BD / 2
        wx, wy = to_world(gcx, gcy)
        r = math.hypot(wx, wy)
        if r < 22 or r > 7200 or not in_view(gcx, gcy):
            continue
        if gy0 + BD > RIVER[1] - 12 and gy0 < RIVER[0] + 5:
            continue                       # the river and its banks
        if gy0 < PARK + 40 and gy0 + BD > PARK - 130 and gy0 > RIVER[0]:
            # riverside park: trees and path lamps
            for _ in range(10):
                tx, ty = gx0 + rnd.uniform(4, BW - 4), gy0 + rnd.uniform(4, BD - 4)
                th = rnd.uniform(6, 11)
                trees.octa((tx, ty, th * 0.6), th * 0.45)
            if r < 2600:
                lamp(gx0 + BW / 2, gy0 + BD / 2, 4.0, 'led', point=r < 1500)
            continue
        zone = 'near' if r < 125 else ('mid' if gy0 > RIVER[0] else 'far')
        boost = tower_boost(gcx, gcy) if zone == 'far' else 0.0
        if zone == 'far' and r > 3800:
            nx_, ny_ = 1, rnd.choice((1, 2))
        else:
            nx_, ny_ = rnd.choice((1, 2, 2, 3)), rnd.choice((1, 2, 2))
        towerblock = boost > 0.1 and rnd.random() < 0.1 + 0.45 * boost
        if towerblock:
            nx_, ny_ = rnd.choice(((1, 1), (2, 1), (1, 2)))
        xs = sorted([0.0, BW] + [rnd.uniform(0.25, 0.75) * BW for _ in range(nx_ - 1)])
        ys = sorted([0.0, BD] + [rnd.uniform(0.3, 0.7) * BD for _ in range(ny_ - 1)])
        for i in range(len(xs) - 1):
            for j in range(len(ys) - 1):
                ins = 1.2 if not towerblock else rnd.uniform(3, 9)
                x0, x1 = gx0 + xs[i] + ins, gx0 + xs[i + 1] - ins
                y0, y1 = gy0 + ys[j] + ins, gy0 + ys[j + 1] - ins
                if x1 - x0 < 6 or y1 - y0 < 6:
                    continue
                seed = rnd.random() * 0.999 + 0.0005
                if zone == 'near':
                    hgt = rnd.uniform(30, 49)
                    nearb.box(x0, x1, y0, y1, 0, hgt, seed, 2.0)
                    # parapet
                    for (a0, a1, b0, b1) in ((x0, x1, y0, y0 + 0.4), (x0, x1, y1 - 0.4, y1), (x0, x0 + 0.4, y0, y1), (x1 - 0.4, x1, y0, y1)):
                        nearb.box(a0, a1, b0, b1, hgt, hgt + 1.1, seed, 2.0)
                    # roof furniture
                    if rnd.random() < 0.55:
                        tx, ty = rnd.uniform(x0 + 4, x1 - 4), rnd.uniform(y0 + 4, y1 - 4)
                        tr = rnd.uniform(2.0, 3.0)
                        legs = rnd.uniform(2.5, 4.0)
                        for (lx, ly) in ((-0.7, -0.7), (0.7, -0.7), (0.7, 0.7), (-0.7, 0.7)):
                            metal.box(tx + lx * tr - 0.12, tx + lx * tr + 0.12, ty + ly * tr - 0.12, ty + ly * tr + 0.12, hgt, hgt + legs)
                        props.cyl(tx, ty, hgt + legs, hgt + legs + rnd.uniform(3.5, 5.0), tr, n=20, cone=tr * 0.45)
                    if rnd.random() < 0.6:
                        sx, sy = rnd.uniform(x0 + 3, x1 - 7), rnd.uniform(y0 + 3, y1 - 6)
                        nearb.box(sx, sx + 4, sy, sy + 3.5, hgt, hgt + 3.2, seed * 0.5 + 0.2, 0.0)
                        lamps_s.octa((sx + 2, sy + 3.6, hgt + 2.6), 0.12)
                    for _ in range(rnd.randint(0, 3)):
                        ax, ay = rnd.uniform(x0 + 2, x1 - 4), rnd.uniform(y0 + 2, y1 - 4)
                        metal.box(ax, ax + rnd.uniform(1.5, 3), ay, ay + rnd.uniform(1.2, 2.4), hgt, hgt + rnd.uniform(0.9, 1.8))
                    if rnd.random() < 0.3:
                        mx, my = rnd.uniform(x0 + 3, x1 - 3), rnd.uniform(y0 + 3, y1 - 3)
                        mh = rnd.uniform(9, 17)
                        metal.cyl(mx, my, hgt, hgt + mh, 0.18, n=6)
                        for q in range(3):
                            zq = hgt + mh * (0.45 + 0.17 * q)
                            metal.box(mx - 1.2, mx + 1.2, my - 0.05, my + 0.05, zq, zq + 0.08)
                        meta['aviation'].append({'p': (mx, my, hgt + mh + 0.3), 'layer': 'near', 'blink': True})
                    continue
                if zone == 'mid':
                    hgt = rnd.uniform(9, 28) if rnd.random() > 0.08 else rnd.uniform(28, 46)
                    if rnd.random() < 0.85:
                        hgt = min(hgt, max(8.0, sight_cap(r)))
                    kindv = 0.0
                else:
                    base_h = rnd.lognormvariate(math.log(17), 0.45)
                    hgt = min(base_h, 60)
                    kindv = 0.0
                    if towerblock:
                        hgt = 55 + 290 * boost * rnd.uniform(0.2, 1.0) ** 1.5
                        kindv = 1.0
                        cxm, cym = (x0 + x1) / 2, (y0 + y1) / 2
                        hw = min((x1 - x0) / 2, rnd.uniform(11, 20))
                        hd = min((y1 - y0) / 2, rnd.uniform(11, 20))
                        x0, x1, y0, y1 = cxm - hw, cxm + hw, cym - hd, cym + hd
                        if hgt > 120 and rnd.random() < 0.5:
                            # a setback crown
                            w = (x1 - x0) * rnd.uniform(0.5, 0.75)
                            d_ = (y1 - y0) * rnd.uniform(0.5, 0.75)
                            cxm, cym = (x0 + x1) / 2, (y0 + y1) / 2
                            top = hgt + rnd.uniform(12, 30)
                            far.box(cxm - w / 2, cxm + w / 2, cym - d_ / 2, cym + d_ / 2, hgt, top, seed, 1.0)
                            if rnd.random() < 0.4:
                                spire = top + rnd.uniform(15, 40)
                                metal.cyl(cxm, cym, top, spire, 0.8, n=6)
                                meta['aviation'].append({'p': (cxm, cym, spire + 0.5), 'layer': 'far', 'blink': True})
                            else:
                                meta['aviation'].append({'p': (cxm, cym, top + 0.5), 'layer': 'far', 'blink': rnd.random() < 0.5})
                        elif hgt > 110:
                            meta['aviation'].append({'p': ((x0 + x1) / 2, (y0 + y1) / 2, hgt + 0.5), 'layer': 'far', 'blink': rnd.random() < 0.5})
                far.box(x0, x1, y0, y1, 0, hgt, seed, kindv)
                nb += 1
        # street lamps along the block's near and right edges
        if r < 5200:
            step = 32.0 if r < 1600 else 48.0
            pt = r < 640 and zone != 'near'
            k_ = 'sodium' if (bx + by) % 5 else 'led'
            t = 0.0
            while t < BW:
                lamp(gx0 + t, gy0 + BD + ST * 0.2, 7.5, k_, point=pt and rnd.random() < 0.6)
                t += step
            t = 0.0
            while t < BD:
                lamp(gx0 + BW + ST * 0.2, gy0 + t, 7.5, k_, point=pt and rnd.random() < 0.6)
                t += step

# the river: water, embankment walls, the riverside roads and their lamps
water = MeshBuf()
water.box(-12000, 12000, RIVER[1], RIVER[0], -3, -1.2)
bank = MeshBuf()
bank.box(-12000, 12000, RIVER[0], RIVER[0] + 2.5, -3, 1.0)
bank.box(-12000, 12000, RIVER[1] - 2.5, RIVER[1], -3, 1.0)
gx = -9000.0
while gx < 9000:
    if in_view(gx, RIVER[0]):
        lamp(gx, RIVER[0] + 3.0, 6.0, 'led', point=abs(gx) < 1600)
    if in_view(gx, RIVER[1]):
        lamp(gx, RIVER[1] - 3.0, 6.0, 'sodium')
    gx += 30.0
# the bridge: a long deck across the river on a slant, lamps on both rails
B0, B1 = (-520.0, RIVER[0] + 40), (-80.0, RIVER[1] - 60)
nseg = 40
deck_pts = []
for s in range(nseg + 1):
    t = s / nseg
    x = B0[0] + (B1[0] - B0[0]) * t
    y = B0[1] + (B1[1] - B0[1]) * t
    z = 9.0 + 7.0 * math.sin(math.pi * t)
    deck_pts.append((x, y, z))
dx, dy = B1[0] - B0[0], B1[1] - B0[1]
L = math.hypot(dx, dy)
ux, uy = dx / L, dy / L
px_, py_ = -uy, ux
W2 = 11.0
for s in range(nseg):
    a, b = deck_pts[s], deck_pts[s + 1]
    quad = [(a[0] + px_ * W2, a[1] + py_ * W2), (a[0] - px_ * W2, a[1] - py_ * W2), (b[0] - px_ * W2, b[1] - py_ * W2), (b[0] + px_ * W2, b[1] + py_ * W2)]
    base = len(bridge.v)
    for (qx, qy), z in zip(quad, (a[2], a[2], b[2], b[2])):
        bridge.v.append((qx, qy, z))
    for (qx, qy), z in zip(quad, (a[2], a[2], b[2], b[2])):
        bridge.v.append((qx, qy, z - 2.2))
    for f in ((0, 1, 2, 3), (4, 5, 1, 0), (6, 7, 3, 2), (7, 4, 0, 3), (5, 6, 2, 1)):
        bridge.f.append(tuple(base + i for i in f)); bridge.seed.append(0); bridge.kind.append(0)
    if s % 5 == 2 and 2 < s < nseg - 2:
        mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
        bridge.box(mx - 3, mx + 3, my - 3, my + 3, -3, a[2] - 2.2)
    if s % 2 == 0:
        for sgn in (1, -1):
            lamp(a[0] + px_ * (W2 - 0.5) * sgn, a[1] + py_ * (W2 - 0.5) * sgn, a[2] + 6.5, 'led', point=s % 4 == 0)
# ground: everything but the river
ground = MeshBuf()
ground.box(-14000, 14000, RIVER[0] + 2.5, 200, -1, 0.0)
ground.box(-14000, 14000, -14000, RIVER[1] - 2.5, -1, 0.0)

far_ob = far.obj('city_far', M_B, C_FAR)
near_ob = nearb.obj('city_near', M_B, C_NEAR)
props.obj('tanks', M_TANK, C_NEAR)
metal.obj('metal', M_METAL, C_NEAR)
trees.obj('trees', M_TREE, C_FAR)
lamps_s.obj('lamps_sodium', M_SODIUM, C_FAR)
lamps_l.obj('lamps_led', M_LED, C_FAR)
bridge.obj('bridge', M_BRIDGE, C_FAR)
water.obj('water', M_WATER, C_FAR)
bank.obj('banks', M_BRIDGE, C_FAR)
ground.obj('ground', M_GROUND, C_FAR)
# rooftop lamps and the masts' metal on far towers live in the near/far meshes they were added to:
# the far towers' spires went into `metal` too; move those (anything beyond 400 m) to the far set
mo = bpy.data.objects['metal']
me = mo.data
import bmesh
bm = bmesh.new(); bm.from_mesh(me)
far_faces = [f for f in bm.faces if Vector(f.calc_center_median()).length > 400]
if far_faces:
    bm2 = bm.copy()
    bmesh.ops.delete(bm, geom=far_faces, context='FACES')
    keep = [f for f in bm2.faces if Vector(f.calc_center_median()).length <= 400]
    bmesh.ops.delete(bm2, geom=keep, context='FACES')
    me2 = bpy.data.meshes.new('metal_far'); bm2.to_mesh(me2); bm2.free()
    ob2 = bpy.data.objects.new('metal_far', me2); ob2.rotation_euler = mo.rotation_euler
    link(ob2, C_FAR)
bm.to_mesh(me); bm.free()

for (gx_, gy_, z, kind) in point_lamps:
    x, y = to_world(gx_, gy_)
    li = bpy.data.lights.new('l', 'POINT')
    li.energy = 260.0 if kind == 'sodium' else 160.0
    li.color = (1.0, 0.5, 0.16) if kind == 'sodium' else (0.85, 0.9, 1.0)
    li.shadow_soft_size = 0.3
    li.use_shadow = True
    ob = bpy.data.objects.new('l', li)
    ob.location = (x, y, z - 0.6)
    link(ob, C_FAR)

# a dim moon from the picture's moon, high enough to touch the roofs
moon = bpy.data.lights.new('moon', 'SUN')
moon.energy = 0.012
moon.color = (0.75, 0.82, 1.0)
mob = bpy.data.objects.new('moon', moon)
a, e = math.radians(-24.0), math.radians(18.0)
mob.rotation_euler = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))).to_track_quat('Z', 'Y').to_euler()
link(mob, C_FAR)

# --- metadata: aviation lights and the car paths, as seen from the window ------------------------
def wpt(gx_, gy_, z):
    x, y = to_world(gx_, gy_)
    return az_el((x, y, z))
meta['aviation'] = [dict(a, ae=wpt(*a['p'])) for a in meta['aviation']]
road = []
for k_ in range(-120, 121):
    gx_ = k_ * 50.0
    if in_view(gx_, RIVER[0], 2):
        road.append(wpt(gx_, RIVER[0] + 8.0, 1.3))
meta['paths']['riverside'] = road
meta['paths']['bridge'] = [wpt(x, y, z + 0.9) for (x, y, z) in deck_pts]
meta['map'] = {'az0': AZ0, 'az1': AZ1, 'el0': EL0, 'el1': EL1, 'pxdeg': PXDEG, 'w': 4096, 'h': H_PX}

# --- render --------------------------------------------------------------------------------------
cam = bpy.data.cameras.new('pano')
cam.type = 'PANO'
cam.panorama_type = 'EQUIRECTANGULAR'
cam.clip_start = 0.5
cam.clip_end = 20000
co = bpy.data.objects.new('pano', cam)
sc.collection.objects.link(co)
sc.camera = co
co.location = (0, 0, CAM_H)
co.rotation_euler = (math.radians(90), 0, math.radians(180))

vl = sc.view_layers[0]
vl.use_pass_z = True
vl.use_pass_mist = False
aov = vl.aovs.add()
aov.name = 'cand'
aov.type = 'VALUE'

def layer_visibility(which):
    lc = vl.layer_collection.children
    lc['far'].exclude = False
    lc['near'].exclude = False
    lc['far'].indirect_only = which == 'near'
    lc['near'].indirect_only = False
    lc['near'].exclude = which == 'far'

def render(name, az0, az1, el0, el1, w, h):
    cam.longitude_min = math.radians(-az1)
    cam.longitude_max = math.radians(-az0)
    cam.latitude_min = math.radians(el0)
    cam.latitude_max = math.radians(el1)
    sc.render.resolution_x = int(w * SCALE)
    sc.render.resolution_y = int(h * SCALE)
    sc.render.resolution_percentage = 100
    sc.render.filepath = f'{OUT}/{name}.exr'
    bpy.ops.render.render(write_still=True)

print(f'[city] buildings far {nb}, near faces {len(nearb.f)}, lamps {len(lamps_s.v) // 6 + len(lamps_l.v) // 6}, point lights {len(point_lamps)}, aviation {len(meta["aviation"])}')
if HERO:
    haz, hel, htan, hw, hh = HERO
    cam.type = 'PERSP'
    cam.sensor_fit = 'HORIZONTAL'
    cam.angle = 2 * math.atan(htan)
    a_, e_ = math.radians(haz), math.radians(hel)
    fwd = Vector((math.sin(a_) * math.cos(e_), -math.cos(a_) * math.cos(e_), math.sin(e_)))
    co.rotation_euler = fwd.to_track_quat('-Z', 'Y').to_euler()
    for which in ('far', 'near'):
        layer_visibility(which)
        sc.render.resolution_x, sc.render.resolution_y = int(hw * SCALE), int(hh * SCALE)
        sc.render.filepath = f'{OUT}/hero_{which}.exr'
        bpy.ops.render.render(write_still=True)
    meta['hero'] = {'az': haz, 'el': hel, 'tan': htan, 'w': int(hw), 'h': int(hh)}
    with open(f'{OUT}/meta_hero.json', 'w') as f:
        json.dump(meta, f, indent=1)
else:
    with open(f'{OUT}/meta.json', 'w') as f:
        json.dump(meta, f, indent=1)
    for which in ('far', 'near'):
        layer_visibility(which)
        render(which, AZ0, AZ1, EL0, EL1, 4096, H_PX)
