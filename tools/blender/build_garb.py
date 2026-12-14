# Steel Duel: worn garments for the sculpted fighter body, built from nothing in headless Blender. Original designs,
# no imported assets.
#
#   ~/.local/bin/blender -b --python tools/blender/build_garb.py -- web/models/garb.glb [preview.png]
#
# Four cosmetic kits, one per fighting archetype (web/garb.js picks one from the loadout; the sim never sees them):
#   knight   a heavy tabard (front and back panels over the cuirass, hem band and chevron), a riveted mail skirt
#   robe     a sorcerer's long robe: fitted body, a skirt with a front slit and side slits, bell sleeves, a rolled cowl
#   duelist  short leather tabs at the hip, a back cape, a baldric across the chest, laced bracers
#   brute    a ragged fur mantle on the shoulders, crossed leather harness, a loincloth front and back, hide wraps
# Every kit also gets a belt with a buckle and a pouch.
#
# How: the body (web/models/fighter.glb) is imported only as a ray target. Each garment is a parametric grid laid
# on that body: cast from the body's axis outward (or from in front / behind for flat panels) to find the skin,
# then pushed off it, flared, folded and frayed. Below the belt cloth hangs: a panel takes the outermost surface
# anywhere above it, so it falls straight past the thigh instead of wrapping it. Solidify gives real thickness.
# Ambient occlusion against body + garment (ray cast), dirt toward the hem, and wear noise are baked into the
# vertex colour, so folds and the skin side darken. No skin weights here: web/garb.js copies them from the
# nearest body vertex, and blends hanging cloth toward the hips (see the _hang / _hips suffix on object names).
#
# Coordinates in this file are three.js / sim space: metres, Y up, the fighter faces +Z, the sim's "R" side is +X.
# They are written to Blender as (x, -z, y), and the glTF exporter's +Y-up turns them back.
import bpy, bmesh, sys, math, random
from mathutils import Vector
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index('--') + 1:]
OUT = args[0]
PREVIEW = args[1] if len(args) > 1 and not args[1].startswith('--') else None
BODY = __file__.rsplit('/tools/', 1)[0] + '/web/models/fighter.glb'
bpy.ops.wm.read_factory_settings(use_empty=True)

B = lambda p: Vector((p[0], -p[2], p[1]))            # three -> blender
T = lambda v: (v.x, v.z, -v.y)                       # blender -> three
REST = {
    'shoulderL': (-.205, 1.43, 0), 'elbowL': (-.38, 1.18, .014), 'handL': (-.54, .945, .055),
    'shoulderR': (.205, 1.43, 0), 'elbowR': (.38, 1.18, .014), 'handR': (.54, .945, .055),
}
rnd = random.Random(1211)
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(min(1, max(0, (x - a) / (b - a))))
lerp = lambda a, b, t: a + (b - a) * t

def material(name, col, metal, rough):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = col; b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rough
    m.diffuse_color = col
    return m
MATS = {k: material(k, *v) for k, v in {
    'cloth': ((.55, .12, .09, 1), 0, .95), 'trim': ((.7, .58, .32, 1), 0, .85), 'leather': ((.22, .14, .08, 1), 0, .75),
    'mail': ((.32, .33, .34, 1), 1, .55), 'fur': ((.24, .18, .12, 1), 0, 1), 'metal': ((.55, .45, .25, 1), 1, .4),
    'rope': ((.5, .42, .3, 1), 0, .95)}.items()}

# ---------------------------------------------------------------- the body, as a ray target only
bpy.ops.import_scene.gltf(filepath=BODY)
body = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
dg = bpy.context.evaluated_depsgraph_get(); ev = body.evaluated_get(dg); me = ev.to_mesh()
BV = [body.matrix_world @ v.co for v in me.vertices]
BODY_BVH = BVHTree.FromPolygons(BV, [tuple(p.vertices) for p in me.polygons])
BODY_TRIS = (BV, [tuple(p.vertices) for p in me.polygons])
ev.to_mesh_clear()
for o in list(bpy.context.scene.objects): bpy.data.objects.remove(o, do_unlink=True)

def cast(o, d, far=1.5):
    r = BODY_BVH.ray_cast(B(o), B(d).normalized(), far)
    return None if r[0] is None else r[3]

