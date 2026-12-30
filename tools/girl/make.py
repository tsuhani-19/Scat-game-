"""Makes one woman for the game: a body with the game's skeleton in glTF, and the guides for her hair."""
import bpy, bmesh, sys, os, glob, json, time, math
import numpy as np
from mathutils import Vector, Matrix
W = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, W)
import girl, hair
from bl_ext.user_default.mpfb.services.targetservice import TargetService
from bl_ext.user_default.mpfb.services.faceservice import FaceService
from bl_ext.user_default.mpfb.services.locationservice import LocationService
from bl_ext.user_default.mpfb.entities.socketobject import _extra_vertex_groups as extra
t0 = time.time(); say = lambda *a: print("##", round(time.time() - t0, 1), *a, flush=True)
who, out = sys.argv[sys.argv.index("--") + 1:][:2]; spec = json.load(open(f"{W}/{who}.json"))
face = dict(girl.FACE); face.update(spec.get("face", {}))
body, arm, parts = girl.build(skin=spec["skin"], clothes=spec["clothes"], face=face, brows=spec["brows"], lashes=spec["lashes"]); say("built", list(parts))
SHAPES = ["eyeBlinkLeft", "eyeBlinkRight", "eyeSquintLeft", "eyeSquintRight", "mouthSmileLeft", "mouthSmileRight", "browInnerUp", "jawOpen", "cheekSquintLeft", "cheekSquintRight", "mouthUpperUpLeft", "mouthUpperUpRight"]
TargetService.bake_targets(body); TargetService.bulk_load_targets(body, [dict(target=s, value=0.0) for s in SHAPES]); FaceService.interpolate_targets(body); say("face shapes", [k.name for k in body.data.shape_keys.key_blocks])
# Only what can be seen: no helpers, and no skin under the clothes.
hide = [m.vertex_group for m in body.modifiers if m.type == "MASK" and m.invert_vertex_group]; say("hidden under", hide)
gi = {g.name: g.index for g in body.vertex_groups}; scalp = set(extra.vertex_group_information["basemesh"]["scalp"])
tag = body.data.attributes.new("_onscalp", "FLOAT", "POINT"); field = np.zeros(len(body.data.vertices)); field[list(scalp)] = 1
ends = np.array([e.vertices[:] for e in body.data.edges]); deg = np.bincount(ends.ravel(), minlength=len(field)).clip(1)
for _ in range(3): near = np.bincount(ends[:, 0], field[ends[:, 1]], len(field)) + np.bincount(ends[:, 1], field[ends[:, 0]], len(field)); field = field * .5 + near / deg * .5
tag.data.foreach_set("value", field.astype("f4"))
bm = bmesh.new(); bm.from_mesh(body.data); dl = bm.verts.layers.deform.active; keep = gi["body"]; gone = [gi[h] for h in hide if h in gi]
bmesh.ops.delete(bm, geom=[v for v in bm.verts if keep not in v[dl] or any(v[dl].get(g, 0) > .5 for g in gone)], context="VERTS"); bm.to_mesh(body.data); bm.free(); say("skin left", len(body.data.vertices))
meshes = [body] + [o for o in parts.values() if o]
# Trousers come joined to a T-shirt, which another top replaces.
for f, o in parts.items():
    if f.split(".")[0] not in spec.get("trousers_only", []): continue
    bm = bmesh.new(); bm.from_mesh(o.data); left = set(bm.verts); drop = []
    while left:
        todo = [left.pop()]; island = list(todo)
        while todo:
            for e in todo.pop().link_edges:
                for v in e.verts:
                    if v in left: left.discard(v); todo.append(v); island.append(v)
        zs = [v.co.z for v in island]; say("island", len(island), round(min(zs), 2), round(max(zs), 2))
        if max(zs) > spec.get("waist", 1.15): drop += island
    bmesh.ops.delete(bm, geom=drop, context="VERTS"); bm.to_mesh(o.data); bm.free()
