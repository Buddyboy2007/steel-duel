# Steel Duel: the human base fighter, built from nothing in headless Blender. Original art, no imported assets.
#
#   ~/.local/bin/blender -b --python tools/blender/build_fighter.py -- web/models/fighter.glb
#
# How it is made: the body is a signed distance field sculpted from anatomical masses (ribcage, pecs, deltoids,
# biceps, quads, calves, a smooth head and ears), blended with smooth unions so the
# muscles flow into each other the way a sculpt does. Surface nets turn the field into a closed quad mesh, Blender
# smooths and decimates it, bakes a cavity shade into the vertex colours, rigs it with heat (automatic) weights on
# bones named for the sim's joints, and writes a skinned GLB.
#
# Coordinates in this file are three.js / sim space: metres, Y up, the fighter faces +Z, the sim's "R" side is +X.
# The bind pose is the old body's REST pose (web/body-mesh.js), which matches src/sim/pose.js BODY proportions:
# pelvis 0.98, chest 1.40, neck 1.53, head 1.66, shoulders +-0.205 at 1.43, upper arm 0.30, forearm 0.29,
# thigh and shin 0.46. The hands are not part of this mesh: web/hand.js fists (with animated fingers) cap the wrists.
import sys, math, time
import numpy as np

H = 0.003  # grid step (m)
BOX = ((-0.66, 0.66), (-0.012, 1.80), (-0.19, 0.24))

REST = {
    'pelvis': (0, .98, 0), 'chest': (0, 1.40, 0), 'neck': (0, 1.53, 0), 'head': (0, 1.66, 0),
    'shoulderL': (-.205, 1.43, 0), 'elbowL': (-.38, 1.18, .014), 'handL': (-.54, .945, .055),
    'shoulderR': (.205, 1.43, 0), 'elbowR': (.38, 1.18, .014), 'handR': (.54, .945, .055),
    'hipL': (-.104, .93, 0), 'kneeL': (-.124, .54, .065), 'ankleL': (-.125, .105, 0),
    'hipR': (.104, .93, 0), 'kneeR': (.124, .54, .065), 'ankleR': (.125, .105, 0),
}
A = lambda k: np.array(REST[k], dtype=np.float64)

# ---------------------------------------------------------------- field
xs = np.arange(BOX[0][0], BOX[0][1], H, dtype=np.float32)
ys = np.arange(BOX[1][0], BOX[1][1], H, dtype=np.float32)
zs = np.arange(BOX[2][0], BOX[2][1], H, dtype=np.float32)
F = np.full((len(xs), len(ys), len(zs)), 1.0, dtype=np.float32)
print('grid', F.shape, F.size / 1e6, 'M')

def sub(lo, hi):
    """index slices for a world-space box"""
    s = []
    for ax, (a, b) in zip((xs, ys, zs), zip(lo, hi)):
        i0 = max(0, int(np.searchsorted(ax, a)) - 1); i1 = min(len(ax), int(np.searchsorted(ax, b)) + 1)
        s.append(slice(i0, i1))
    return tuple(s)

def pts(sl):
    return (xs[sl[0]][:, None, None], ys[sl[1]][None, :, None], zs[sl[2]][None, None, :])

def smin(a, b, k):
    if k <= 0: return np.minimum(a, b)
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)

def smax(a, b, k):
    return -smin(-a, -b, k)

def apply(dfun, lo, hi, k, op='add'):
    m = 2.2 * k + 4 * H
    lo = np.asarray(lo) - m; hi = np.asarray(hi) + m
    sl = sub(lo, hi)
    if any(s.stop <= s.start for s in sl): return
    X, Y, Z = pts(sl)
    d = dfun(X, Y, Z).astype(np.float32)
    if op == 'add': F[sl] = smin(F[sl], d, k)
    else: F[sl] = smax(F[sl], -d, k)

def frame_from(axis):
    """orthonormal basis with columns (u, v, axis)"""
    w = axis / np.linalg.norm(axis)
    t = np.array([0, 0, 1.0]) if abs(w[2]) < .9 else np.array([1.0, 0, 0])
    u = np.cross(t, w); u /= np.linalg.norm(u); v = np.cross(w, u)
    return u, v, w