def radial(y, th, cx=0.0, cz=0.0):
    """distance from the body's axis to its skin at height y, angle th (0 = front, +pi/2 = the R side, +X)"""
    d = (math.sin(th), 0, math.cos(th))
    return cast((cx, y, cz), d) or 0.12

def outer(y, th, start=0.34):
    """the outermost surface at height y along angle th, cast inward from outside (misses -> 0)"""
    d = (math.sin(th), 0, math.cos(th)); h = cast((d[0] * start, y, d[2] * start), (-d[0], 0, -d[2]))
    return 0.0 if h is None else start - h

def front(x, y, s=1):
    """the frontmost (s=1) or backmost (s=-1) body z at (x, y); None between the legs"""
    h = cast((x, y, s * 0.5), (0, 0, -s)); return None if h is None else s * (0.5 - h)

def envelope(fn, y, top, step=0.02):
    """largest fn over [y, top]: cloth hangs past whatever bulges above it"""
    best, yy = fn(y), y
    while yy < top: yy += step; best = max(best, fn(min(yy, top)))
    return best

# ---------------------------------------------------------------- mesh helpers
def grid(name, cols, rows, fn, mat, wrap=False, skip=None, thick=0.004, uvs=(1, 1), mats2=None):
    """fn(u, v) -> three point; v=0 is the top row. mats2(i, j) -> material name for a cell (default mat)"""
    bm = bmesh.new()
    nu = cols if wrap else cols + 1
    G = [[bm.verts.new(B(fn(i / cols, j / rows))) for i in range(nu)] for j in range(rows + 1)]
    uv = bm.loops.layers.uv.new('UVMap')
    names = [mat] + ([] if not mats2 else sorted({m for m in MATS if m != mat}))
    for j in range(rows):
        for i in range(cols):
            if skip and skip(i, j): continue
            i2 = (i + 1) % cols if wrap else i + 1
            f = bm.faces.new((G[j][i], G[j][i2], G[j + 1][i2], G[j + 1][i]))
            if mats2: f.material_index = names.index(mats2(i, j) or mat)
            for l, (a, b) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                l[uv].uv = (a / cols * uvs[0], 1 - b / rows * uvs[1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-7)
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bm.normal_update()
    return obj(name, bm, names, thick)

def obj(name, bm, names, thick):
    # outward on balance: away from the body's vertical axis
    s = sum(f.normal.dot(Vector((f.calc_center_median().x, f.calc_center_median().y, 0))) for f in bm.faces)
    if s < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    m = bpy.data.meshes.new(name); bm.to_mesh(m); bm.free()
    for n in names: m.materials.append(MATS[n])
    ob = bpy.data.objects.new(name, m); bpy.context.scene.collection.objects.link(ob)
    if thick:
        so = ob.modifiers.new('solid', 'SOLIDIFY'); so.thickness = thick; so.offset = -1; so.use_rim = True; so.use_even_offset = True
    return ob

def tube(name, path, radius, mat, seg=14, rings=None, thick=0.0, cap=False):
    """a tube along path(t) (three points), radius(t, a) for angle a around it"""
    rings = rings or 24
    bm = bmesh.new(); prev = None; rows = []
    for j in range(rings + 1):
        t = j / rings; p = Vector(path(t)); q = Vector(path(min(1, t + 0.01))) - Vector(path(max(0, t - 0.01)))
        q.normalize(); up = Vector((0, 1, 0)) if abs(q.y) < 0.9 else Vector((1, 0, 0))
        a = q.cross(up).normalized(); b = q.cross(a).normalized()
        row = []
        for i in range(seg):
            ang = i / seg * math.tau; r = radius(t, ang)
            row.append(bm.verts.new(B(p + (a * math.cos(ang) + b * math.sin(ang)) * r)))
        rows.append(row)
    uv = bm.loops.layers.uv.new('UVMap')
    for j in range(rings):
        for i in range(seg):
            i2 = (i + 1) % seg
            f = bm.faces.new((rows[j][i], rows[j][i2], rows[j + 1][i2], rows[j + 1][i]))
            for l, (x, y) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))): l[uv].uv = (x / seg, y / rings)
    if cap:
        for row in (rows[0], rows[-1]): bm.faces.new(row)
    bm.normal_update()
    m = bpy.data.meshes.new(name); bm.to_mesh(m); bm.free(); m.materials.append(MATS[mat])
    ob = bpy.data.objects.new(name, m); bpy.context.scene.collection.objects.link(ob)
    if thick: so = ob.modifiers.new('solid', 'SOLIDIFY'); so.thickness = thick; so.offset = -1; so.use_rim = True
    return ob