# Centimetres, and the same height as the others.
top = max(v.co.z for v in body.data.vertices); low = min(v.co.z for o in meshes for v in o.data.vertices); k = spec.get("height", 167) / (top - low); S = Matrix.Scale(k, 4) @ Matrix.Translation((0, 0, -low))
heads = {b.name: S @ (arm.matrix_world @ b.head_local) for b in arm.data.bones}; tails = {b.name: S @ (arm.matrix_world @ b.tail_local) for b in arm.data.bones}
for o in meshes:
    o.data.transform(S @ o.matrix_world, shape_keys=True); 
    for m in list(o.modifiers): o.modifiers.remove(m)
    o.parent = None; o.matrix_world = Matrix(); o.data.update()
# Nor is there any need for arms inside sleeves.
bm = bmesh.new(); bm.from_mesh(body.data); bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < 139 and abs(v.co.x) < 43], context="VERTS"); bm.to_mesh(body.data); bm.free()
# Socks stick out through tight trousers.
for f, o in parts.items():
    if f.startswith("shoes"):
        bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > spec.get("sock", 13)], context="VERTS"); bm.to_mesh(o.data); bm.free()
# The game's own skeleton, in her joints.
def side(s): return "L" if s == "L" else "R"
J = [("Bip01", None, "root"), ("Pelvis", "Bip01", "root"), ("Spine", "Pelvis", "spine04"), ("Spine1", "Spine", "spine03"), ("Spine2", "Spine1", "spine02"), ("Neck", "Spine2", "neck01"), ("Head", "Neck", "head")]
for s in "LR":
    J += [(f"{s}Eye", "Head", f"eye.{s}"), (f"{s}_Clavicle", "Neck", f"clavicle.{s}"), (f"{s}_UpperArm", f"{s}_Clavicle", f"upperarm01.{s}"), (f"{s}_Forearm", f"{s}_UpperArm", f"lowerarm01.{s}"), (f"{s}_Hand", f"{s}_Forearm", f"wrist.{s}"),
          (f"{s}_Thigh", "Pelvis", f"upperleg01.{s}"), (f"{s}_Calf", f"{s}_Thigh", f"lowerleg01.{s}"), (f"{s}_Foot", f"{s}_Calf", f"foot.{s}")]
    for f in range(5):
        for n in range(3): J.append((f"{s}_Finger{f}{n or ''}", f"{s}_Hand" if n == 0 else f"{s}_Finger{f}{n - 1 or ''}", f"finger{f + 1}-{n + 1}.{s}"))
real = lambda n: n if n == "Bip01" else "Bip01_" + n
ad = bpy.data.armatures.new("rig"); rig = bpy.data.objects.new("rig", ad); bpy.context.scene.collection.objects.link(rig); bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode="EDIT")
for n, p, src in J:
    e = ad.edit_bones.new(real(n)); e.head = heads[src]; e.tail = heads[src] + Vector((0, 0, 4)); e.parent = ad.edit_bones[real(p)] if p else None
bpy.ops.object.mode_set(mode="OBJECT")
def owner(g):
    base, _, s = g.partition("."); 
    if g in ("root", "spine05") or base == "pelvis": return "Pelvis"
    if g == "spine04": return "Spine"
    if g == "spine03": return "Spine1"
    if g in ("spine02", "spine01") or base == "breast": return "Spine2"
    if g in ("neck01", "neck02"): return "Neck"
    if base == "eye": return s + "Eye"
    if base in ("clavicle", "shoulder01"): return s + "_Clavicle"
    if base.startswith("upperarm"): return s + "_UpperArm"
    if base.startswith("lowerarm"): return s + "_Forearm"
    if base == "wrist" or base.startswith("metacarpal"): return s + "_Hand"
    if base.startswith("finger"): f, n = base[6:].split("-"); return f"{s}_Finger{int(f) - 1}{int(n) - 1 or ''}"
    if base.startswith("upperleg"): return s + "_Thigh"
    if base.startswith("lowerleg"): return s + "_Calf"
    if base == "foot" or base.startswith("toe"): return s + "_Foot"
    return "Head"