def cone(a, b, r1, r2, k=0.0, op='add'):
    """round cone (iq): sphere r1 at a swept to sphere r2 at b"""
    a = np.asarray(a, float); b = np.asarray(b, float)
    ba = b - a; l2 = ba @ ba; rr = r1 - r2; a2 = l2 - rr * rr; il2 = 1.0 / l2
    def d(X, Y, Z):
        px, py, pz = X - a[0], Y - a[1], Z - a[2]
        y = px * ba[0] + py * ba[1] + pz * ba[2]
        z = y - l2
        xx = (px * l2 - ba[0] * y) ** 2 + (py * l2 - ba[1] * y) ** 2 + (pz * l2 - ba[2] * y) ** 2
        y2 = y * y * l2; z2 = z * z * l2
        kk = np.sign(rr) * rr * rr * xx
        r = np.where(np.sign(z) * a2 * z2 > kk, np.sqrt(xx + z2) * il2 - r2,
            np.where(np.sign(y) * a2 * y2 < kk, np.sqrt(xx + y2) * il2 - r1,
                     (np.sqrt(xx * a2 * il2) + y * rr) * il2 - r1))
        return r
    lo = np.minimum(a - r1, b - r2); hi = np.maximum(a + r1, b + r2)
    apply(d, lo, hi, k, op)

def ell(c, r, k=0.0, op='add', axis=None, roll=None):
    """ellipsoid; r = (rx, ry, rz) in its own frame. axis: unit dir for its local Y (long axis)."""
    c = np.asarray(c, float); r = np.asarray(r, float)
    if axis is None: R = np.eye(3)
    else:
        w = np.asarray(axis, float); w /= np.linalg.norm(w)
        ref = np.asarray(roll if roll is not None else ([0, 0, 1.0] if abs(w[2]) < .9 else [1.0, 0, 0]), float)
        u = np.cross(w, ref); u /= np.linalg.norm(u); v = np.cross(u, w)   # local x=u, y=w, z=v
        R = np.stack([u, w, v], 1)   # columns: local axes in world
    def d(X, Y, Z):
        px, py, pz = X - c[0], Y - c[1], Z - c[2]
        lx = (px * R[0, 0] + py * R[1, 0] + pz * R[2, 0]) / r[0]
        ly = (px * R[0, 1] + py * R[1, 1] + pz * R[2, 1]) / r[1]
        lz = (px * R[0, 2] + py * R[1, 2] + pz * R[2, 2]) / r[2]
        k0 = np.sqrt(lx * lx + ly * ly + lz * lz)
        k1 = np.sqrt((lx / r[0]) ** 2 + (ly / r[1]) ** 2 + (lz / r[2]) ** 2)
        return k0 * (k0 - 1.0) / np.maximum(k1, 1e-6)
    e = r.max()
    apply(d, c - e, c + e, k, op)

def along(a, b, t, off=(0, 0, 0)):
    a = np.asarray(a, float); b = np.asarray(b, float)
    return a + (b - a) * t + np.asarray(off, float)

t0 = time.time()
# ---------------------------------------------------------------- torso
ell((0, .975, -.005), (.148, .112, .104), 0)                 # pelvis mass
ell((0, 1.115, .004), (.126, .13, .094), .045)               # abdomen
ell((0, 1.275, -.006), (.158, .165, .118), .05)              # ribcage
ell((0, 1.372, -.018), (.18, .088, .108), .04)               # upper chest / shoulder girdle
for s in (-1, 1):
    ell((s * .066, 1.325, .066), (.054, .084, .027), .05, axis=(s, .32, .12))           # pectoral, a slab toward the shoulder
    ell((s * .108, 1.305, -.04), (.04, .11, .062), .05, axis=(s * -.3, 1, 0))           # lat
    ell((s * .098, 1.09, .01), (.034, .085, .074), .04)                                # oblique / flank
    ell((s * .066, .925, -.07), (.074, .082, .064), .035)                                # glute
    cone((s * .03, 1.505, -.038), (s * .165, 1.455, -.025), .046, .03, .035)             # trapezius
    cone((s * .02, 1.458, .05), (s * .17, 1.462, .004), .0095, .009, .03)                # clavicle
    for y, w in ((1.205, .036), (1.135, .034), (1.07, .033)):
        ell((s * .034, y, .085), (w, .028, .014), .016)                                  # abdominals