def blob(name, at, size, mat, rot=(0, 0, 0)):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=7, radius=1)
    for v in bm.verts: v.co = Vector((v.co.x * size[0], -v.co.z * size[2], v.co.y * size[1]))
    bmesh.ops.rotate(bm, verts=bm.verts, cent=Vector(), matrix=__import__('mathutils').Euler((-rot[0], rot[2], rot[1])).to_matrix())
    bmesh.ops.translate(bm, verts=bm.verts, vec=B(at))
    m = bpy.data.meshes.new(name); bm.to_mesh(m); bm.free(); m.materials.append(MATS[mat])
    ob = bpy.data.objects.new(name, m); bpy.context.scene.collection.objects.link(ob); return ob

def box(name, at, size, mat, yaw=0.0):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts: v.co = Vector((v.co.x * size[0], v.co.y * size[2], v.co.z * size[1]))
    bmesh.ops.rotate(bm, verts=bm.verts, cent=Vector(), matrix=__import__('mathutils').Matrix.Rotation(yaw, 3, 'Z'))
    bmesh.ops.translate(bm, verts=bm.verts, vec=B(at))
    bmesh.ops.bevel(bm, geom=bm.edges, offset=min(size) * 0.18, segments=2, affect='EDGES')
    m = bpy.data.meshes.new(name); bm.to_mesh(m); bm.free(); m.materials.append(MATS[mat])
    ob = bpy.data.objects.new(name, m); bpy.context.scene.collection.objects.link(ob); return ob

def fold(x, y, amp, n=7.0, seed=0.0):
    """vertical folds: a few soft ridges whose depth grows toward the hem"""
    return amp * (0.6 * math.sin(x * n * math.tau + seed) + 0.4 * math.sin(x * n * 2.3 * math.tau + 1.7 + seed))

def blur(F, passes=2, wrap=False):
    """3x3 box blur of a grid of numbers (rows of columns); wrap joins the first and last column"""
    R, C = len(F), len(F[0])
    for _ in range(passes):
        G = [[0.0] * C for _ in range(R)]
        for j in range(R):
            for i in range(C):
                t = n = 0
                for dj in (-1, 0, 1):
                    jj = j + dj
                    if not 0 <= jj < R: continue
                    for di in (-1, 0, 1):
                        ii = (i + di) % C if wrap else i + di
                        if not 0 <= ii < C: continue
                        t += F[jj][ii]; n += 1
                G[j][i] = t / n
        F = G
    return F

def fill_rows(F):
    """a missed cast (None) takes the nearest hit toward the middle of its row"""
    for row in F:
        C = len(row); mid = C // 2
        for i in list(range(mid, C)) + list(range(mid, -1, -1)):
            if row[i] is None:
                k = i - 1 if i > mid else i + 1
                row[i] = row[k] if 0 <= k < C and row[k] is not None else 0.09
    return F

# ---------------------------------------------------------------- shared pieces
def belt(kit, y=0.975, h=0.042, off=0.034, front_off=None, wide=1.0):
    h *= wide
    def ring(u, v):
        th = u * math.tau; yy = y + h / 2 - v * h
        o = off if front_off is None else lerp(off, front_off, abs(math.cos(th)) ** 2)
        r = radial(yy, th) + o
        return (math.sin(th) * r, yy, math.cos(th) * r)
    parts = [grid(f'garb_{kit}_belt', 48, 2, ring, 'leather', wrap=True, thick=0.006)]
    fz = radial(y, 0) + (off if front_off is None else front_off) + 0.006
    parts.append(box(f'garb_{kit}_buckle', (0, y, fz), (0.05 * wide, h * 1.25, 0.008), 'metal'))
    # a pouch on the left hip
    th = -1.05; r = radial(y - 0.05, th) + off + 0.022
    parts.append(box(f'garb_{kit}_pouch', (math.sin(th) * r, y - 0.055, math.cos(th) * r), (0.075, 0.085, 0.035), 'leather', yaw=th))
    return parts

