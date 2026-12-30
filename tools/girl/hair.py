"""Long loose hair, strand by strand: guides are grown over the head and into the wind, and thousands of hairs follow them."""
import bpy, math
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

def tree(objects, dg):
    vs, fs = [], []
    for o in objects:
        e = o.evaluated_get(dg); me = e.to_mesh(); base = len(vs); m = e.matrix_world
        vs += [m @ v.co for v in me.vertices]; fs += [[base + i for i in p.vertices] for p in me.polygons]; e.to_mesh_clear()
    return BVHTree.FromPolygons(vs, fs)

def grow_cm(roots, normals, centre, bvh, wind, length, seed=1, steps=30, part=-1.2, lift=1.0, wave=1.0):
    """The same in centimetres round the middle of the head: x to her left, -y the way she faces, z up."""
    rng = np.random.default_rng(seed); out = []; windy = min(1, wind.length)
    for r, n in zip(roots, normals):
        p = r + n * .1; q = r - centre; side = 1 if q.x > part + rng.normal(0, .25) else -1; L = length * rng.uniform(.86, 1.04); ds = L / steps; pts = [p.copy()]
        front = max(0, min(1, (-q.y - 1) / 6)); low = max(0, min(1, (2 - q.z) / 6))
        d = (Vector((side * (.6 + .5 * front), .8 - .55 * front, .22)) + n * .3 * lift).normalized()
        ph, ph2, amp, turn = rng.uniform(0, 6.28), rng.uniform(0, 6.28), rng.uniform(.6, 1.3), rng.uniform(12, 17); gust = Vector(rng.normal(0, .2, 3)) * windy
        for i in range(steps):
            t = i / steps; h = p - centre; hit = bvh.find_nearest(p); dist = (p - hit[0]).length if hit[0] else 9; free = min(1, max(0, (dist - 1.2) / 3.5))
            # Over the crown it is combed away from the parting and back; past the ear it is let go.
            comb = Vector((side * .5, .62 + .3 * windy, -.55 if h.z > 0 else -1.0)).normalized(); loose = wind * (.55 + .75 * t) + gust + Vector((0, 0, -.8 + .25 * windy))
            target = (comb * (1 - free * .85) + loose * (free * .9)).normalized()
            w = Vector((math.cos(turn * t + ph), math.sin(turn * t + ph2), .6 * math.sin(turn * t + ph))) * (.34 * wave * amp * min(1, max(0, t - .12) * 3))
            d = (d * .66 + target * .34 + w * .34).normalized(); p = p + d * ds; hit = bvh.find_nearest(p)
            if hit[0]:
                gap = .2 + min(1, i / 6) * .8 * lift * (1 if h.z > -4 else .5); depth = (p - hit[0]).dot(hit[1])
                if depth < gap and (p - hit[0]).length < 6: p = p + hit[1] * (gap - depth) * .8
            pts.append(p.copy())
        out.append(pts)
    return np.array([[tuple(p) for p in s] for s in out])
