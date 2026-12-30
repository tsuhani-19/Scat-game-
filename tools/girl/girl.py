"""Builds one of the two women for the posters: body, face, skin and clothes."""
import bpy, os, sys, math, importlib
from mathutils import Vector
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
from bl_ext.user_default.mpfb.services.locationservice import LocationService
from bl_ext.user_default.mpfb.services.faceservice import FaceService
DATA = LocationService.get_user_data()
def asset(*p): return os.path.join(DATA, *p)

FACE = {
  # A soft oval face, large eyes, a small straight nose and full lips.
  "head/head-oval": .55, "head/head-age-decr": .25, "head/head-fat-decr": .1, "head/head-scale-horiz-decr": .15,
  "chin/chin-triangle": .35, "chin/chin-width-decr": .25, "chin/chin-height-decr": .15, "chin/chin-prominent-incr": .1, "chin/chin-jaw-drop-decr": .1,
  "cheek/l-cheek-bones-incr": .35, "cheek/r-cheek-bones-incr": .35, "cheek/l-cheek-volume-incr": .15, "cheek/r-cheek-volume-incr": .15,
  "eyes/l-eye-scale-incr": .42, "eyes/r-eye-scale-incr": .42, "eyes/l-eye-corner2-up": .3, "eyes/r-eye-corner2-up": .3,
  "eyes/l-eye-height2-incr": .15, "eyes/r-eye-height2-incr": .15, "eyes/l-eye-bag-decr": .5, "eyes/r-eye-bag-decr": .5,
  "eyebrows/eyebrows-angle-up": .15, "eyebrows/eyebrows-trans-up": .1,
  "nose/nose-scale-horiz-decr": .35, "nose/nose-width3-decr": .35, "nose/nose-scale-vert-decr": .15, "nose/nose-point-width-decr": .35, "nose/nose-flaring-decr": .3, "nose/nose-width2-decr": .2,
  "mouth/mouth-upperlip-volume-incr": .35, "mouth/mouth-lowerlip-volume-incr": .35, "mouth/mouth-cupidsbow-incr": .3, "mouth/mouth-angles-up": .35,
  "mouth/mouth-upperlip-height-incr": .2, "mouth/mouth-lowerlip-height-incr": .2, "mouth/mouth-scale-horiz-incr": .1, "mouth/mouth-laugh-lines-out": .2,
  "forehead/forehead-scale-vert-decr": .55,
  "neck/neck-scale-horiz-decr": .3, "neck/neck-scale-depth-decr": .2,
}
def build(skin="toigo_light_skin_with_natural_makeup", clothes=("female_casualsuit01", "shoes05"), hair=None, face=FACE, brows="eyebrows/eyebrow010/eyebrow010.mhclo", lashes="eyelashes/eyelashes02/eyelashes02.mhclo", rig=True):
    bpy.ops.wm.read_homefile(use_empty=True)
    macro = TargetService.get_default_macro_info_dict()
    macro.update(gender=0.0, age=0.5, muscle=0.52, weight=0.4, proportions=0.9, height=0.55, cupsize=0.4, firmness=0.6)
    macro["race"] = dict(asian=0.18, caucasian=0.77, african=0.05)
    body = HumanService.create_human(macro_detail_dict=macro)
    root = LocationService.get_mpfb_data("targets")
    for name, weight in face.items():
        path = os.path.join(root, name + ".target.gz")
        if not os.path.exists(path): print("NO TARGET", name); continue
        TargetService.load_target(body, path, weight=weight)
    arm = HumanService.add_builtin_rig(body, "default") if rig else None
    HumanService.set_character_skin(asset("skins", skin, skin + ".mhmat"), body, skin_type="ENHANCED_SSS")
    parts = {}
    def add(path, kind, sub=1):
        full = asset(path)
        if not os.path.exists(full): print("NO ASSET", path); return
        parts[os.path.basename(path)] = HumanService.add_mhclo_asset(full, body, asset_type=kind, subdiv_levels=sub)
    add("eyes/high-poly/high-poly.mhclo", "Eyes"); add(brows, "Eyebrows"); add(lashes, "Eyelashes"); add("teeth/teeth_base/teeth_base.mhclo", "Teeth"); add("tongue/tongue01/tongue01.mhclo", "Tongue")
    for c in clothes: add(f"clothes/{c}/{c}.mhclo", "Clothes")
    if hair: add(f"hair/{hair}/{hair}.mhclo", "Hair")
    return body, arm, parts