def bracers(kit, mat, t0=0.55, t1=0.93, off=0.012, lace=True):
    out = []
    for s in 'LR':
        e, h = Vector(REST['elbow' + s]), Vector(REST['hand' + s])
        path = lambda t, e=e, h=h: e.lerp(h, lerp(t0, t1, t))
        def rad(t, a, e=e, h=h):
            p = e.lerp(h, lerp(t0, t1, t)); d = (h - e).normalized()
            return 0.034 + 0.008 * (1 - t) + off + 0.004 * math.sin(a * 6) * (1 if lace else 0)
        out.append(tube(f'garb_{kit}_bracer{s}', path, rad, mat, seg=16, rings=10, thick=0.004))
    return out

def strap(name, pts, width, off, mat, s=1, thick=0.004):
    """a flat strap following the torso front (s=1) or back (s=-1) along a polyline of (x, y)"""
    def fn(u, v):
        k = u * (len(pts) - 1); i = min(len(pts) - 2, int(k)); f = k - i
        x = lerp(pts[i][0], pts[i + 1][0], f); y = lerp(pts[i][1], pts[i + 1][1], f)
        dx, dy = pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]; L = math.hypot(dx, dy) or 1
        nx, ny = -dy / L, dx / L; w = (v - 0.5) * width
        x += nx * w; y += ny * w
        z = front(x, y, s); z = (z if z is not None else s * 0.1) + s * off
        return (x, y, z)
    return grid(name, 40, 2, fn, mat, thick=thick)

# ---------------------------------------------------------------- knight: tabard over the plate, mail skirt
def knight():
    parts = []
    for s, side in ((1, 'front'), (-1, 'back')):
        top, hem = 1.47, 0.50
        def half(y):   # panel half-width: shoulder, waist, a flare to the hem
            return 0.150 if y > 0.98 else lerp(0.150, 0.192, smooth(0.98, hem, y))
        cols, rows = 24, 64
        def xy(u, v, s=s):   # v: top -> hem; the neck is scooped out of the top edge
            x0 = (u - 0.5) * 2
            yt = top - (0.065 if s > 0 else 0.03) * max(0, 1 - (x0 * 0.150 / 0.085) ** 2)
            y = lerp(yt, hem, v); return x0 * half(y), y
        P = [[xy(i / cols, j / rows) for i in range(cols + 1)] for j in range(rows + 1)]
        Z = [[(lambda z: None if z is None else z * s)(front(*P[j][i], s)) for i in range(cols + 1)] for j in range(rows + 1)]
        Z = fill_rows(Z)
        # cloth bridges hollows: each point takes the most prominent surface a few columns either side, then blurs
        Z = [[max(row[max(0, i - 3):i + 4]) for i in range(len(row))] for row in Z]
        Z = blur(Z, 3)
        for j in range(1, rows + 1):   # below the belt it hangs past whatever bulges above it
            if P[j][0][1] < 0.99: Z[j] = [max(a, b) for a, b in zip(Z[j], Z[j - 1])]
        Z = blur(Z, 1)
        def panel(u, v, s=s, P=P, Z=Z):
            i, j = round(u * cols), round(v * rows); x, y = P[j][i]
            z = Z[j][i] + 0.05 + 0.03 * smooth(0.95, hem, y)                        # sits over the cuirass, swings out below
            z += fold(u, y, 0.012 * smooth(0.95, hem, y), 3.2, s)                     # folds deepen toward the hem
            if v > 0.985: y += 0.012 * math.sin(u * 61.0 + s) * math.sin(u * 23.0)    # a worn, uneven hem
            return (x, y, s * z)
        def mat2(i, j, cols=24, rows=64):
            v = (j + 0.5) / rows; u = (i + 0.5) / cols
            if v > 0.93: return 'trim'                                                # hem band
            if s > 0 and 0.08 < v < 0.36:                                            # a chevron on the breast
                yy = 0.12 + abs(u - 0.5) * 0.42
                if abs(v - yy) < 0.032 and abs(u - 0.5) < 0.42: return 'trim'
            if abs(u - 0.5) > 0.47: return 'trim'                                     # edge binding
            return None
        parts.append(grid(f'garb_knight_tabard{side}_hang', 24, 64, panel, 'cloth', mats2=mat2, thick=0.0035))
    # mail skirt under the tabard, split left and right so each half can follow its thigh
    for side, a0, a1 in (('R', 0.14, math.pi - 0.14), ('L', -math.pi + 0.14, -0.14)):
        def mail(u, v, a0=a0, a1=a1):
            th = lerp(a0, a1, u); y = lerp(1.0, 0.64, v)
            r = envelope(lambda yy: outer(yy, th), y, 1.0) + 0.028 + 0.018 * smooth(0.95, 0.64, y)
            if v > 0.98: y += 0.006 * math.sin(u * 90)
            return (math.sin(th) * r, y, math.cos(th) * r)
        parts.append(grid(f'garb_knight_mail{side}_hang', 30, 22, mail, 'mail', thick=0.004))
    parts += belt('knight', off=0.034, front_off=0.064)
    return parts