cone((0, 1.04, -.132), (0, 1.40, -.138), .022, .022, .03, op='sub')                      # spine groove
cone((0, 1.235, .118), (0, 1.09, .113), .014, .014, .02, op='sub')                       # linea alba

# ---------------------------------------------------------------- neck
cone((0, 1.40, -.012), (0, 1.62, .004), .062, .052, .03)
for s in (-1, 1):
    cone((s * .048, 1.63, -.012), (s * .014, 1.468, .056), .019, .016, .016)             # sternocleidomastoid

# ---------------------------------------------------------------- head (centre 0, 1.66, 0; face +Z)
HC = np.array([0, 1.66, 0.0])
h = lambda x, y, z: HC + np.array([x, y, z])
# Face planes share the existing head and helmet envelope. Recessed sockets leave room for the
# eye assemblies, which the viewer moves independently so the sculpt never has to blink.
ell(h(0, .017, -.006), (.080, .106, .099), .008)
ell(h(0, -.053, .017), (.068, .061, .076), .031)
ell(h(0, -.081, .054), (.036, .027, .037), .012)              # chin
ell(h(0, .002, .093), (.012, .033, .019), .012)               # bridge
ell(h(0, -.024, .108), (.020, .016, .019), .009)              # nose tip
ell(h(0, -.053, .085), (.029, .014, .013), .007)              # upper lip plane
ell(h(0, -.066, .085), (.027, .012, .014), .007)              # lower lip plane
for s in (-1, 1):
    ell(h(s * .049, -.026, .047), (.027, .030, .031), .018)   # cheekbone
    ell(h(s * .037, .035, .073), (.028, .011, .017), .013)   # brow ridge
    ell(h(s * .014, -.030, .107), (.010, .009, .013), .006)  # nostril wing
    ell(h(s * .036, .020, .095), (.025, .014, .023), .006, op='sub')
    ell(h(s * .010, -.036, .119), (.005, .003, .008), .001, op='sub')
    ell(h(s * .079, .012, -.006), (.011, .031, .020), .008, axis=(s * .15, 1, -.25))
    ell(h(s * .087, .010, -.003), (.005, .018, .011), .004, op='sub')
ell(h(0, -.060, .101), (.023, .0028, .009), .002, op='sub') # lip seam

# ---------------------------------------------------------------- arms
for s, S in ((-1, 'L'), (1, 'R')):
    sh, el, ha = A('shoulder' + S), A('elbow' + S), A('hand' + S)
    up = el - sh; lo = ha - el; ud = up / np.linalg.norm(up); ldir = lo / np.linalg.norm(lo)
    wrist = ha - ldir * .052
    fw = np.array([0, 0, 1.0]); out = np.array([s, 0, 0.0])
    ell(sh + np.array([s * .006, -.012, -.004]), (.062, .074, .066), .03, axis=ud)        # deltoid
    cone(sh + ud * .02, el, .05, .04, .03)                                                # humerus mass
    ell(along(sh, el, .52, fw * .022), (.041, .085, .04), .025, axis=ud)                  # biceps
    ell(along(sh, el, .45, fw * -.024 + out * .004), (.043, .1, .042), .025, axis=ud)    # triceps
    cone(el, wrist, .041, .026, .025)                                                     # forearm
    ell(along(el, wrist, .27, out * .012 + fw * .01), (.04, .075, .036), .022, axis=ldir) # brachioradialis
    ell(along(el, wrist, .22, out * -.012 + fw * -.006), (.034, .07, .032), .02, axis=ldir)  # flexors
    ell(wrist, (.03, .016, .021), .012, axis=ldir, roll=(0, 0, 1))                        # wrist

