"""Principled-BSDF material factory (what the glTF exporter understands).

Colours: a hex string '#rrggbb' is sRGB (as in a design tool) and is converted to linear;
a 3-tuple is taken as LINEAR already. Use kelvin(2700) for warm light colours.

Public API
  material(name, color, *, roughness, metallic, emission, strength, transmission, double_sided=False) -> Material
  assign(obj, mat)                -> obj   (replaces every slot)
  world(color, strength)          dusk/ambient background light
  srgb(hex) -> linear (r, g, b)   kelvin(k) -> linear (r, g, b), brightest channel 1
  is_emissive(mat) -> bool
"""
from __future__ import annotations

import math

import bpy


def srgb(c):
    """'#rrggbb' (sRGB) -> linear tuple. A tuple passes through unchanged (already linear)."""
    if isinstance(c, str):
        h = c.lstrip("#")
        if len(h) != 6:
            raise ValueError(f"colour {c!r} must be '#rrggbb'")
        v = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
        return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in v)
    t = tuple(float(x) for x in c)
    if len(t) != 3:
        raise ValueError(f"colour {c!r} must have 3 components")
    return t


def kelvin(k):
    """Black-body colour as linear sRGB, normalised so the brightest channel is 1.
    Planckian locus by Kim et al. (2002) cubic fit, valid 1667-25000 K."""
    T = float(k)
    if T <= 4000:
        x = -0.2661239e9 / T**3 - 0.2343589e6 / T**2 + 0.8776956e3 / T + 0.179910
    else:
        x = -3.0258469e9 / T**3 + 2.1070379e6 / T**2 + 0.2226347e3 / T + 0.240390
    if T <= 2222:
        y = -1.1063814 * x**3 - 1.34811020 * x**2 + 2.18555832 * x - 0.20219683
    elif T <= 4000:
        y = -0.9549476 * x**3 - 1.37418593 * x**2 + 2.09137015 * x - 0.16748867
    else:
        y = 3.0817580 * x**3 - 5.87338670 * x**2 + 3.75112997 * x - 0.37001483
    X, Y, Z = x / y, 1.0, (1 - x - y) / y
    r = 3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z
    g = -0.9692660 * X + 1.8760108 * Y + 0.0415560 * Z
    b = 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z
    rgb = [max(0.0, c) for c in (r, g, b)]
    m = max(rgb)
    return tuple(c / m for c in rgb)


def _principled(mat):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def _settings(color, roughness, metallic, emission, strength, transmission):
    e = srgb(emission) if emission is not None else (0.0, 0.0, 0.0)
    return {
        "Base Color": (*srgb(color), 1.0),
        "Roughness": float(roughness),
        "Metallic": float(metallic),
        "Emission Color": (*e, 1.0),
        "Emission Strength": float(strength) if emission is not None else 0.0,
        "Transmission Weight": float(transmission),
    }


def _same(a, b):
    if isinstance(a, (tuple, list)):
        return all(abs(x - y) < 1e-5 for x, y in zip(a, b))
    return abs(a - b) < 1e-5


def material(name, color="#bfbfbf", *, roughness=0.6, metallic=0.0, emission=None, strength=0.0, transmission=0.0,
             double_sided=False):
    """Get or create a Principled material. Re-requesting an existing name with the same
    settings returns it; different settings raise (two props fighting over one name).
    emission/strength: emissive colour and strength (radiance, Cycles units). An object
    with an emissive material must be tagged live, never put in an atlas.
    double_sided=False sets backface culling, which the glTF exporter writes as
    doubleSided: false, so three.js culls back faces (Blender's default exports every material
    double-sided; a hidden back face then z-fights at shared edges, see blender-api.md)."""
    want = _settings(color, roughness, metallic, emission, strength, transmission)
    mat = bpy.data.materials.get(name)
    if mat is not None:
        p = _principled(mat)
        diff = [k for k, v in want.items() if not _same(tuple(p.inputs[k].default_value) if isinstance(v, tuple) else p.inputs[k].default_value, v)]
        if bool(mat.use_backface_culling) == bool(double_sided):
            diff.append("double_sided")
        if diff:
            raise ValueError(f"material {name!r} already exists with different {diff}")
        return mat
    mat = bpy.data.materials.new(name)
    p = _principled(mat)
    for k, v in want.items():
        p.inputs[k].default_value = v
    mat.diffuse_color = (*want["Base Color"][:3], 1.0)  # viewport only
    mat.use_backface_culling = not double_sided
    return mat


def assign(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.material_index = 0
    return obj


def is_emissive(mat):
    if mat is None or mat.node_tree is None:
        return False
    for n in mat.node_tree.nodes:
        if n.type == "EMISSION":
            return True
        if n.type == "BSDF_PRINCIPLED":
            s = n.inputs["Emission Strength"].default_value
            c = n.inputs["Emission Color"].default_value
            if s > 0 and max(c[:3]) > 0:
                return True
    return False


def world(color, strength=1.0):
    """Uniform world background light (what the open sides of the room see)."""
    w = bpy.context.scene.world
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (*srgb(color), 1.0)
    bg.inputs["Strength"].default_value = float(strength)
    return w


def world_radiance():
    """Linear RGB radiance of the world background (colour x strength)."""
    w = bpy.context.scene.world
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    c = bg.inputs["Color"].default_value
    s = bg.inputs["Strength"].default_value
    return [c[0] * s, c[1] * s, c[2] * s]