# ---------------------------------------------------------------- sorcerer: long robe, bell sleeves, cowl
def robe():
    parts = []
    cap = {}
    def body_r(y, th):
        r = radial(y, th)
        if y > 1.3:   # above the armpit the side cast runs up the arm: hold the chest's width there
            k = round(th, 2); cap.setdefault(k, radial(1.28, th) * 1.12); r = min(r, cap[k])
        return r
    RF = blur([[body_r(lerp(1.49, 0.99, j / 26), i / 64 * math.tau) for i in range(64)] for j in range(27)], 4, wrap=True)
    def top(u, v):
        th = u * math.tau; y = lerp(1.49, 0.99, v)
        r = RF[round(v * 26)][round(u * 64) % 64] + 0.036 + fold(u, y, 0.004, 9)
        return (math.sin(th) * r, y, math.cos(th) * r)
    parts.append(grid('garb_robe_body', 64, 26, top, 'cloth', wrap=True, thick=0.004))
    ang = lambda a, b: abs(math.atan2(math.sin(a - b), math.cos(a - b)))
    def skip(i, j, cols=64, rows=48):   # a front slit that opens toward the hem, and side slits below the knee
        th = ((i + 0.5) / cols) * math.tau; y = lerp(0.99, 0.10, (j + 0.5) / rows)
        if y < 0.74 and ang(th, 0) < 0.03 + 0.09 * smooth(0.74, 0.3, y): return True
        return y < 0.55 and min(ang(th, math.pi / 2), ang(th, -math.pi / 2)) < 0.03
    def skirt(u, v):
        th = u * math.tau; y = lerp(0.99, 0.10, v)
        r = envelope(lambda yy: outer(yy, th, 0.36), y, 0.99) + 0.032 + 0.07 * smooth(0.95, 0.10, y) ** 1.3
        r += fold(u, y, 0.016 * smooth(0.95, 0.2, y), 8)
        if v > 0.985: y += 0.01 * math.sin(u * 150) * math.sin(u * 37)
        return (math.sin(th) * r, y, math.cos(th) * r)
    def mat2(i, j, cols=64, rows=48):
        return 'trim' if (j + 0.5) / rows > 0.95 else None
    parts.append(grid('garb_robe_skirt_hang', 64, 48, skirt, 'cloth', wrap=True, skip=skip, mats2=mat2, thick=0.004))
    for s in 'LR':
        sh, e, h = Vector(REST['shoulder' + s]), Vector(REST['elbow' + s]), Vector(REST['hand' + s])
        def path(t, sh=sh, e=e, h=h):
            p = sh.lerp(e, t / 0.5) if t < 0.5 else e.lerp(h, (t - 0.5) / 0.5 * 0.86)
            return p - Vector((0, 0.03 * smooth(0.6, 1, t), 0))        # the bell hangs
        def rad(t, a):
            base = lerp(0.068, 0.05, t) + 0.016
            return base + 0.05 * smooth(0.55, 1, t) ** 1.6 * (1 + 0.35 * math.sin(a)) + 0.003 * math.sin(a * 7)
        parts.append(tube(f'garb_robe_sleeve{s}', path, rad, 'cloth', seg=20, rings=26, thick=0.003))
    # a rolled cowl round the neck and shoulders
    def cowl(t, a):
        return 0.03 + 0.006 * math.sin(t * math.tau * 9)
    def cowl_path(t):
        th = t * math.tau; rx, rz = 0.155, 0.125
        return (math.sin(th) * rx, 1.475 + 0.02 * math.cos(th) - 0.01, math.cos(th) * rz - 0.005)
    parts.append(tube('garb_robe_cowl', cowl_path, cowl, 'cloth', seg=12, rings=48))
    # a cord belt with a hanging knot
    def cord(t):
        th = t * math.tau; r = radial(0.985, th) + 0.05
        return (math.sin(th) * r, 0.985, math.cos(th) * r)
    parts.append(tube('garb_robe_cord', cord, lambda t, a: 0.011, 'rope', seg=8, rings=64))
    for k, x in enumerate((-0.03, 0.025)):
        z = radial(0.985, 0) + 0.055
        parts.append(tube(f'garb_robe_cordend{k}_hang', lambda t, x=x, z=z: (x + 0.01 * math.sin(t * 3), 0.985 - t * 0.3, z + 0.01 * t),
                          lambda t, a: 0.01 + 0.006 * smooth(0.85, 1, t), 'rope', seg=8, rings=10, cap=True))
    return parts