bones = {b.name for b in arm.data.bones}
for o in meshes:
    names = {g.index: g.name for g in o.vertex_groups}; sums = {}
    for v in o.data.vertices:
        for g in v.groups:
            n = names[g.group]
            if n in bones and g.weight > 0: d = sums.setdefault(real(owner(n)), {}); d[v.index] = d.get(v.index, 0) + g.weight
    o.vertex_groups.clear(); bare = set(range(len(o.data.vertices)))
    for n, d in sums.items():
        vg = o.vertex_groups.new(name=n)
        for i, w in d.items(): vg.add([i], min(1, w), "REPLACE"); bare.discard(i)
    if bare: (o.vertex_groups.get("Bip01_Head") or o.vertex_groups.new(name="Bip01_Head")).add(list(bare), 1, "REPLACE")
    m = o.modifiers.new("rig", "ARMATURE"); m.object = rig; o.parent = rig
    say(o.name, len(o.data.vertices), "loose", len(bare), [k.name for k in o.data.shape_keys.key_blocks][1:] if o.data.shape_keys else "")
# Plain materials: the game shades them itself.
def picture(o):
    best = None
    for s in o.material_slots:
        for n in (s.material.node_tree.nodes if s.material and s.material.use_nodes else []):
            if n.type == "TEX_IMAGE" and n.image: yield n.image
def plain(o, name, limit=2048, alpha=False):
    imgs = list(picture(o)); say(name, [(i.name, i.size[:]) for i in imgs]); col = next((i for i in imgs if not any(w in i.name.lower() for w in ("norm", "bump", "_ao", "spec", "rough"))), None); nor = next((i for i in imgs if "norm" in i.name.lower()), None)
    if col and name in spec.get("undyed", []):
        # Without its colour, so the game can dye it.
        px = np.empty(len(col.pixels), "f4"); col.pixels.foreach_get(px); px = px.reshape(-1, 4); g = px[:, :3].mean(1); px[:, :3] = np.clip(g / np.percentile(g, 90) * .92, 0, 1)[:, None]; col.pixels.foreach_set(px.ravel()); col.pack()
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; p = nt.nodes["Principled BSDF"]; p.inputs["Roughness"].default_value = .6
    for i in (col, nor):
        if i and max(i.size) > limit: i.scale(*(int(d * limit / max(i.size)) for d in i.size))
    if col:
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = col; nt.links.new(t.outputs[0], p.inputs["Base Color"])
        if alpha: nt.links.new(t.outputs[1], p.inputs["Alpha"])
    if nor: nor.colorspace_settings.name = "Non-Color"; t = nt.nodes.new("ShaderNodeTexImage"); t.image = nor; q = nt.nodes.new("ShaderNodeNormalMap"); nt.links.new(t.outputs[0], q.inputs[1]); nt.links.new(q.outputs[0], p.inputs["Normal"])
    o.data.materials.clear(); o.data.materials.append(m); o.name = o.data.name = name
face_map = [f for f in glob.glob(girl.asset("skins", spec["skin"], "*.png")) if "diffuse" in f.lower() or "skin" in f.lower()][0]
painted = bpy.data.materials.new("painted"); painted.use_nodes = True; painted.node_tree.nodes.new("ShaderNodeTexImage").image = bpy.data.images.load(face_map); body.data.materials.clear(); body.data.materials.append(painted)
plain(body, "skin")
kinds = {"high-poly.mhclo": "eyes", os.path.basename(spec["brows"]): "brows", os.path.basename(spec["lashes"]): "lashes", "teeth_base.mhclo": "teeth", "tongue01.mhclo": "tongue"}
for f, o in parts.items():
    if o: plain(o, kinds.get(f, f.replace(".mhclo", "")), 1024, kinds.get(f) in ("brows", "lashes", "eyes"))
