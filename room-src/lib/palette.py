"""Shared paints (colour + finish) ported from the approved greybox palette, plus the
emissive / glass / special materials. Paints become vertex colours on the shared finish
materials (lib/geo.py), so using many of them costs nothing at runtime.

    from lib.palette import P, mat
    b.box(P.walnut, ...)
    screen = mat.screen("monitor")
"""
from __future__ import annotations

from types import SimpleNamespace

import bpy

from . import materials as M
from .geo import paint

P = SimpleNamespace(
    # look pass 3: night navy desaturated ~30 % toward slate (the review's "too much blue"), a touch
    # lighter in albedo (0.045) so the walls read as navy paint in shadow under much less fill light
    plaster=paint("#80684a", "matte"),
    ceiling=paint("#e4ded2", "matte"),
    skirting=paint("#9c8d72", "matte"),
    walnut=paint("#5e3b23", "satin"),
    walnut_mid=paint("#6e4529", "satin"),
    walnut_dark=paint("#432a1a", "satin"),
    frame=paint("#4f321f", "satin"),
    steel=paint("#1b1b1d", "metal"),
    # look pass 5: the desk frame is powder-coated steel, i.e. paint, not bare metal. As a 0.55
    # metal it mirrored the reflection panorama's lamp-lit ceiling as a gold band down every leg
    # and rail (review defect 5), and at #1b1b1d it sat at L 1 in both light states
    powder=paint("#2a2a2d", "satin"),
    chrome=paint("#b9b9b9", "chrome"),
    brass=paint("#b08a48", "metal"),
    alu=paint("#9a9a98", "metal"),
    # look pass 3: paper at about 0.75 albedo, not white (the certificate and the CV out-shone the
    # lamp pool); the site token stays #f4ecd8, this is the paper it is printed on
    cream=paint("#e7dfcc", "matte"),
    paper=paint("#e5dcc6", "matte"),
    ink=paint("#55524c", "matte"),
    ember=paint("#e8763f", "satin"),
    note_y=paint("#e6d488", "matte"),
    linen=paint("#d9cba9", "fabric"),
    black=paint("#151517", "satin"),
    black_matte=paint("#18181a", "matte"),
    grey=paint("#3c3c40", "satin"),
    lightgrey=paint("#8d8c88", "satin"),
    fabric=paint("#2a2826", "fabric"),
    chair=paint("#3a3532", "fabric"),
    # gate A change 6: rust-ember hoodie so the chair carries warmth; look pass 3: deeper and less
    # chromatic (it was the most saturated mass in the frame)
    hoodie=paint("#7a3420", "fabric"),
    hoodie_dark=paint("#5c2617", "fabric"),
    shade=paint("#c27026", "gloss"),
    shade_inner=paint("#f1e2c4", "matte"),
    helmet=paint("#7b2f1f", "gloss"),
    strap=paint("#e6e2d8", "matte"),
    perf=paint("#b8743a", "satin"),
    pcb_g=paint("#2d5a35", "satin"),
    pcb_b=paint("#1f4f8a", "satin"),
    pcb_k=paint("#202224", "satin"),
    eeg=paint("#2a46a6", "gloss"),
    white=paint("#dbdad5", "satin"),          # look pass 3: 0.70 albedo (white plastic clipped under the lamp)
    terracotta=paint("#a65a3c", "matte"),
    leaf=paint("#3d5a2a", "satin"),
    leaf2=paint("#55763a", "satin"),
    soil=paint("#24190f", "matte"),
    coffee=paint("#22120a", "gloss"),
    ceramic=paint("#ebe0c8", "gloss"),
    stain=paint("#3c2416", "matte"),
    cork=paint("#a67c55", "matte"),
    ball=paint("#b4552a", "matte"),
    dogbed=paint("#7a6c5c", "fabric"),
    dogbed_in=paint("#a39380", "fabric"),
    lead=paint("#9b3b28", "satin"),
    kraft=paint("#9a7650", "matte"),
    masonite=paint("#7c5636", "satin"),
    red=paint("#b4332a", "gloss"),
    bnc=paint("#c8c8c8", "chrome"),
    lcd_off=paint("#18261f", "gloss"),
    media=paint("#d77a86", "gloss"),
    rubber=paint("#121213", "matte"),
)