# ---------------------------------------------------------------- duelist: leather tabs, back cape, baldric, bracers
def duelist():
    parts = []
    n = 10
    for k in range(n):
        a0 = (k / n) * math.tau + 0.05; a1 = ((k + 1) / n) * math.tau - 0.05
        if abs(math.atan2(math.sin(a0 + 0.3), math.cos(a0 + 0.3))) < 0.35: continue   # open at the front
        def tab(u, v, a0=a0, a1=a1):
            th = lerp(a0, a1, u); y = lerp(0.99, 0.70, v)
            r = envelope(lambda yy: outer(yy, th), y, 0.99) + 0.03 + 0.02 * v
            if v > 0.9: y += 0.02 * (1 - (2 * u - 1) ** 2) * (v - 0.9) * 10 * 0.5   # rounded tab end
            return (math.sin(th) * r, y, math.cos(th) * r)
        parts.append(grid(f'garb_duelist_tab{k}_hang', 5, 10, tab, 'leather', thick=0.005))
    # back cape from the shoulders to the calf, gathered at the collar
    def cape(u, v):
        th = lerp(math.pi - 1.05, math.pi + 1.05, u); y = lerp(1.47, 0.46, v)
        if y > 0.99:
            r = radial(y, th) if y < 1.32 else min(radial(y, th), radial(1.3, th) * 1.08)
            r += 0.05
        else:
            r = envelope(lambda yy: outer(yy, th, 0.36), y, 1.1) + 0.06
        r += 0.07 * smooth(1.1, 0.46, y) + fold(u, y, 0.02 * smooth(1.2, 0.46, y), 4.5)
        w = lerp(0.62, 1.0, smooth(1.47, 1.2, y))   # gathered narrow at the collar
        th = math.pi + (th - math.pi) * w
        if v > 0.985: y += 0.014 * math.sin(u * 77) * math.sin(u * 19)
        return (math.sin(th) * r, y, math.cos(th) * r)
    parts.append(grid('garb_duelist_cape_hips', 26, 56, cape, 'cloth', mats2=lambda i, j: 'trim' if j > 52 or i in (0, 25) else None, thick=0.003))
    parts.append(strap('garb_duelist_baldric', [(0.15, 1.44), (0.02, 1.22), (-0.15, 0.99)], 0.045, 0.034, 'leather'))
    parts.append(strap('garb_duelist_baldricback', [(0.15, 1.44), (0.02, 1.22), (-0.15, 0.99)], 0.045, 0.034, 'leather', s=-1))
    parts += bracers('duelist', 'leather')
    parts += belt('duelist', off=0.03)
    return parts

