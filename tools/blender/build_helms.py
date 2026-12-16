# Steel Duel: hard-surface helmets, built from nothing in headless Blender. Original designs, no imported assets.
#
#   ~/.local/bin/blender -b --python tools/blender/build_helms.py -- web/models/helms.glb [preview-prefix]
#
# Each helm is a set of parametric plates (skull, visor, bevor, neck lames) laid out on ellipsoids that clear the
# fighter's head (0.108 x 0.125 x 0.12 m, see web/fighter.js), given real thickness (solidify), rolled and bevelled
# edges, a true eye-slit gap and punched breath slots (faces left out of the grid, so the holes have walls), domed
# rivets and visor bosses. Ambient occlusion (ray cast) and edge wear (convexity) are baked into the vertex colour,
# so cavities darken and the rims catch light the way worn plate does. The inside of every plate is material
# 'inner' (drawn dark in game); 'metal' takes the armour tier's material, 'trim' the fighter's trim.
#
# Coordinates in the build functions are three.js head space: metres, Y up, the face looks toward +Z, origin at the
# head joint. They are written to Blender as (x, -z, y), and the glTF exporter's +Y-up turns them back.
import bpy, bmesh, sys, math, random
from mathutils import Vector
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index('--') + 1:]
OUT = args[0]
PREVIEW = args[1] if len(args) > 1 and not args[1].startswith('--') else None
bpy.ops.wm.read_factory_settings(use_empty=True)

def material(name, col, metal, rough):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = col; b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rough
    m.diffuse_color = col
    return m
MATS = {'metal': material('metal', (.55, .56, .58, 1), 1, .38), 'inner': material('inner', (.05, .045, .04, 1), 0, .9),
        'trim': material('trim', (.62, .48, .25, 1), 1, .35)}

sstep = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(min(1, max(0, (x - a) / (b - a))))
lerp = lambda a, b, t: a + (b - a) * t
B = lambda p: (p[0], -p[2], p[1])   # head space -> Blender