# ---------------------------------------------------------------- legs
for s, S in ((-1, 'L'), (1, 'R')):
    hp, kn, an = A('hip' + S), A('knee' + S), A('ankle' + S)
    td = (kn - hp) / np.linalg.norm(kn - hp); sd = (an - kn) / np.linalg.norm(an - kn)
    fw = np.array([0, 0, 1.0]); out = np.array([s, 0, 0.0])
    cone(hp + np.array([s * .01, .05, -.01]), kn, .1, .062, .045)                       # thigh
    ell(along(hp, kn, .45, fw * .035), (.07, .2, .056), .035, axis=td)                    # quadriceps
    ell(along(hp, kn, .8, fw * .028 - out * .032), (.042, .07, .036), .025, axis=td)      # vastus medialis
    ell(along(hp, kn, .55, out * .045), (.045, .16, .056), .03, axis=td)                   # vastus lateralis
    ell(along(hp, kn, .5, fw * -.04), (.058, .18, .045), .035, axis=td)                   # hamstrings
    ell(along(hp, kn, .32, -out * .05), (.045, .14, .055), .035, axis=td)                 # adductors
    ell(kn + np.array([0, .01, .0]), (.056, .06, .052), .03)                              # knee mass
    ell(kn + fw * .045 + np.array([0, .005, 0]), (.027, .03, .018), .015)                 # kneecap
    cone(kn, an, .054, .034, .03)                                                          # shin
    ell(along(kn, an, .3, fw * -.038 - out * .013), (.05, .12, .05), .025, axis=sd)       # calf, inner head
    ell(along(kn, an, .27, fw * -.034 + out * .015), (.047, .11, .045), .025, axis=sd)     # calf, outer head
    ell(an + np.array([0, -.002, 0]), (.04, .036, .04), .02)                               # ankle
    ell(np.array([an[0] + s * .004, .036, .05]), (.048, .12, .036), .03, axis=(s * .08, 0, 1), roll=(0, 1, 0))  # foot
    ell(np.array([an[0], .038, -.032]), (.033, .036, .038), .025)                         # heel
    ell(np.array([an[0] + s * .008, .024, .135]), (.04, .018, .028), .02)                 # toes
F[:, ys < 0.0, :] = np.maximum(F[:, ys < 0.0, :], 0.002)     # flat soles
print('field %.1fs' % (time.time() - t0))

# ---------------------------------------------------------------- surface nets
t0 = time.time()
inside = F < 0
nx, ny, nz = F.shape
cid = lambda i, j, k: (i * (ny - 1) + j) * (nz - 1) + k
ids_all, pos_all = [], []
quads = []
for axis in range(3):
    sl0 = [slice(None)] * 3; sl1 = [slice(None)] * 3
    sl0[axis] = slice(0, -1); sl1[axis] = slice(1, None)
    ch = inside[tuple(sl0)] != inside[tuple(sl1)]
    I = np.nonzero(ch)
    f0 = F[tuple(sl0)][I]; f1 = F[tuple(sl1)][I]
    t = f0 / (f0 - f1)
    P = np.stack([xs[I[0]], ys[I[1]], zs[I[2]]], 1).astype(np.float64)
    P[:, axis] += t * H
    o = [(axis + 1) % 3, (axis + 2) % 3]
    # four cells around this edge: other coords in {c-1, c}
    corners = []
    for da, db in ((-1, -1), (0, -1), (0, 0), (-1, 0)):
        c = [I[0].copy(), I[1].copy(), I[2].copy()]
        c[o[0]] = c[o[0]] + da; c[o[1]] = c[o[1]] + db
        corners.append(c)
    valid = np.ones(len(t), bool)
    for c in corners:
        for ax2 in o: valid &= (c[ax2] >= 0) & (c[ax2] < F.shape[ax2] - 1)
    for c in corners:
        cc = cid(c[0], c[1], c[2])
        ok = (c[o[0]] >= 0) & (c[o[0]] < F.shape[o[0]] - 1) & (c[o[1]] >= 0) & (c[o[1]] < F.shape[o[1]] - 1)
        ids_all.append(cc[ok]); pos_all.append(P[ok])
    flip = inside[tuple(sl0)][I]
    q = np.stack([cid(*c) for c in corners], 1)[valid]
    fl = flip[valid]
    q[fl] = q[fl][:, ::-1]
    quads.append(q)