# ---------------------------------------------------------------- brute: fur mantle, crossed harness, loincloth, wraps
def brute():
    parts = []
    # the mantle: a ring of fur over the shoulders and upper back, thick and lumpy
    def mantle_path(t):
        th = t * math.tau; r = 0.2 + 0.055 * abs(math.sin(th)) ** 1.5
        return (math.sin(th) * r, 1.46 - 0.035 * abs(math.sin(th)) + (0.015 if math.cos(th) < 0 else -0.01), math.cos(th) * (0.135 if math.cos(th) > 0 else 0.15))
    def mantle_r(t, a):
        return 0.05 + 0.012 * math.sin(t * math.tau * 13 + a * 2) + 0.008 * math.sin(a * 5 + t * 40)
    parts.append(tube('garb_brute_mantle', mantle_path, mantle_r, 'fur', seg=16, rings=72))
    for k in range(80):   # clumps of fur hanging off it
        t = rnd.random(); p = Vector(mantle_path(t)); th = t * math.tau
        out = Vector((math.sin(th), -0.6, math.cos(th))).normalized()
        at = p + out * (0.035 + rnd.random() * 0.02)
        parts.append(blob(f'garb_brute_clump{k}', tuple(at), (0.018 + rnd.random() * 0.012, 0.035 + rnd.random() * 0.03, 0.016), 'fur',
                          rot=(rnd.uniform(-0.5, 0.5), -th, rnd.uniform(-0.4, 0.4))))
    # crossed harness, front and back, and a ring where they cross
    for s, tag in ((1, ''), (-1, 'back')):
        parts.append(strap(f'garb_brute_harnessA{tag}', [(0.16, 1.42), (0.0, 1.2), (-0.15, 1.0)], 0.05, 0.012, 'leather', s=s))
        parts.append(strap(f'garb_brute_harnessB{tag}', [(-0.16, 1.42), (0.0, 1.2), (0.15, 1.0)], 0.05, 0.016, 'leather', s=s))
        z = front(0, 1.2, s); parts.append(tube(f'garb_brute_ring{tag}', lambda t, z=z, s=s: (0.028 * math.sin(t * math.tau), 1.2 + 0.028 * math.cos(t * math.tau), z + s * 0.024),
                                               lambda t, a: 0.006, 'metal', seg=8, rings=24))
    # loincloth, front and back
    for s, tag in ((1, 'front'), (-1, 'back')):
        def flap(u, v, s=s):
            y = lerp(0.97, 0.50, v); w = lerp(0.12, 0.095, v); x = (u - 0.5) * 2 * w
            z = envelope(lambda yy: (front(x, yy, s) or s * 0.1) * s, y, 0.97) + 0.045 + 0.02 * v
            z += fold(u, y, 0.008 * v, 2.5, s)
            if v > 0.98: y += 0.018 * math.sin(u * 41) * math.sin(u * 13)
            return (x, y, s * z)
        parts.append(grid(f'garb_brute_loin{tag}_hang', 12, 30, flap, 'cloth', mats2=lambda i, j: 'trim' if j > 27 else None, thick=0.003))
    parts += bracers('brute', 'leather', t0=0.4, t1=0.95, off=0.016)
    parts += belt('brute', off=0.03, wide=1.6)
    return parts

KITS = {'knight': knight, 'robe': robe, 'duelist': duelist, 'brute': brute}

# ---------------------------------------------------------------- finish: apply, join per piece, bake shade
def apply_all(o):
    bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)

def join(name, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True); apply_all(o)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    ob = bpy.context.active_object; ob.name = name; ob.data.name = name
    return ob

def bake(ob, kit, all_bvh):
    me = ob.data
    n = len(me.vertices); pos = [v.co.copy() for v in me.vertices]; nrm = [v.normal.copy() for v in me.vertices]
    dirs = []
    while len(dirs) < 16:
        x, y = rnd.uniform(-1, 1), rnd.uniform(-1, 1)
        if x * x + y * y < 1: dirs.append(Vector((x, y, math.sqrt(1 - x * x - y * y))))
    mi = [0] * n
    for p in me.polygons:
        for v in p.vertices: mi[v] = p.material_index
    names = [m.name.split('.')[0] for m in me.materials]
    col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for i in range(n):
        q = nrm[i].to_track_quat('Z', 'Y'); o = pos[i] + nrm[i] * 0.001; hit = 0.0
        for d in dirs:
            for bvh in all_bvh:
                r = bvh.ray_cast(o, q @ d, 0.08)
                if r[0] is not None: hit += 1 - r[3] / 0.08 * 0.5; break
        ao = 1 - hit / len(dirs)
        y = pos[i].z
        mat = names[mi[i]] if mi[i] < len(names) else 'cloth'
        dirt = 1 - 0.28 * smooth(0.75, 0.1, y) if mat in ('cloth', 'trim', 'leather') else 1   # mud and wear toward the hem
        noise = 1 + 0.10 * math.sin(pos[i].x * 91 + pos[i].z * 57) * math.sin(pos[i].y * 73 + pos[i].z * 11) + rnd.uniform(-0.05, 0.05)
        if mat == 'mail': noise *= 0.82 + 0.18 * (0.5 + 0.5 * math.sin(pos[i].z * 2 * math.pi / 0.007))   # rows of rings
        if mat == 'fur': noise *= 0.75 + 0.5 * rnd.random()
        c = max(0.16, min(1.0, (0.2 + 0.8 * ao) ** 1.25 * dirt * noise))
        col.data[i].color = (c, c, c, 1)
    me.color_attributes.active_color = col