def patch(name, cols, rows, fn, wrap=False, skip=None, mat='metal', thick=0.0022, bevel=0.0009, uvs=(1, 1)):
    """a plate: fn(u, v) -> head-space point for u, v in [0, 1]; skip(i, j) leaves a grid cell out (a hole)"""
    bm = bmesh.new()
    nu = cols if wrap else cols + 1
    grid = [[bm.verts.new(B(fn(i / cols, j / rows))) for i in range(nu)] for j in range(rows + 1)]
    uv = bm.loops.layers.uv.new('UVMap')
    for j in range(rows):
        for i in range(cols):
            if skip and skip(i, j): continue
            i2 = (i + 1) % cols if wrap else i + 1
            f = bm.faces.new((grid[j][i], grid[j][i2], grid[j + 1][i2], grid[j + 1][i]))
            for l, (a, b) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                l[uv].uv = (a / cols * uvs[0], b / rows * uvs[1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-7)   # a pole row collapses to a point
    bm.normal_update()
    # outward: the plate's faces should point away from the head's centre on balance
    s = sum(f.normal.dot(f.calc_center_median()) for f in bm.faces)
    if s < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    me.materials.append(MATS[mat]); me.materials.append(MATS['inner'])
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    so = ob.modifiers.new('solid', 'SOLIDIFY'); so.thickness = thick; so.offset = -1; so.use_rim = True; so.use_even_offset = True
    so.material_offset = 1; so.material_offset_rim = 0
    if bevel:
        bv = ob.modifiers.new('bevel', 'BEVEL'); bv.width = bevel; bv.segments = 1; bv.limit_method = 'ANGLE'; bv.angle_limit = math.radians(50)
    return ob

def stud(name, at, normal, r=0.0035, flat=0.55, mat='metal', seg=14):
    """a domed rivet head (or, with a large r and a low flat, a boss) sitting on the surface at `at`"""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(6, seg // 2), radius=1)
    for v in list(bm.verts):
        if v.co.z < -0.05: bm.verts.remove(v)
    for v in bm.verts: v.co = Vector((v.co.x * r, v.co.y * r, max(v.co.z, 0) * r * flat))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(MATS[mat])
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    n = Vector(B(normal)).normalized()
    ob.rotation_mode = 'QUATERNION'; ob.rotation_quaternion = n.to_track_quat('Z', 'Y')
    ob.location = Vector(B(at)) - n * (r * 0.15)
    return ob

def ell(R, th, phi, s=1.0, push=0.0):
    """point on the ellipsoid R=(rx, ry, rz) at azimuth th (0 = face, + toward +x) and polar angle phi from the crown"""
    d = (math.sin(phi) * math.sin(th), math.cos(phi), math.sin(phi) * math.cos(th))
    p = [R[0] * d[0] * s, R[1] * d[1] * s, R[2] * d[2] * s]
    if push:
        n = Vector((d[0] / R[0], d[1] / R[1], d[2] / R[2])).normalized()
        p = [p[0] + n.x * push, p[1] + n.y * push, p[2] + n.z * push]
    return p

def ring(rx, rz, y, th):   # a point on a horizontal ellipse
    return [rx * math.sin(th), y, rz * math.cos(th)]

# ---------------------------------------------------------------- the close helm (armet)
def armet():
    parts = []
    R = (0.124, 0.146, 0.140)   # outer skull radii (x, y, z)
    Y0 = 0.004                  # the skull sits a touch high on the head
    # skull: crown to a rim that is high over the face (the visor covers it) and drops to a flared tail at the nape
    def rim_y(th):
        return lerp(0.046, -0.128, sstep(math.radians(62), math.radians(132), abs(th)))
    def skull(u, v):
        th = (u - 0.5) * 2 * math.pi
        yr = rim_y(th) - Y0
        phi_r = math.acos(max(-0.999, min(0.999, yr / R[1])))
        phi = phi_r * v
        p = ell(R, th, phi)
        # below the brow the plate falls near-straight to the rim instead of closing in like an egg (a real skull
        # bowl is a dome on a short drum): the horizontal radius never drops under 84% of the widest
        ke = math.sin(phi)
        if p[1] < 0 and ke < 0.84: p = [p[0] * 0.84 / max(ke, 1e-3), p[1], p[2] * 0.84 / max(ke, 1e-3)]
        back = sstep(math.radians(110), math.radians(170), abs(th))
        flare = 1 + 0.075 * back * sstep(-0.04, -0.13, p[1])          # the tail kicks out over the neck
        p = [p[0] * flare, p[1] + Y0, p[2] * flare]
        # the comb: a raised ridge along the crown, front to back, fading out down the face and the nape
        comb = 0.0085 * math.exp(-(p[0] / 0.0075) ** 2) * sstep(-0.03, 0.06, p[1])
        if comb:
            n = Vector((p[0] / R[0], (p[1] - Y0) / R[1], p[2] / R[2])).normalized()
            p = [p[0] + n.x * comb, p[1] + n.y * comb, p[2] + n.z * comb]
        return p
    parts.append(patch('skull', 144, 40, skull, wrap=True, thick=0.0025, uvs=(4, 2)))

    # upper visor: the brow plate above the eye slit, slightly proud of the skull, with a turned lip at the slit
    TH_U = math.radians(82)
    def upper(u, v):
        th = (u - 0.5) * 2 * TH_U
        y = lerp(0.028, 0.066, v)
        k = math.sqrt(max(0, 1 - ((y - Y0) / (R[1] * 1.05)) ** 2))
        lip = 0.0045 * (1 - sstep(0.0, 0.18, v))
        r = 1.055
        return [R[0] * r * k * math.sin(th) * (1 + lip * 6), y, R[2] * r * k * math.cos(th) + lip]
    parts.append(patch('visor_upper', 120, 14, upper, thick=0.0022))

    # lower visor: the sparrow-beak prow below the slit, a sharp ridge down the centre, breath slots on the right
    TH_L = math.radians(86)
    COLS, ROWS = 172, 40
    def lower(u, v):
        th = (u - 0.5) * 2 * TH_L
        y = lerp(-0.082, 0.013, v)
        k = math.sqrt(max(0, 1 - ((y - Y0) / (R[1] * 1.09)) ** 2))
        r = 1.07
        x, z = R[0] * r * k * math.sin(th), R[2] * r * k * math.cos(th)
        prow = max(0, 1 - abs(th) / math.radians(58)) ** 1.35 * (1 - ((y - 0.004) / 0.09) ** 2)
        return [x, y, z + 0.034 * max(0, prow)]
    def vents(i, j):
        thd = math.degrees((i + 0.5) / COLS * 2 * TH_L - TH_L)
        y = lerp(-0.082, 0.013, (j + 0.5) / ROWS)
        slot = 24 <= thd <= 60 and (i % 4 == 0)
        return slot and -0.058 <= y <= -0.016
    parts.append(patch('visor_lower', COLS, ROWS, lower, skip=vents, thick=0.0024))

    # bevor: the chin and cheek plate under the visor, closing in toward the throat
    # it wraps all the way round: over the face it stands proud of everything, and at the nape it tucks up under
    # the skull's tail, so no cut edge shows from behind
    def bevor(u, v):
        th = (u - 0.5) * 2 * math.pi
        back = sstep(math.radians(85), math.radians(140), abs(th))
        top = lerp(-0.02, rim_y(th) + 0.018, back)
        y = lerp(-0.186, top, v)
        t = (y + 0.186) / 0.166
        kf = lerp(0.80, 1.0, sstep(0, 0.55, t)) * 1.035
        kb = lerp(0.80, 0.83, sstep(0, 0.4, t)) * 1.035
        k = lerp(kf, kb, back)
        return [R[0] * k * math.sin(th), y, R[2] * k * math.cos(th)]
    parts.append(patch('bevor', 144, 20, bevor, wrap=True, thick=0.0025, uvs=(4, 1)))

    # gorget lames: two overlapping flared bands round the neck
    for n, (y0, y1, a, b) in enumerate(((-0.199, -0.176, 0.79, 0.90), (-0.217, -0.193, 0.86, 0.98))):
        def lame(u, v, y0=y0, y1=y1, a=a, b=b):
            th = u * 2 * math.pi
            y = lerp(y1, y0, v); k = lerp(a, b, v) * 1.04
            return [R[0] * k * math.sin(th), y, R[2] * k * math.cos(th)]
        parts.append(patch(f'lame{n}', 120, 5, lame, wrap=True, thick=0.0022, uvs=(4, .3)))

    # rivets along the skull's rim (back and sides) and along the bevor's lower edge; bosses at the visor pivots
    for d in range(70, 181, 14):
        for sgn in ((1, -1) if d < 180 else (1,)):
            th = math.radians(d) * sgn
            yr = rim_y(th)
            p = skull(th / (2 * math.pi) + 0.5, 0.94)
            parts.append(stud('rivet', p, [p[0], p[1] - Y0, p[2]]))
    for d in range(-180, 180, 20):
        th = math.radians(d); p = bevor(th / (2 * math.pi) + 0.5, 0.12)
        parts.append(stud('rivet', p, [p[0], 0, p[2]]))
    for sx in (-1, 1):
        th = sx * math.radians(88); p = upper(th / (2 * TH_U) + 0.5, 0.1)
        n = [p[0], 0, p[2]]
        parts.append(stud('boss', p, n, r=0.017, flat=0.22, mat='trim', seg=24))
        q = [p[0] + n[0] * 0.03, p[1], p[2]]
        parts.append(stud('pin', [p[0] * 1.03, p[1], p[2] * 1.03], n, r=0.0055, flat=0.8, mat='trim'))
    return parts

# -------------------------------------------------------- original sculpted alternatives
def great_helm():
    parts = []
    cols, rows = 96, 36
    def point(u, v, relief=0.0):
        a = (u-.5)*math.tau
        t = min(1.0, max(0.0,v))
        x = .133 - .009*t + .003*math.sin(t*math.pi)
        z = .144 - .015*t
        y = lerp(-.166,.117,t) + .004*math.cos(2*a)*(1-t)
        # flatter visor, pushed forward into a crisp central fold
        ridge = .014*max(0,1-abs(a)/.69)**1.8 * (1-.36*t)
        return ((x+relief)*math.sin(a),y,(z+relief)*math.cos(a)+ridge)
    def hollow(i,j):
        a = ((i+.5)/cols-.5)*math.tau; t = (j+.5)/rows
        eye = .615<t<.683 and .09<abs(a)<.71
        vent = .315<t<.52 and .20<abs(a)<.66 and i%2==0 and j%3!=2
        return eye or vent
    parts.append(patch('faceted_barrel',cols,rows,point,wrap=True,skip=hollow,thick=.003,bevel=.0011,uvs=(3,1)))
    def crown(u,v):
        a=(u-.5)*math.tau; weight=math.cos(v*math.pi/2)
        return (.124*weight*math.sin(a), .117+.038*math.sin(v*math.pi/2), .129*weight*math.cos(a))
    parts.append(patch('rolled_crown',64,12,crown,wrap=True,thick=.0026))
    for lo,hi in ((.026,.077),(.934,.977)):
        parts.append(patch('bronze_rim',64,4,lambda u,v,lo=lo,hi=hi:point(u,lerp(lo,hi,v),.0031),wrap=True,mat='trim',thick=.00165))
        for i in range(14):
            a=i/14; q=point(a,(lo+hi)/2,.004); parts.append(stud('peened_pin',q,(q[0],0,q[2]),r=.0039,mat='trim',seg=9))
    for lo,hi in ((.060,.065),(.672,.691)):
        parts.append(patch('visor_binding',42,2,lambda u,v,lo=lo,hi=hi:point(.36+.28*u,lerp(lo,hi,v),.0029),mat='trim',thick=.0016))
    parts.append(patch('beaten_median',5,18,lambda u,v:point(.493+.014*u,.075+.85*v,.0038),mat='trim',thick=.0019))
    return parts

def houndskull():
    parts = []
    def cap(u,v):
        a=(u-.5)*math.tau
        phi = lerp(.001,lerp(1.23,2.06,sstep(.9,2.55,abs(a))),v)
        p=ell((.125,.158,.142),a,phi)
        return (p[0],p[1]+.044*(1-v)**2,p[2]-.026*(1-v)**2)
    parts.append(patch('swept_crown',80,24,cap,wrap=True,thick=.0028))
    rows,cols=30,76
    def visor(u,v):
        a=(u-.5)*3.08
        y=lerp(-.112,.060,v)
        base=lerp(.117,.139,sstep(-.12,.0,y))
        keel=.081*max(0,1-abs(a)/1.21)**1.45 * max(0,1-abs((y+.034)/.100))
        return (.126*math.sin(a), y, base*math.cos(a)+keel)
    def gaps(i,j):
        a=((i+.5)/cols-.5)*3.08; t=(j+.5)/rows
        return (.78<t<.874 and .065<abs(a)<.83) or (.26<t<.57 and .28<a<.88 and i%3==0)
    parts.append(patch('articulated_beak',cols,rows,visor,skip=gaps,thick=.0028,bevel=.0008))
    def neck(u,v):
        a=.84+u*(math.tau-1.68)
        return ((.132+.019*v)*math.sin(a),lerp(-.020,-.174,v)+.012*math.cos(2*a),(.143+.009*v)*math.cos(a))
    parts.append(patch('lamellar_nape',54,15,neck,thick=.0027))
    for lo,hi in ((.43,.49),(.72,.79),(.94,1.0)):
        def rib(u,v,lo=lo,hi=hi):
            x,y,z=neck(u,lerp(lo,hi,v))
            return (x*1.022,y,z*1.022)
        parts.append(patch('reinforced_neck_lame',54,3,rib,mat='trim' if hi==1.0 else 'metal',thick=.0017))
    for u in (.035,.965):
        q=visor(u,.73); parts.append(stud('visor_hinge',q,(q[0],.01,q[2]),r=.016,flat=.32,mat='trim',seg=16))
    for i in range(13):
        u=i/12; q=neck(u,.95); parts.append(stud('nape_pin',q,(q[0],0,q[2]),r=.004,mat='trim',seg=9))
    return parts


def galea():
    """A rounded crown, hinged faceplate and rolled neck guard for the legion outfit."""
    def crown(u, v):
        a = (u - .5) * math.tau
        brim = lerp(1.42, 1.76, sstep(.95, 2.4, abs(a)))
        return ell((.130, .153, .143), a, lerp(.001, brim, v))

    def face(u, v, lift=0):
        a = (u - .5) * 3.52
        y = lerp(-.135 + .047 * abs(math.sin(a)), .042, v)
        x, _, z = ring(.132 + lift, .154 + lift, y, a)
        nose = .015 * math.exp(-((a / .21) ** 2)) * sstep(-.12, -.035, y)
        return x, y, z + nose

    cols, rows = 72, 32

    def openings(i, j):
        a = ((i + .5) / cols - .5) * 3.52
        v = (j + .5) / rows
        eye = .80 < v < .92 and .08 < abs(a) < .78
        breath = .27 < v < .64 and .30 < abs(a) < .91 and i % 4 < 2
        return eye or breath

    parts = [
        patch('raised_crown', 72, 26, crown, wrap=True, thick=.003),
        patch('hinged_faceplate', cols, rows, face, skip=openings, thick=.003),
        patch('brow_binding', 54, 4, lambda u, v: face(u, .925 + .075 * v, .004), mat='trim'),
        patch('rolled_jaw', 54, 4, lambda u, v: face(u, v * .058, .004)),
    ]
    for low, high in ((-.071, -.104), (-.101, -.138)):
        def nape(u, v, low=low, high=high):
            a = 1.35 + u * (math.tau - 2.7)
            return ring(.133 + v * .009, .149 + v * .022, lerp(low, high, v), a)
        parts.append(patch('neck_guard_lame', 52, 5, nape, thick=.003))
    for u in (.065, .935):
        p = face(u, .78, .004)
        parts.append(stud('faceplate_hinge', p, (p[0], .025, p[2]), r=.013, flat=.35, mat='trim'))
    for u in (.13, .21, .31, .41, .5, .59, .69, .79, .87):
        p = face(u, .965, .005)
        parts.append(stud('brow_rivet', p, (p[0], .01, p[2]), r=.0034))
    return parts


# ---------------------------------------------------------------- bake and export
def finish(name, parts):
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts: o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    for o in parts:
        bpy.context.view_layer.objects.active = o
        for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    ob = bpy.context.active_object; ob.name = name; ob.data.name = name
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38))
    bake(ob)
    return ob