ids = np.concatenate(ids_all); P = np.concatenate(pos_all)
uniq, inv = np.unique(ids, return_inverse=True)
cnt = np.bincount(inv).astype(np.float64)
V = np.stack([np.bincount(inv, P[:, i]) / cnt for i in range(3)], 1)
Q = np.searchsorted(uniq, np.concatenate(quads))
print('nets %.1fs: %d verts %d quads' % (time.time() - t0, len(V), len(Q)))
del F, inside

# ---------------------------------------------------------------- blender
import bpy, bmesh
from mathutils import Vector

out_path = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/tmp/fighter.glb'
bpy.ops.wm.read_factory_settings(use_empty=True)
B = lambda p: (p[0], -p[2], p[1])    # three -> blender

me = bpy.data.meshes.new('FighterBody')
me.from_pydata([B(v) for v in V.tolist()], [], Q.tolist())
me.validate(); me.update()
ob = bpy.data.objects.new('FighterBody', me)
bpy.context.scene.collection.objects.link(ob)
bpy.context.view_layer.objects.active = ob; ob.select_set(True)

bm = bmesh.new(); bm.from_mesh(me)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
vol = bm.calc_volume(signed=True)
if vol < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
print('volume %.4f m3' % abs(vol))
# keep the largest shell only
bm.verts.ensure_lookup_table()
seen = set(); shells = []
for v in bm.verts:
    if v.index in seen: continue
    st = [v]; comp = []; seen.add(v.index)
    while st:
        x = st.pop(); comp.append(x)
        for e in x.link_edges:
            y = e.other_vert(x)
            if y.index not in seen: seen.add(y.index); st.append(y)
    shells.append(comp)
shells.sort(key=len, reverse=True)
for comp in shells[1:]:
    if len(comp) < 300: bmesh.ops.delete(bm, geom=comp, context='VERTS')   # specks only; the eyeballs are shells of their own
print('shells', len(shells), [len(c) for c in shells[:4]])
for _ in range(2): bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
bmesh.ops.triangulate(bm, faces=bm.faces)
bm.to_mesh(me); bm.free()

TARGET_TRIS = 26000
dec = ob.modifiers.new('dec', 'DECIMATE'); dec.ratio = TARGET_TRIS / len(me.polygons)
bpy.ops.object.modifier_apply(modifier='dec')
me = ob.data
for p in me.polygons: p.use_smooth = True
print('tris', len(me.polygons))

# cavity shade: concave = darker, convex = brighter, smoothed over a few rings, into COLOR_0
bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table(); bm.normal_update()
cur = np.zeros(len(bm.verts))
for v in bm.verts:
    if not v.link_edges: continue
    m = Vector((0, 0, 0)); L = 0
    for e in v.link_edges: o = e.other_vert(v).co; m += o; L += (o - v.co).length
    m /= len(v.link_edges); L /= len(v.link_edges)
    cur[v.index] = (m - v.co).dot(v.normal) / max(L, 1e-6)
nb = [[e.other_vert(v).index for e in v.link_edges] for v in bm.verts]
for _ in range(6): cur = np.array([(cur[i] + cur[n].mean()) * .5 if n else cur[i] for i, n in enumerate(nb)])
cav = np.clip(1.0 - cur * 2.2, 0.55, 1.08) / 1.08
bm.free()
ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
for i, c in enumerate(cav):
    x, back, y = me.vertices[i].co
    front = max(0, min(1, (-back - .018) / .075))
    if y > 1.55 and front:
        cheek = math.exp(-(((abs(x) - .053) / .038) ** 2 + ((y - 1.632) / .032) ** 2))
        temple = math.sin(x * 88 + math.sin(y * 95)) * math.sin(y * 109) * .027
        ca.data[i].color = (c, c * (1 - (.10 * cheek + temple) * front),
                            c * (1 - (.15 * cheek + temple) * front), 1.0)
    else:
        ca.data[i].color = (c, c, c, 1.0)