built = []
for kit, fn in KITS.items():
    parts = fn()
    # pieces that share a skinning mode are joined into one object: _hang (blend to hips + thighs), _hips, or plain
    groups = {}
    for o in parts:
        mode = '_hang' if o.name.endswith('_hang') else '_hips' if o.name.endswith('_hips') else ''
        main = 'cloth' if any(m.name.startswith(('cloth', 'fur', 'mail')) for m in o.data.materials) else 'gear'
        groups.setdefault((mode, main), []).append(o)
    for (mode, main), objs in groups.items():
        ob = join(f'garb_{kit}_{main}{mode}', objs)
        built.append((kit, ob))
    print(kit, 'pieces', len(parts))

bpy.ops.object.select_all(action='DESELECT')
for kit in KITS:
    obs = [o for k, o in built if k == kit]
    bvhs = [BVHTree.FromPolygons(*BODY_TRIS)] + [BVHTree.FromObject(o, bpy.context.evaluated_depsgraph_get()) for o in obs]
    for o in obs:
        bpy.context.view_layer.objects.active = o; o.select_set(True)
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(50)); o.select_set(False)
        bake(o, kit, bvhs)
        print(o.name, 'verts', len(o.data.vertices), 'tris', sum(len(p.vertices) - 2 for p in o.data.polygons))

for _, o in built: o.select_set(True)
kw = dict(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_normals=True,
          export_texcoords=True, export_materials='EXPORT')
try: bpy.ops.export_scene.gltf(**kw, export_vertex_color='ACTIVE')
except TypeError: bpy.ops.export_scene.gltf(**kw, export_colors=True)
print('wrote', OUT)

# ---------------------------------------------------------------- optional Cycles CPU preview: the four kits on bodies
if PREVIEW:
    skin = material('skin', (.62, .45, .36, 1), 0, .6)
    for k in range(len(KITS)):   # one body per kit: move everything each import brings in
        before = set(bpy.context.scene.objects); bpy.ops.import_scene.gltf(filepath=BODY)
        for o in set(bpy.context.scene.objects) - before:
            if o.parent is None: o.location.x += (k - 1.5) * 0.85
            if o.type == 'MESH': o.data.materials.clear(); o.data.materials.append(skin)
    tint = {'knight': (.5, .1, .08, 1), 'robe': (.12, .16, .32, 1), 'duelist': (.18, .3, .2, 1), 'brute': (.42, .3, .18, 1)}
    for k, kit in enumerate(KITS):
        dx = (k - 1.5) * 0.85
        for kk, o in built:
            if kk != kit: continue
            o.location.x = dx
            o.data = o.data.copy()
            for i, m in enumerate(o.data.materials):
                if m.name.startswith('cloth'):
                    c = m.copy(); c.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = tint[kit]; o.data.materials[i] = c
            for m in o.data.materials:
                nt = m.node_tree; bs = nt.nodes['Principled BSDF']
                if not any(n.type == 'VERTEX_COLOR' or n.type == 'COLOR_ATTRIBUTE' for n in nt.nodes):
                    vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
                    mix = nt.nodes.new('ShaderNodeMixRGB'); mix.blend_type = 'MULTIPLY'; mix.inputs[0].default_value = 1
                    mix.inputs[1].default_value = bs.inputs['Base Color'].default_value
                    nt.links.new(vc.outputs['Color'], mix.inputs[2]); nt.links.new(mix.outputs[0], bs.inputs['Base Color'])
    for o in list(bpy.context.scene.objects):
        if o.type == 'ARMATURE': o.hide_render = True
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 48
    sc.render.resolution_x, sc.render.resolution_y = 1600, 900
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.55, .57, .6, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = 0.7
    sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 3.5; so = bpy.data.objects.new('sun', sun); so.rotation_euler = (math.radians(50), 0, math.radians(30))
    sc.collection.objects.link(so)
    cam = bpy.data.cameras.new('cam'); cam.lens = 40; co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co
    co.location = (0.4, -4.3, 1.25); co.rotation_euler = (math.radians(88), 0, math.radians(5))
    sc.render.filepath = PREVIEW; bpy.ops.render.render(write_still=True)
    # and from behind
    co.location = (-0.4, 4.3, 1.25); co.rotation_euler = (math.radians(88), 0, math.radians(185))
    sc.render.filepath = PREVIEW.replace('.png', '-back.png'); bpy.ops.render.render(write_still=True)
    print('preview', PREVIEW)