LEGO = {k: paint(v, "gloss") for k, v in dict(
    red="#a8352c", yellow="#d4a33c", blue="#2c4f8a", white="#e6e3dc", grey="#7c7e80",
    dkgrey="#4a4c4f", tan="#c9b089", green="#5c7a46").items()}

BOOKS = [paint(c, "satin") for c in
         ["#6b2b25", "#2f4a3a", "#d8cdb3", "#a8742f", "#1f1e1c", "#b8573a", "#7a6a55",
          "#4d3a5a", "#c9b48a", "#355a6a", "#8a2f2f", "#e2d6bc", "#5a4632", "#9c8a5a"]]

PHOTOS = [paint(c, "gloss") for c in
          ["#a88a6a", "#6a7a5a", "#c9a27a", "#8a6a5a", "#b9a58c", "#5d6e7a", "#c7b08e", "#7c5b45"]]

# Screen emission for the bake = the browser's screen: mean linear colour of the live canvas
# (measured headless: .work/build/verify.mjs) x the module's intensity. (hex at max channel 1,
# strength = intensity x that max), so their glow on the desk matches what the page draws.
# Look pass 3 (.work/look3/screens.mjs): the laptop is a dark TeerBench theme at 0.35, the TV a
# dim liminal corridor at 0.3 (its spill on the cabinet is this colour, nothing else).
SCREENS = {
    "monitor": ("#adf2ff", 1.05 * 0.0165),
    "laptop": ("#b0cfff", 0.35 * 0.0225),
    "wall_screen": ("#bbd4ff", 1.00 * 0.0538),
    "phone": ("#b4cfff", 1.00 * 0.0523),
    "tv": ("#fff2be", 0.30 * 0.0571),
    "timer_lcd": ("#ceff32", 1.00 * 0.4732),
}


class _Mats:
    """Lazily created special materials (one bpy material each)."""

    def screen(self, sid):
        color, strength = SCREENS[sid]
        return M.material(f"screen_{sid}", "#000000", roughness=0.4, emission=color, strength=strength)

    def led(self, name, color, strength=8.0, sample=False):
        m = M.material(f"led_{name}", "#000000", roughness=0.3, emission=color, strength=strength)
        if not sample:
            try:
                m.cycles.emission_sampling = "NONE"
            except (AttributeError, TypeError):
                pass
        return m

    def led_off(self, name, color="#3a0a06"):
        """A live LED exported unlit (the engine lights it)."""
        return M.material(f"ledoff_{name}", color, roughness=0.25)

    def glass(self, name="glass", tint="#f2f4f4", roughness=0.03):
        """Clear glass/acrylic. IOR 1 (no bending: renders and bakes make glass invisible to
        transmission rays, so a refracting surface would bend the view only once and shift the
        sky behind it) with a clear coat for the reflections."""
        m = M.material(name, tint, roughness=roughness, transmission=1.0)
        p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        p.inputs["IOR"].default_value = 1.0
        for k, v in (("Coat Weight", 1.0), ("Coat Roughness", roughness), ("Coat IOR", 1.5)):
            if k in p.inputs:
                p.inputs[k].default_value = v
        return m

    def bulb(self, strength=30.0):
        m = M.material("lamp_bulb", "#000000", roughness=0.3, emission=M.kelvin(2400), strength=strength)
        try:
            m.cycles.emission_sampling = "NONE"
        except (AttributeError, TypeError):
            pass
        return m


mat = _Mats()


def plain(name, color, roughness=0.6, metallic=0.0):
    """A non-vertex-colour material (for big surfaces that get a baked base-colour texture)."""
    return M.material(name, color, roughness=roughness, metallic=metallic)


__all__ = ["P", "LEGO", "BOOKS", "PHOTOS", "SCREENS", "mat", "plain", "bpy"]