def bake(ob):
    me = ob.data
    bvh = BVHTree.FromObject(ob, bpy.context.evaluated_depsgraph_get())
    me.calc_loop_triangles() if hasattr(me, 'calc_loop_triangles') else None
    n = len(me.vertices)
    nrm = [v.normal.copy() for v in me.vertices]
    pos = [v.co.copy() for v in me.vertices]
    rnd = random.Random(7)
    dirs = []
    while len(dirs) < 20:   # cosine-ish hemisphere about +Z, rotated per vertex
        x, y = rnd.uniform(-1, 1), rnd.uniform(-1, 1)
        if x * x + y * y < 1: dirs.append(Vector((x, y, math.sqrt(1 - x * x - y * y))))
    ao = [1.0] * n
    for i in range(n):
        q = nrm[i].to_track_quat('Z', 'Y')
        o = pos[i] + nrm[i] * 0.0004
        hit = 0.0
        for d in dirs:
            r = bvh.ray_cast(o, q @ d, 0.05)
            if r[0] is not None: hit += 1 - r[3] / 0.05 * 0.6
        ao[i] = 1 - hit / len(dirs)
    # convexity: neighbours below a vertex's tangent plane mean a ridge or a rolled edge (worn bright)
    cv = [0.0] * n; cnt = [0] * n
    for e in me.edges:
        a, b = e.vertices
        d = pos[b] - pos[a]; L = d.length or 1e-9
        cv[a] += nrm[a].dot(d) / L; cv[b] -= nrm[b].dot(d) / L; cnt[a] += 1; cnt[b] += 1
    col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for i in range(n):
        wear = min(1, max(0, -cv[i] / max(1, cnt[i]) * 4))
        c = max(0.18, min(1, (0.15 + 0.85 * ao[i]) ** 1.3 * (0.8 + 0.2 * wear)))
        col.data[i].color = (c, c, c, 1)
    me.color_attributes.active_color = col