for o in meshes:
    for p in o.data.polygons: p.use_smooth = True
# Hair: roots all over the scalp, and guides for how it hangs and how it flies.
bm = bmesh.new(); bm.from_mesh(body.data); layer = bm.verts.layers.float.get("_onscalp"); bmesh.ops.triangulate(bm, faces=bm.faces); tri = [f for f in bm.faces if all(v[layer] > .12 for v in f.verts)]; say("scalp faces", len(tri))
P = np.array([[v.co[:] for v in f.verts] for f in tri]); N = np.array([[v.normal[:] for v in f.verts] for f in tri]); F = np.array([[v[layer] for v in f.verts] for f in tri]); area = np.linalg.norm(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), axis=1); rng = np.random.default_rng(7)
def sample(n):
    # Thinner towards the hairline, which wanders a little, as a real one does.
    m = n * 4; i = rng.choice(len(tri), m, p=area / area.sum()); a, b = rng.random(m), rng.random(m); f = a + b > 1; a[f], b[f] = 1 - a[f], 1 - b[f]; w = np.stack([1 - a - b, a, b], 1)[:, :, None]
    on = (F[i][:, :, None] * w).sum((1, 2)); ok = np.nonzero(np.clip((on - .14) / .4, 0, 1) ** 1.5 > rng.random(m))[0][:n]; return (P[i] * w).sum(1)[ok], (N[i] * w).sum(1)[ok]
bm.free(); roots, _ = sample(spec["hair"].get("strands", 14000)); groots, gn = sample(spec["hair"].get("guides", 520)); dg = bpy.context.evaluated_depsgraph_get(); tree = hair.tree(meshes[:1] + [o for f, o in parts.items() if f.split(".")[0] in spec["clothes"]], dg)
c = heads["Bip01_Head"] if "Bip01_Head" in heads else heads["head"]; mid = P.reshape(-1, 3); centre = Vector(((mid[:, 0].min() + mid[:, 0].max()) / 2, (mid[:, 1].min() + mid[:, 1].max()) / 2, float(mid[:, 2].max()) - 9.5)); say("scalp centre", centre, "head bone", c)
h = spec["hair"]; frame = Matrix.Translation(centre) @ Matrix.Scale(100, 4); GR = [Vector(g) for g in groots]; GN = [Vector(n).normalized() for n in gn]
def fly(wind): return hair.grow_cm(GR, GN, centre, tree, Vector(wind), h["length"], part=h.get("part", -1.2), wave=h.get("wave", 1), lift=h.get("lift", 1))
hang, blown = fly((0, 0, 0)), fly((0, 1.35, .35)); say("hair grown", hang.shape)
up = lambda a: np.stack([a[..., 0], a[..., 2], -a[..., 1]], -1).astype("<f4")
with open(f"{out}/{who}.hair", "wb") as f:
    f.write(np.array([len(roots), hang.shape[0], hang.shape[1], 0], "<u4").tobytes()); [f.write((up(a) * 100).round().astype("<i2").tobytes()) for a in (roots, hang, blown)]
# z up inside, as the other models are, under a turned parent.
turn = bpy.data.objects.new("her", None); bpy.context.scene.collection.objects.link(turn); turn.rotation_euler.x = -math.pi / 2; rig.parent = turn
bpy.ops.object.select_all(action="DESELECT")
for o in [turn, rig] + meshes: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=f"{out}/{who}.glb", use_selection=True, export_yup=False, export_animations=False, export_morph=True, export_morph_normal=False, export_image_format="WEBP", export_image_quality=88, export_skins=True, export_influence_nb=4, export_attributes=True, export_def_bones=False)
say("done", os.path.getsize(f"{out}/{who}.glb"))