# materials: skin, and cloth (a breechcloth from waist to mid-thigh, and foot wraps)
skin = bpy.data.materials.new('skin'); skin.diffuse_color = (.62, .42, .32, 1)
cloth = bpy.data.materials.new('cloth'); cloth.diffuse_color = (.25, .23, .2, 1)
me.materials.append(skin); me.materials.append(cloth)
for p in me.polygons:
    c = p.center; y = c.z
    p.material_index = 1 if (.70 < y < 1.045) or y < .13 else 0

# ---------------------------------------------------------------- armature
# Bones carry the names web/fighter-body.js drives. Their Blender orientation does not matter: the game rebuilds
# every bone frame from the joints (bind = REST); only the names and the weights are used.
J = {k: np.array(v) for k, v in REST.items()}
wristL = J['handL'] - (J['handL'] - J['elbowL']) / np.linalg.norm(J['handL'] - J['elbowL']) * .052
wristR = J['handR'] - (J['handR'] - J['elbowR']) / np.linalg.norm(J['handR'] - J['elbowR']) * .052
bones = [
    ('hips', (0, .86, 0), (0, 1.04, 0), None),
    ('spine', (0, 1.04, 0), (0, 1.32, 0), 'hips'),
    ('chest', (0, 1.32, 0), (0, 1.50, 0), 'spine'),
    ('neck', (0, 1.50, 0), (0, 1.615, .005), 'chest'),
    ('head', (0, 1.615, .005), (0, 1.78, 0), 'neck'),
]
for s, S in ((-1, 'L'), (1, 'R')):
    bones += [
        ('clav' + S, (s * .03, 1.46, .02), tuple(J['shoulder' + S]), 'chest'),
        ('upperarm' + S, tuple(J['shoulder' + S]), tuple(J['elbow' + S]), 'clav' + S),
        ('forearm' + S, tuple(J['elbow' + S]), tuple(wristL if S == 'L' else wristR), 'upperarm' + S),
        ('thigh' + S, tuple(J['hip' + S]), tuple(J['knee' + S]), 'hips'),
        ('shin' + S, tuple(J['knee' + S]), tuple(J['ankle' + S]), 'thigh' + S),
        ('foot' + S, tuple(J['ankle' + S]), (J['ankle' + S][0], .03, .17), 'shin' + S),
    ]
arm = bpy.data.armatures.new('Rig'); rig = bpy.data.objects.new('Rig', arm)
bpy.context.scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
for name, a, b, parent in bones:
    eb = arm.edit_bones.new(name); eb.head = B(a); eb.tail = B(b)
    if parent: eb.parent = arm.edit_bones[parent]; eb.use_connect = False
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='DESELECT')
ob.select_set(True); rig.select_set(True); bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
# any vertex heat missed: give it to the nearest bone
names = [b[0] for b in bones]
segs = [(np.array(B(a)), np.array(B(b))) for _, a, b, _ in bones]
miss = 0
for v in me.vertices:
    if sum(g.weight for g in v.groups) > 1e-4: continue
    p = np.array(v.co); best, bd = 0, 1e9
    for i, (a, b) in enumerate(segs):
        ab = b - a; t = np.clip((p - a) @ ab / (ab @ ab), 0, 1); d = np.linalg.norm(a + ab * t - p)
        if d < bd: bd, best = d, i
    ob.vertex_groups[names[best]].add([v.index], 1.0, 'REPLACE'); miss += 1
print('unweighted fixed:', miss)

bpy.ops.export_scene.gltf(filepath=out_path, export_format='GLB', use_selection=False, export_skins=True,
    export_def_bones=False, export_vertex_color='ACTIVE', export_all_vertex_colors=False,
    export_animations=False, export_morph=False, export_yup=True, export_apply=False,
    export_normals=True, export_texcoords=False, export_materials='EXPORT')
print('wrote', out_path)