helms = {name: finish(name, design()) for name, design in (
    ('helm_round', armet), ('helm_pot', great_helm), ('helm_nasal', houndskull), ('helm_galea', galea)
)}
if '--blend' in args:
    bpy.ops.wm.save_as_mainfile(filepath=args[args.index('--blend')+1])

for o in helms.values():
    print(o.name, 'tris', sum(len(p.vertices) - 2 for p in o.data.polygons))

bpy.ops.object.select_all(action='DESELECT')
for o in helms.values(): o.select_set(True)
kw = dict(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_normals=True,
          export_texcoords=True, export_materials='EXPORT')
try: bpy.ops.export_scene.gltf(**kw, export_vertex_color='ACTIVE')
except TypeError: bpy.ops.export_scene.gltf(**kw, export_colors=True)
print('wrote', OUT)

# ---------------------------------------------------------------- optional Cycles CPU preview (safe beside the stream)
if PREVIEW:
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 48
    sc.render.resolution_x = sc.render.resolution_y = 640
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    import os
    hdr = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'web', 'assets', 'cc0', 'hdri', 'kloofendal_overcast_puresky_2k.hdr')
    env = w.node_tree.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(os.path.abspath(hdr))
    w.node_tree.links.new(env.outputs[0], w.node_tree.nodes['Background'].inputs[0])
    w.node_tree.nodes['Background'].inputs[1].default_value = 0.9
    for m in MATS.values():
        nt = m.node_tree; b = nt.nodes['Principled BSDF']
        vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
        mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'; mix.inputs[0].default_value = 1
        mix.inputs[6].default_value = b.inputs['Base Color'].default_value
        nt.links.new(vc.outputs[0], mix.inputs[7]); nt.links.new(mix.outputs[2], b.inputs['Base Color'])
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
    sun.data.energy = 3; sun.rotation_euler = (math.radians(55), 0, math.radians(-35))
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.lens = 85
    for name, (x, y, z) in {'front': (0.15, -1, 0.05), 'q34': (0.75, -0.7, 0.12), 'side': (1, 0.05, 0.02), 'back': (-0.5, 0.85, 0.2)}.items():
        cam.location = Vector((x, y, z)) * 0.9
        cam.rotation_euler = (Vector((0, 0, -0.02)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = f'{PREVIEW}-{name}.png'; bpy.ops.render.render(write_still=True)
