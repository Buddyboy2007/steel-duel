# Build the "Ashlar Coliseum" arena (web/models/coliseum-ashlar.glb): an original stone coliseum for ?map=ashlar.
#
#   ~/.local/bin/blender -b --python tools/blender/build_coliseum.py -- web/models/coliseum-ashlar.glb [preview.png]
#
# Everything here is procedural and original: the flagstones, the brick, the banner emblem (a ring of eight
# spurs round a disc, in our own colours) and the portcullis are generated from numbers in this file. No asset
# from any game is used. The fighting circle is the sim's: radius 7.0, wall at 7.65; the floor's top sits at 0.
#
# Blender is Z-up; the glTF exporter turns it to three.js Y-up (Blender -Y becomes three.js +Z).
import bpy, bmesh, math, random, sys
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else '/tmp/coliseum-ashlar.glb'
PREVIEW = argv[1] if len(argv) > 1 else None
TAU = math.tau
rng = random.Random(1187)
np.random.seed(1187)

R_WALL = 7.65          # inner face of the lower wall
H_LOW = 3.6            # lower tier height
R_UP = 8.7             # inner face of the upper tier
H_UP = 7.0             # top of the upper tier
GATES = [math.pi / 2, -math.pi / 2]   # Blender +Y / -Y: behind the fighters from a side-on camera
GATE_W, GATE_H = 2.5, 3.1

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ------------------------------------------------------------------ textures (numpy, packed into the GLB)
def value_noise(h, w, cells, octaves=4, seed=0):
    r = np.random.RandomState(seed); out = np.zeros((h, w)); amp = 1; tot = 0
    for o in range(octaves):
        c = cells * 2 ** o
        g = r.rand(c + 1, c + 1); g[-1, :] = g[0, :]; g[:, -1] = g[:, 0]   # tiles
        ys = np.linspace(0, c, h, endpoint=False); xs = np.linspace(0, c, w, endpoint=False)
        y0 = ys.astype(int); x0 = xs.astype(int); fy = ys - y0; fx = xs - x0
        fy = fy * fy * (3 - 2 * fy); fx = fx * fx * (3 - 2 * fx)
        a = g[y0][:, x0]; b = g[y0][:, x0 + 1]; cc = g[y0 + 1][:, x0]; d = g[y0 + 1][:, x0 + 1]
        top = a + (b - a) * fx[None, :]; bot = cc + (d - cc) * fx[None, :]
        out += amp * (top + (bot - top) * fy[:, None]); tot += amp; amp *= 0.5
    return out / tot

def to_image(name, rgb, alpha=None, non_color=False):
    h, w = rgb.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=alpha is not None)
    if non_color: img.colorspace_settings.name = 'Non-Color'   # before writing: changing it afterwards reloads the image blank
    a = alpha if alpha is not None else np.ones((h, w))
    px = np.dstack([np.clip(rgb, 0, 1), np.clip(a, 0, 1)[..., None]])[::-1]   # Blender images start at the bottom row
    img.pixels.foreach_set(px.astype(np.float32).ravel())
    img.pack(); img.file_format = 'JPEG' if alpha is None else 'PNG'
    return img

def normal_from_height(hgt, strength):
    gy, gx = np.gradient(hgt)
    n = np.dstack([-gx * strength, gy * strength, np.ones_like(hgt)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return n * 0.5 + 0.5

# byte images store sRGB-encoded values as-is (foreach_set does not linearise), so textures are authored in sRGB;
# vertex colour layers are float and linear, so they go through srgb2lin
def srgb2lin(c): c = np.asarray(c, float); return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)

def brick_maps(size=1024, tile_m=2.0, bw=0.40, bh=0.135, mortar=0.017, base=(0.47, 0.44, 0.40), seed=3):
    """A 2 m x 2 m tile of weathered limestone brick: per-brick tone, chipped arrises, soot toward the foot."""
    r = np.random.RandomState(seed); px = size / tile_m
    ys, xs = np.mgrid[0:size, 0:size] / px
    row = np.floor(ys / bh).astype(int); off = (row % 2) * bw * 0.5 + (r.rand(row.max() + 2)[row] * 0.08)
    col = np.floor((xs + off) / bw).astype(int)
    fx = ((xs + off) / bw) % 1; fy = (ys / bh) % 1
    mx = mortar / bw; my = mortar / bh
    edge = np.minimum(np.minimum(fx, 1 - fx) / mx, np.minimum(fy, 1 - fy) / my)
    chip = value_noise(size, size, 24, 3, seed + 1)
    face = np.clip((edge - 0.6 - (chip - 0.5) * 1.2) * 1.8, 0, 1)        # 0 in mortar, 1 on the brick face
    ncols = int(tile_m / bw) + 3; nrows = int(tile_m / bh) + 2
    tone = r.rand(nrows + 2, ncols + 2)
    t = tone[row % (nrows + 1), col % ncols]
    grain = value_noise(size, size, 16, 5, seed + 2)
    stain = value_noise(size, size, 3, 3, seed + 4)
    lum = 0.72 + 0.42 * t + 0.22 * (grain - 0.5) - 0.35 * np.clip(stain - 0.5, 0, 1)
    warm = np.dstack([base[0] * lum, base[1] * lum, base[2] * lum * (0.96 + 0.08 * t)])
    mortar_c = np.array([0.60, 0.57, 0.52])
    rgb = warm * face[..., None] + mortar_c * (1 - face[..., None]) * (0.8 + 0.4 * grain[..., None])
    hgt = face * 0.6 + grain * 0.25 + chip * 0.15 * face
    return rgb, normal_from_height(hgt, 7.0)

def stone_grain(size=512, seed=9):
    g = value_noise(size, size, 6, 6, seed); f = value_noise(size, size, 40, 2, seed + 1)
    v = 0.82 + 0.28 * (g - 0.5) + 0.10 * (f - 0.5)
    pits = (value_noise(size, size, 64, 1, seed + 2) > 0.86) * 0.12
    v = v - pits
    hgt = g * 0.5 + f * 0.4 - pits * 2
    return np.dstack([v, v, v]), normal_from_height(hgt, 5.0)

FLOOR_M = 16.4   # metres covered by the floor map (centred)
def floor_maps(size=2048, seed=13):
    """A unique, non-repeating floor: pale limestone grain, spreading gold/ochre and moss stains, hairline cracks."""
    r = np.random.RandomState(seed)
    g = value_noise(size, size, 60, 5, seed); f = value_noise(size, size, 400, 2, seed + 1)
    v = 0.84 + 0.20 * (g - 0.5) + 0.10 * (f - 0.5)
    pits = (value_noise(size, size, 640, 1, seed + 2) > 0.84) * 0.10
    rgb = np.dstack([v * 0.93, v * 0.89, v * 0.80]) - pits[..., None]
    hgt = g * 0.5 + f * 0.4 - pits * 2
    def stain(cells, oct_, sd, lo, hi):
        n = value_noise(size, size, cells, oct_, sd); return np.clip((n - lo) / (hi - lo), 0, 1)
    gold = stain(7, 5, seed + 3, 0.56, 0.70) * (0.75 + 0.5 * value_noise(size, size, 90, 2, seed + 4))
    moss = stain(9, 5, seed + 5, 0.60, 0.74) * (0.6 + 0.8 * value_noise(size, size, 120, 2, seed + 6))
    dirt = stain(7, 5, seed + 7, 0.48, 0.73)
    gold = np.clip(gold, 0, 1)[..., None]; moss = np.clip(moss, 0, 1)[..., None]; dirt = dirt[..., None]
    rgb = rgb * (1 - 0.62 * gold) + np.array([0.70, 0.56, 0.24]) * 0.62 * gold
    rgb = rgb * (1 - 0.55 * moss) + np.array([0.42, 0.44, 0.20]) * 0.55 * moss
    rgb = rgb * (1 - 0.32 * dirt)
    # hairline cracks: short wandering polylines
    crack = np.zeros((size, size))
    for _ in range(220):
        x, y = r.rand(2) * size; ang = r.rand() * TAU; steps = r.randint(20, 90)
        for _s in range(steps):
            ang += r.uniform(-0.5, 0.5); x += math.cos(ang) * 2.2; y += math.sin(ang) * 2.2
            xi, yi = int(x) % size, int(y) % size
            crack[yi, xi] = 1; crack[yi, (xi + 1) % size] = 0.5
            if r.rand() < 0.04: ang += r.choice((-1, 1)) * 0.9
    rgb = rgb * (1 - 0.45 * crack[..., None]); hgt = hgt - crack * 0.8
    return np.clip(rgb, 0, 1), normal_from_height(hgt, 4.0)

def banner_map(w=256, h=768, seed=21):
    """Our own standard: worn ochre cloth, an oxblood border, a ring of eight spurs round a disc, a chevron below."""
    r = np.random.RandomState(seed)
    ys, xs = np.mgrid[0:h, 0:w].astype(float)
    u = xs / w; v = ys / h
    ochre = np.array([0.69, 0.52, 0.17]); blood = np.array([0.33, 0.07, 0.06]); dark = np.array([0.16, 0.10, 0.06])
    weave = 0.92 + 0.08 * (np.sin(xs * 1.9) * np.sin(ys * 1.7))
    n = value_noise(h, w, 8, 4, seed)
    rgb = ochre[None, None, :] * (weave * (0.82 + 0.3 * n))[..., None]
    border = (u < 0.07) | (u > 0.93) | (v < 0.035)
    inner = ((u > 0.105) & (u < 0.125)) | ((u > 0.875) & (u < 0.895))
    rgb[border | inner] = blood * (0.8 + 0.4 * n[border | inner])[..., None]
    cx, cy = 0.5 * w, 0.30 * h; dx = xs - cx; dy = ys - cy; rr = np.hypot(dx, dy); ang = np.arctan2(dy, dx)
    disc = rr < 0.13 * w
    ring = (rr > 0.20 * w) & (rr < 0.245 * w)
    spur_a = np.abs(((ang / TAU * 8) % 1) - 0.5) * 2               # 1 between spurs, 0 on a spur
    spurs = (rr > 0.245 * w) & (rr < 0.40 * w) & (spur_a < 0.18 * (1 - (rr - 0.245 * w) / (0.16 * w)))
    emblem = disc | ring | spurs
    rgb[emblem] = blood * (0.85 + 0.3 * n[emblem])[..., None]
    chev = (np.abs(u - 0.5) < 0.30) & (np.abs((v - 0.55) - np.abs(u - 0.5) * 0.55) < 0.022)
    chev |= (np.abs(u - 0.5) < 0.30) & (np.abs((v - 0.62) - np.abs(u - 0.5) * 0.55) < 0.022)
    rgb[chev] = blood * (0.85 + 0.3 * n[chev])[..., None]
    grime = np.clip((v - 0.55) * 1.6, 0, 1) * (0.5 + 0.5 * value_noise(h, w, 5, 3, seed + 3))
    rgb = rgb * (1 - 0.55 * grime[..., None]) + dark * 0.55 * grime[..., None]
    fade = value_noise(h, w, 4, 3, seed + 5)
    rgb = rgb * (0.9 + 0.2 * fade[..., None])
    # swallowtail and frayed hem in the alpha
    tail = v > 0.86 + 0.12 * np.abs(u - 0.5) * 2 * -1 + 0.12 - 0.24 * np.abs(u - 0.5) * 2
    notch = (v > 0.86) & (v - 0.86 > (0.5 - np.abs(u - 0.5)) * 0.28)
    fray = value_noise(h, w, 60, 1, seed + 7) > 0.55
    alpha = np.ones((h, w))
    alpha[notch] = 0
    alpha[(v > 0.97) & fray] = 0
    return rgb, alpha

# ------------------------------------------------------------------ materials
def material(name, *, color=(0.8, 0.8, 0.8), rough=0.9, metal=0.0, img=None, nrm=None, nstrength=1.0,
             vcol=False, alpha=None, double=False, emit=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = rough; bsdf.inputs['Metallic'].default_value = metal
    col_out = None
    if img:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = img; col_out = t.outputs['Color']
        if alpha:
            nt.links.new(t.outputs['Alpha'], bsdf.inputs['Alpha']); m.blend_method = 'CLIP'; m.alpha_threshold = 0.5
    if vcol:
        ca = nt.nodes.new('ShaderNodeVertexColor'); ca.layer_name = 'Col'
        if col_out is not None:
            mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
            mix.inputs['Factor'].default_value = 1.0
            nt.links.new(col_out, mix.inputs[6]); nt.links.new(ca.outputs['Color'], mix.inputs[7]); col_out = mix.outputs[2]
        else: col_out = ca.outputs['Color']
    if col_out is not None: nt.links.new(col_out, bsdf.inputs['Base Color'])
    if nrm:
        tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = nrm
        nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = nstrength
        nt.links.new(tn.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    if emit:
        bsdf.inputs['Emission Color'].default_value = (*srgb2lin(color), 1); bsdf.inputs['Emission Strength'].default_value = emit
    m.use_backface_culling = not double
    return m

brick_c, brick_n = brick_maps()
grain_c, grain_n = stone_grain()
ban_c, ban_a = banner_map()
floor_c, floor_n = floor_maps()
IMG = dict(brick=to_image('ashlar_brick', brick_c), brickN=to_image('ashlar_brick_n', brick_n, non_color=True),
           grain=to_image('ashlar_grain', grain_c), grainN=to_image('ashlar_grain_n', grain_n, non_color=True),
           banner=to_image('ashlar_banner', ban_c, alpha=ban_a),
           floor=to_image('ashlar_floor', floor_c), floorN=to_image('ashlar_floor_n', floor_n, non_color=True),
           dressed=to_image('ashlar_dressed', grain_c * np.array([0.80, 0.76, 0.68])))
MAT = dict(
    flag=material('flagstone', img=IMG['floor'], nrm=IMG['floorN'], nstrength=0.7, vcol=True, rough=0.86),
    grout=material('grout', color=(0.075, 0.068, 0.058), rough=1.0),
    brass=material('worn_brass', color=(0.42, 0.31, 0.12), rough=0.5, metal=0.6, vcol=True),
    brick=material('brick', img=IMG['brick'], nrm=IMG['brickN'], nstrength=0.9, vcol=True, rough=0.93, double=True),
    dressed=material('dressed_stone', img=IMG['dressed'], nrm=IMG['grainN'], vcol=True, rough=0.9, double=True),
    sky=material('arcade_sky', color=(0.66, 0.69, 0.73), emit=0.9, rough=1.0, double=True),
    recess=material('recess', color=(0.012, 0.011, 0.010), rough=1.0, double=True),
    iron=material('iron', color=(0.07, 0.065, 0.06), rough=0.62, metal=0.8, double=True),
    banner=material('banner_cloth', img=IMG['banner'], alpha=True, rough=0.95, double=True),
)

def obj(name, bm, mats):
    if not bm.loops.layers.color:
        c = bm.loops.layers.color.new('Col')
        for f in bm.faces:
            for lp in f.loops: lp[c] = (1, 1, 1, 1)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    if me.color_attributes: me.color_attributes.active_color_name = me.color_attributes[0].name
    for m in mats: me.materials.append(m)
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o)
    for p in me.polygons: p.use_smooth = False
    return o

def hsv(h, s, v):
    import colorsys; return colorsys.hsv_to_rgb(h % 1, max(0, min(1, s)), max(0, min(1, v)))

# ------------------------------------------------------------------ the floor: flagstones in concentric courses
def build_floor():
    bm = bmesh.new(); col = bm.loops.layers.color.new('Col'); uv = bm.loops.layers.uv.new('UVMap')
    gap = 0.009
    moss = lambda x, y: (math.sin(x * 1.3 + 2) * math.sin(y * 1.1 - 1) + math.sin(x * 0.37 - y * 0.53) * 0.8)
    inlays = [2.90, 5.20, 7.02]
    # course edges: a medallion, then ~0.5 m courses with the brass inlays falling in the joints between them
    edges = [0, 0.95]
    while edges[-1] < R_WALL - 0.05:
        nxt = edges[-1] + rng.uniform(0.44, 0.56)
        for r in inlays:
            if edges[-1] < r - 0.05 < nxt + 0.2: nxt = r - 0.05
        edges.append(min(nxt, R_WALL + 0.12))
        if any(abs(edges[-1] - (r - 0.05)) < 1e-6 for r in inlays): edges.append(edges[-1] + 0.10)   # the inlay course
    def put_stone(r0, r1, a0, a1, color_fn, lift, mat_i=0):
        segs = max(2, int(math.ceil((a1 - a0) * r1 / 0.12)))
        ga0, ga1 = gap / max(r0, 0.3) / 2, gap / r1 / 2
        outer = [(r1 - gap / 2, a0 + ga1 + (a1 - a0 - 2 * ga1) * i / segs) for i in range(segs + 1)]
        inner = [(max(r0 + gap / 2, 0.0), a1 - ga0 - (a1 - a0 - 2 * ga0) * i / segs) for i in range(segs + 1)]
        ring = outer + inner
        tilt = (rng.uniform(-1, 1) * 0.004, rng.uniform(-1, 1) * 0.004)
        cr, ca = (r0 + r1) / 2, (a0 + a1) / 2; cx, cy = cr * math.cos(ca), cr * math.sin(ca)
        z = lambda x, y: lift + tilt[0] * (x - cx) + tilt[1] * (y - cy)
        top = [bm.verts.new((r * math.cos(a), r * math.sin(a), z(r * math.cos(a), r * math.sin(a)))) for r, a in ring]
        bot = [bm.verts.new((v.co.x, v.co.y, -0.05)) for v in top]
        c = bm.verts.new((cx, cy, z(cx, cy) + 0.0015))
        base = color_fn(cx, cy)
        for i in range(len(top)):
            j = (i + 1) % len(top)
            f = bm.faces.new((c, top[i], top[j])); f.material_index = mat_i
            for lp in f.loops:
                p = lp.vert.co
                edge = lp.vert is not c
                m = max(0, moss(p.x, p.y)) * (0.35 if edge else 0.05) * (0.4 + 0.6 * min(1, math.hypot(p.x, p.y) / 7))
                wear = 1.02 if not edge else .88
                rgb = [base[k] * wear for k in range(3)]
                rgb = [rgb[0] * (1 - m) + 0.16 * m, rgb[1] * (1 - m) + 0.20 * m, rgb[2] * (1 - m) + 0.09 * m]
                lp[col] = (*srgb2lin(rgb), 1); lp[uv].uv = (p.x / FLOOR_M + 0.5, p.y / FLOOR_M + 0.5)
            s = bm.faces.new((top[j], top[i], bot[i], bot[j])); s.material_index = mat_i
            for lp in s.loops:
                lp[col] = (*srgb2lin([base[0] * 0.6, base[1] * 0.6, base[2] * 0.6]), 1); lp[uv].uv = (lp.vert.co.x / FLOOR_M + 0.5, lp.vert.co.y / FLOOR_M + 0.5 + lp.vert.co.z * 0.02)
    def limestone(x, y):
        t = rng.random()
        return hsv(0.10 + rng.uniform(-0.02, 0.02), 0.05 + 0.06 * t, 0.86 + 0.12 * rng.random() - 0.05 * (math.hypot(x, y) / 7))
    for k in range(len(edges) - 1):
        r0, r1 = edges[k], edges[k + 1]
        is_inlay = r1 - r0 < 0.11
        if r0 == 0:   # the medallion: a disc of darker stone with a brass ring let into it
            put_stone(0, r1, 0, TAU, lambda x, y: hsv(0.09, 0.10, 0.74), 0.0)
            continue
        if is_inlay:
            n = max(12, int(TAU * r1 / 0.9))
            for i in range(n):
                a0 = i / n * TAU; a1 = (i + 1) / n * TAU
                if rng.random() < 0.12:   # a few strips have worn away to the bed
                    put_stone(r0, r1, a0, a1, lambda x, y: hsv(0.08, 0.15, 0.30), -0.006); continue
                put_stone(r0, r1, a0, a1, lambda x, y: hsv(0.11, 0.50 + 0.15 * rng.random(), 0.85 + 0.15 * rng.random()), -0.001, 1)
            continue
        L = rng.uniform(0.55, 0.8); n = max(6, round(TAU * (r0 + r1) / 2 / L))
        cuts = sorted(((i + rng.uniform(-0.28, 0.28)) / n * TAU + k * 0.37) for i in range(n))
        for i in range(n):
            a0 = cuts[i]; a1 = cuts[(i + 1) % n] + (TAU if i == n - 1 else 0)
            put_stone(r0, r1, a0, a1, limestone, rng.uniform(-0.003, 0.004))
    o = obj('ashlar_floor', bm, [MAT['flag'], MAT['brass']])
    me = o.data; me.color_attributes.active_color_name = 'Col'
    # grout bed under the stones
    gb = bmesh.new(); bmesh.ops.create_circle(gb, cap_ends=True, radius=R_WALL + 0.2, segments=128)
    for v in gb.verts: v.co.z = -0.012
    obj('ashlar_grout', gb, [MAT['grout']])
    # medallion inlay: a brass ring with eight short bars, our own mark
    mb = bmesh.new(); mc = mb.loops.layers.color.new('Col')
    def flat_quad(pts, z, c):
        vs = [mb.verts.new((x, y, z)) for x, y in pts]; f = mb.faces.new(vs)
        for lp in f.loops: lp[mc] = (*srgb2lin(c), 1)
    for i in range(64):
        a0, a1 = i / 64 * TAU, (i + 1) / 64 * TAU
        for ra, rb in ((0.60, 0.66), (0.28, 0.31)):
            flat_quad([(ra * math.cos(a0), ra * math.sin(a0)), (rb * math.cos(a0), rb * math.sin(a0)),
                       (rb * math.cos(a1), rb * math.sin(a1)), (ra * math.cos(a1), ra * math.sin(a1))], 0.0021,
                      hsv(0.11, 0.5, 0.5 + 0.3 * rng.random()))
    for i in range(8):
        a = i / 8 * TAU + TAU / 16; ca, sa = math.cos(a), math.sin(a); w = 0.025
        p = lambda r, s: (r * ca - s * w * sa, r * sa + s * w * ca)
        flat_quad([p(0.34, -1), p(0.56, -1), p(0.56, 1), p(0.34, 1)], 0.0021, hsv(0.11, 0.5, 0.6))
    mo = obj('ashlar_medallion', mb, [MAT['brass']]); mo.data.color_attributes.active_color_name = 'Col'

# ------------------------------------------------------------------ walls
def ring_wall(name, r, z0, z1, mat, segs=256, tile=2.0, inward=True, skip=None):
    """The inner face of a cylinder wall, UVs in metres/tile so the brick keeps its size on every tier."""
    bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap'); col = bm.loops.layers.color.new('Col')
    rows = [z0, z1]
    for i in range(segs):
        a0, a1 = i / segs * TAU, (i + 1) / segs * TAU
        if skip and skip((a0 + a1) / 2): continue
        zs = [z0] + [z for z in (0.35, 0.8, 1.4) if z0 + 0.05 < z < z1 - 0.05] + [z1]
        for zi in range(len(zs) - 1):
            za, zb = zs[zi], zs[zi + 1]
            vs = [bm.verts.new((r * math.cos(a0), r * math.sin(a0), za)), bm.verts.new((r * math.cos(a1), r * math.sin(a1), za)),
                  bm.verts.new((r * math.cos(a1), r * math.sin(a1), zb)), bm.verts.new((r * math.cos(a0), r * math.sin(a0), zb))]
            f = bm.faces.new(vs if not inward else vs[::-1])
            for lp in f.loops:
                p = lp.vert.co; a = math.atan2(p.y, p.x) % TAU
                if i == segs - 1 and a < 1e-6: a = TAU
                if a > a1 + 1e-6: a -= TAU
                lp[uv].uv = (a * r / tile, p.z / tile)
                grime = 0.62 + 0.38 * min(1, max(0, p.z - z0) / 1.4) if z0 < 0.5 else 0.9 + 0.1 * (p.z - z0) / max(0.01, z1 - z0)
                streak = 0.88 + 0.12 * math.sin(a * 23.0 + math.sin(a * 7.0) * 2) * math.sin(a * 5.0 + 1)
                g = grime * streak
                lp[col] = (*srgb2lin((g, g * 0.985, g * 0.96)), 1)
    return obj(name, bm, [mat])

def annulus(name, r0, r1, z, mat, segs=256, up=True, skip=None):
    bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap'); col = bm.loops.layers.color.new('Col')
    for i in range(segs):
        a0, a1 = i / segs * TAU, (i + 1) / segs * TAU
        if skip and skip((a0 + a1) / 2): continue
        vs = [bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for r, a in ((r0, a0), (r1, a0), (r1, a1), (r0, a1))]
        f = bm.faces.new(vs if up else vs[::-1])
        for lp in f.loops: lp[uv].uv = (lp.vert.co.x / 1.6, lp.vert.co.y / 1.6); lp[col] = (*srgb2lin(hsv(0.1, 0.04, 0.92)), 1)
    o = obj(name, bm, [mat]); o.data.color_attributes.active_color_name = 'Col'; return o

def band(name, r, z0, z1, depth, mat, segs=256, skip=None):
    """A projecting course (plinth, string course, cornice): front face, top and underside."""
    o = ring_wall(name + '_face', r - depth, z0, z1, mat, segs, tile=1.6, skip=skip)
    annulus(name + '_top', r - depth, r + 0.02, z1, MAT['dressed'], segs, skip=skip)
    annulus(name + '_under', r - depth, r + 0.02, z0, MAT['dressed'], segs, up=False, skip=skip)
    return o

GATE_HALF = GATE_W / 2 + 0.70   # the gate face replaces the wall over this half-width (arc length)
def gate_s(a):
    """Arc length from the nearest gate centre."""
    return min((abs(math.remainder(a - g, TAU)) * R_WALL for g in GATES))
def in_gate(a, pad=0.0):
    return gate_s(a) < GATE_HALF + pad

def arch_outline(w, h, n=14):
    """Rectangle with a round head, in the wall plane: (s, z) with s across, z up from the sill."""
    rr = w / 2; spring = h - rr
    pts = [(-rr, 0), (rr, 0), (rr, spring)]
    pts += [(rr * math.cos(t), spring + rr * math.sin(t)) for t in (i / n * math.pi for i in range(1, n))]
    pts += [(-rr, spring)]
    return pts

def place(a, r, s, z):
    """A point wrapped onto the cylinder of radius r: s is arc length from angle a, z the height."""
    t = a + s / r
    return Vector((r * math.cos(t), r * math.sin(t), z))

def place_flat(a, d, s, z):
    """A point on the flat plane d out along angle a: s along the tangent (for the straight gate passage)."""
    c, sn = math.cos(a), math.sin(a)
    return Vector((d * c - s * sn, d * sn + s * c, z))

def arch_window(bm, mats_i, a, r, sill, w, h, frame=0.11, proud=0.05):
    """Dressed-stone surround and reveal, with a recess in the lower tier only."""
    rec, dressed = mats_i
    pts = arch_outline(w, h)
    if rec is not None:
        vs = [bm.verts.new(place(a, r - 0.004, s, sill + z)) for s, z in pts]
        f = bm.faces.new(vs[::-1]); f.material_index = rec
    # surround: voussoir blocks round the head, jambs down the sides
    o = arch_outline(w + 2 * frame, h + frame)
    inn = pts
    # quads between the inner arch and the outer arch (same point count), every edge but the sill
    for i in range(1, len(inn)):
        j = (i + 1) % len(inn)
        q = [place(a, r - proud, *inn[i]), place(a, r - proud, *inn[j]), place(a, r - proud, *o[j]), place(a, r - proud, *o[i])]
        q = [Vector((p.x, p.y, p.z + sill)) for p in q]
        fv = [bm.verts.new(p) for p in q]; ff = bm.faces.new(fv); ff.material_index = dressed
        # reveal: the thickness of the frame back to the wall
        for p0, p1 in ((q[0], q[1]),):
            depth = -0.004 if rec is not None else 0.32
            back0 = place(a, r + depth, *inn[i]); back1 = place(a, r + depth, *inn[j])
            back0.z += sill; back1.z += sill
            rv = [bm.verts.new(p) for p in (p1, p0, back0, back1)]; fr = bm.faces.new(rv); fr.material_index = dressed
    # sill
    sw = w / 2 + frame + 0.05
    box(bm, dressed, a, r, -sw, sw, sill - 0.12, sill, proud + 0.07)

def box(bm, mi, a, r, s0, s1, z0, z1, depth, flat=False):
    """A box standing proud of the wall by depth, between tangent offsets s0..s1 and heights z0..z1."""
    P = lambda s, z, d: bm.verts.new((place_flat if flat else place)(a, r - d, s, z))
    v = [P(s0, z0, 0), P(s1, z0, 0), P(s1, z1, 0), P(s0, z1, 0), P(s0, z0, depth), P(s1, z0, depth), P(s1, z1, depth), P(s0, z1, depth)]
    for q in ((4, 5, 6, 7), (7, 6, 2, 3), (4, 0, 1, 5), (5, 1, 2, 6), (0, 4, 7, 3)):
        f = bm.faces.new([v[k] for k in q]); f.material_index = mi


def build_arcade(slots, sill, width, height):
    """Masonry around real openings, continuous across neighboring window bays."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    col = bm.loops.layers.color.new('Col')
    half_bay = TAU * R_UP / (2 * slots)
    arch = sorted(arch_outline(width, height)[2:])
    for i in range(slots):
        a = (i + 0.25) * TAU / slots

        def course(left, right, low, high):
            coords = [(left, low[0]), (right, low[1]), (right, high[1]), (left, high[0])]
            face = bm.faces.new([bm.verts.new(place(a, R_UP, s, z)) for s, z in coords[::-1]])
            for loop, (s, z) in zip(face.loops, coords[::-1]):
                loop[uv].uv = ((a * R_UP + s) / 2, z / 2)
                tone = .77 + .17 * (z - H_LOW) / (H_UP - H_LOW) + .06 * math.sin(a * 13 + z)
                loop[col] = (*srgb2lin((tone, tone * .99, tone * .98)), 1)

        course(-half_bay, -width / 2, (H_LOW, H_LOW), (H_UP, H_UP))
        course(width / 2, half_bay, (H_LOW, H_LOW), (H_UP, H_UP))
        for (s0, z0), (s1, z1) in zip(arch, arch[1:]):
            course(s0, s1, (sill + z0, sill + z1), (H_UP, H_UP))
            course(s0, s1, (H_LOW, H_LOW), (sill, sill))
    obj('ashlar_wall_up', bm, [MAT['brick']])


def build_walls():
    ring_wall('ashlar_wall_low', R_WALL, -0.05, H_LOW, MAT['brick'], skip=in_gate)
    band('ashlar_plinth', R_WALL, -0.05, 0.42, 0.07, MAT['dressed'], skip=lambda a: gate_s(a) < GATE_W / 2 + 0.05)
    band('ashlar_string', R_WALL, H_LOW - 0.22, H_LOW, 0.22, MAT['dressed'])
    annulus('ashlar_walk', R_WALL, R_UP, H_LOW, MAT['dressed'])
    up_slots, upper_sill = 40, H_LOW + 0.55
    build_arcade(up_slots, upper_sill, 0.78, 2.15)
    band('ashlar_cornice', R_UP, H_UP - 0.25, H_UP, 0.20, MAT['dressed'])
    # parapet with merlons
    bm = bmesh.new()
    n = 72
    for i in range(n):
        a = i / n * TAU
        box(bm, 0, a, R_UP + 0.1, -0.32, 0.32, H_UP, H_UP + (0.55 if i % 2 == 0 else 0.22), 0.42)
    obj('ashlar_merlons', bm, [MAT['dressed']])
    # windows: blind arches on the lower tier between the banners; open-looking arcades above
    bm = bmesh.new(); low_slots = 24
    for i in range(low_slots):
        a = (i + 0.5) / low_slots * TAU
        if in_gate(a, 0.6): continue
        if i % 2 == 0: arch_window(bm, (0, 1), a, R_WALL, 1.55, 0.62, 1.45)
    for i in range(up_slots):
        a = (i + 0.25) / up_slots * TAU
        arch_window(bm, (None, 1), a, R_UP, upper_sill, 0.78, 2.15, frame=0.12, proud=0.06)
    obj('ashlar_windows', bm, [MAT['recess'], MAT['dressed']])

# ------------------------------------------------------------------ banners on the lower wall
def build_banners():
    bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap')
    ib = bmesh.new()
    n = 24; W, H, top = 0.92, 2.55, H_LOW - 0.30
    for i in range(n):
        a = (i + 0.5) / n * TAU
        if i % 2 == 0 or in_gate(a, 0.9): continue
        ph = rng.random() * TAU
        cols, rows = 8, 18
        grid = []
        for yi in range(rows + 1):
            row = []
            for xi in range(cols + 1):
                u, v = xi / cols, yi / rows
                fold = 0.035 * math.sin(u * TAU * 2.0 + ph) * (0.35 + 0.65 * v) + 0.012 * math.sin(u * TAU * 5 + ph * 2)
                belly = 0.05 * v * v
                p = place(a, R_WALL - 0.09 - fold - belly, (u - 0.5) * W * (1 - 0.04 * v), top - v * H)
                row.append(bm.verts.new(p))
            grid.append(row)
        for yi in range(rows):
            for xi in range(cols):
                f = bm.faces.new((grid[yi][xi], grid[yi + 1][xi], grid[yi + 1][xi + 1], grid[yi][xi + 1]))
                for lp, (uu, vv) in zip(f.loops, ((xi, yi), (xi, yi + 1), (xi + 1, yi + 1), (xi + 1, yi))):
                    lp[uv].uv = (uu / cols, 1 - vv / rows)
        # the hanging rod with ball finials, on two brackets
        L = W / 2 + 0.12
        box(ib, 0, a, R_WALL - 0.05, -L, L, top + 0.02, top + 0.07, 0.07)
        for s in (-L + 0.02, L - 0.06):
            box(ib, 0, a, R_WALL, s, s + 0.04, top + 0.0, top + 0.14, 0.12)
    obj('ashlar_banners', bm, [MAT['banner']])
    obj('ashlar_banner_rods', ib, [MAT['iron']])

# ------------------------------------------------------------------ the gates: an arched passage closed by a portcullis
def build_gates():
    for gi, g in enumerate(GATES):
        bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap')
        pts = arch_outline(GATE_W, GATE_H, 20)
        depth = 2.2
        mouth = lambda sv: math.sqrt(R_WALL * R_WALL - sv * sv) - 0.01   # where the flat passage meets the curved wall
        # passage lining: brick, straight back from the wall face
        for i in range(1, len(pts)):
            j = (i + 1) % len(pts)
            p0, p1 = pts[i], pts[j]
            q = [place_flat(g, mouth(p0[0]), *p0), place_flat(g, mouth(p1[0]), *p1),
                 place_flat(g, R_WALL + depth, *p1), place_flat(g, R_WALL + depth, *p0)]
            f = bm.faces.new([bm.verts.new(p) for p in q][::-1])
            run = math.hypot(p1[0] - p0[0], p1[1] - p0[1]); u0 = sum(math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]) for k in range(1, i))
            for lp, (uu, vv) in zip(f.loops, ((u0, 0), (u0, depth), (u0 + run, depth), (u0 + run, 0))):
                lp[uv].uv = (uu / 2, vv / 2)
        obj(f'ashlar_gate{gi}_tunnel', bm, [MAT['brick']])
        # the far end: dark, so the passage reads deep; a floor in the passage
        bm = bmesh.new()
        f = bm.faces.new([bm.verts.new(place_flat(g, R_WALL + depth, s_, z)) for s_, z in pts]); f.material_index = 0
        fl = [place_flat(g, mouth(-GATE_W / 2), -GATE_W / 2, 0.0), place_flat(g, R_WALL + depth, -GATE_W / 2, 0.0),
              place_flat(g, R_WALL + depth, GATE_W / 2, 0.0), place_flat(g, mouth(GATE_W / 2), GATE_W / 2, 0.0)]
        f = bm.faces.new([bm.verts.new(p) for p in fl]); f.material_index = 1
        obj(f'ashlar_gate{gi}_dark', bm, [MAT['recess'], MAT['grout']])
        # the wall face round the opening: a fine grid on the cylinder over exactly the segments the wall skipped,
        # keeping only cells wholly outside the arch (the stepped edge hides behind the jambs and voussoirs)
        bm = bmesh.new(); uvb = bm.loops.layers.uv.new('UVMap')
        rr = GATE_W / 2; spring = GATE_H - rr
        outside = lambda sv, z: abs(sv) >= rr or (z >= spring and math.hypot(sv, z - spring) >= rr)
        segs = 256; zs = [-0.05 + k * 0.05 for k in range(int((H_LOW + 0.05) / 0.05) + 1)]; zs[-1] = H_LOW
        for i in range(segs):
            a0, a1 = i / segs * TAU, (i + 1) / segs * TAU
            if abs(math.remainder((a0 + a1) / 2 - g, TAU)) * R_WALL >= GATE_HALF: continue
            for c in range(4):
                b0, b1 = a0 + (a1 - a0) * c / 4, a0 + (a1 - a0) * (c + 1) / 4
                s0, s1 = math.remainder(b0 - g, TAU) * R_WALL, math.remainder(b1 - g, TAU) * R_WALL
                for k in range(len(zs) - 1):
                    z0, z1 = zs[k], zs[k + 1]
                    if not all(outside(sv, z) for sv in (s0, s1) for z in (z0, z1)): continue
                    q = [(s0, z0), (s0, z1), (s1, z1), (s1, z0)]
                    f = bm.faces.new([bm.verts.new(place(g, R_WALL, sv, z)) for sv, z in q])
                    for lp, (sv, z) in zip(f.loops, q): lp[uvb].uv = (((g + sv / R_WALL) % TAU) * R_WALL / 2, z / 2)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        obj(f'ashlar_gate{gi}_face', bm, [MAT['brick']])
        bm = bmesh.new()
        nv = 15; rr = GATE_W / 2; spring = GATE_H - rr
        for k in range(nv):
            t0, t1 = k / nv * math.pi, (k + 1) / nv * math.pi
            gapv = 0.012
            r_in, r_out = rr, rr + (0.42 if k == nv // 2 else 0.34)
            quad = [(r_in * math.cos(t0 + gapv), spring + r_in * math.sin(t0 + gapv)), (r_out * math.cos(t0 + gapv), spring + r_out * math.sin(t0 + gapv)),
                    (r_out * math.cos(t1 - gapv), spring + r_out * math.sin(t1 - gapv)), (r_in * math.cos(t1 - gapv), spring + r_in * math.sin(t1 - gapv))]
            d = 0.09 if k == nv // 2 else 0.06
            front = [bm.verts.new(place(g, R_WALL - d, *p)) for p in quad]
            back = [bm.verts.new(place(g, R_WALL, *p)) for p in quad]
            bm.faces.new(front[::-1])
            for i in range(4):
                j = (i + 1) % 4; bm.faces.new((front[i], front[j], back[j], back[i]))
        for sgn in (-1, 1):   # jamb blocks
            z = 0.0
            while z < spring - 0.05:
                hgt = min(0.42 + rng.uniform(-0.06, 0.06), spring - z)
                wdt = 0.34 if int(z / 0.4) % 2 == 0 else 0.26
                s0, s1 = (GATE_W / 2, GATE_W / 2 + wdt) if sgn > 0 else (-GATE_W / 2 - wdt, -GATE_W / 2)
                box(bm, 0, g, R_WALL, s0, s1, z + 0.006, z + hgt - 0.006, 0.06)
                z += hgt
        o = obj(f'ashlar_gate{gi}_arch', bm, [MAT['dressed']])
        # the portcullis, lowered, set 0.35 m into the passage; bars cast the shadows that sell it
        bm = bmesh.new()
        dz = R_WALL + 0.35
        def bar(s0, s1, z0, z1, d=0.06):
            box(bm, 0, g, dz, s0, s1, z0, z1, d, flat=True)
        for k in range(11):
            s = -GATE_W / 2 + 0.12 + k * (GATE_W - 0.24) / 10
            zt = GATE_H if abs(s) < 1e-6 else spring + math.sqrt(max(0.0, rr * rr - s * s))
            bar(s - 0.028, s + 0.028, -0.18, zt - 0.02, 0.07)
            # spike tip below the bottom rail
        for zz in (0.22, 0.85, 1.5, 2.15, 2.75):
            half_w = GATE_W / 2 if zz < spring else math.sqrt(max(0.0, rr * rr - (zz - spring) ** 2))
            bar(-half_w + 0.02, half_w - 0.02, zz - 0.035, zz + 0.035, 0.05)
        obj(f'ashlar_gate{gi}_portcullis', bm, [MAT['iron']])

def build_masonry():
    """Layer the ring wall with pier blocks, carved reliefs and stone wardens beside the gates."""
    cut_stone = material('cut sandstone', color=(.47, .425, .35), rough=.94, vcol=True)
    aged_stone = material('weathered statue', color=(.46, .43, .36), rough=.96, vcol=True)
    bm = bmesh.new()
    layer = bm.loops.layers.color.new('Col')
    for i in range(16):
        a = (i+.13) / 16 * TAU
        if in_gate(a, .55):
            continue
        for width, low, high, depth in [(.31, .03, .26, .26), (.24, .26, .45, .19),
                                        (.17, .45, H_LOW-.49, .14), (.24, H_LOW-.49, H_LOW-.31, .23)]:
            box(bm, 0, a, R_WALL, -width, width, low, high, depth)
        for j in range(1, 6):
            y = .45 + j * .43
            box(bm, 0, a, R_WALL, -.175, .175, y, y+.04, .153)
    for face in bm.faces:
        for loop in face.loops:
            z = loop.vert.co.z
            tint = .72 + .22 * min(1, max(0, z) / 2.5)
            loop[layer] = (tint, tint*.98, tint*.93, 1)
    obj('ashlar_masonry_piers', bm, [cut_stone])

    bm = bmesh.new(); layer = bm.loops.layers.color.new('Col')
    rng = random.Random(906)
    for gate in GATES:
        for offset in (-.27, .27):
            a = gate + offset
            r = R_WALL - .13
            box(bm, 0, a, r, -.36, .36, .02, .19, .47)
            box(bm, 0, a, r, -.29, .29, .19, .38, .40)
            # A hooded sandstone figure with a pleated robe and a worn shield in front.
            center_r = r-.20
            rings = []
            for z, width, depth in [(.38,.23,.14), (.61,.205,.13), (.99,.168,.112),
                                    (1.30,.14,.108), (1.64,.22,.111), (1.72,.14,.103),
                                    (1.76,.089,.084), (1.94,.108,.100), (2.08,.056,.063), (2.118,.012,.014)]:
                ring = []
                for k in range(16):
                    u = k/16 * TAU
                    scallop = 1 + .11 * math.cos(u*6) if z < 1.5 else 1
                    ring.append(bm.verts.new(place(a, center_r + math.cos(u)*depth*scallop,
                                                  math.sin(u)*width*scallop, z)))
                rings.append(ring)
            for band0, band1 in zip(rings,rings[1:]):
                for k in range(16):
                    j = (k+1)%16
                    bm.faces.new((band0[k],band0[j],band1[j],band1[k]))
            for width, low, high, stand in [(.16,.89,1.48,.29), (.12,.80,.90,.27), (.12,1.47,1.56,.26)]:
                box(bm, 0, a, center_r, -width+.05, width+.05, low, high, stand)
            box(bm, 0, a, center_r-.29, .015, .085, 1.13, 1.23, .025)  # worn relief on shield
            box(bm, 0, a, center_r, -.22, -.19, .49, 1.58, .205)       # stone sword
            box(bm, 0, a, center_r, -.27, -.145, 1.40, 1.445, .22)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for face in bm.faces:
        shade = rng.uniform(.84, .97)
        for loop in face.loops:
            z = loop.vert.co.z
            stain = shade * (.77 + .23 * min(1, z/1.7))
            loop[layer] = (stain, stain*.99, stain*.93, 1)
    obj('ashlar_masonry_wardens', bm, [aged_stone])

def build_growth():
    """Cluster low weeds around the outer paving and hang ivy below the wall ledge."""
    rng = random.Random(411)
    bm = bmesh.new()
    col = bm.loops.layers.color.new('Col')
    growth = material('ivy and weeds', vcol=True, rough=.97, double=True)

    def leaf(coords, rgb):
        face = bm.faces.new(tuple(bm.verts.new(p) for p in coords))
        for corner in face.loops:
            corner[col] = (*srgb2lin(rgb), 1)

    for center in [rng.uniform(0, TAU) for _ in range(31)]:
        if in_gate(center, .15):
            continue
        for _ in range(rng.randint(28, 58)):
            a = center + rng.gauss(0, .043)
            r = rng.uniform(6.5, R_WALL - .07)
            if in_gate(a):
                continue
            x, y, z = r * math.cos(a), r * math.sin(a), .02
            height = rng.uniform(.025, .13)
            lean, width = rng.uniform(-.055, .055), rng.uniform(.009, .025)
            hue = rng.uniform(.10, .24)
            leaf([(x-width, y, z), (x+width, y, z), (x+lean, y+width, z+height)],
                 hsv(hue, rng.uniform(.34, .58), rng.uniform(.22, .43)))

    for center in [(.15 + k * TAU / 17) for k in range(17)]:
        if in_gate(center, .7):
            continue
        for _ in range(rng.randint(9, 18)):
            z_top = H_LOW - rng.uniform(.20, .65)
            length = rng.uniform(.32, 1.6)
            a0 = center + rng.gauss(0, .024)
            for n in range(int(length / .055)):
                a = a0 + math.sin(n * .29) * .009 + rng.gauss(0, .008)
                z = z_top - n * .055 + rng.gauss(0, .018)
                if in_gate(a, .1):
                    continue
                r = R_WALL - rng.uniform(.045, .12)
                w = rng.uniform(.029, .068)
                a_leaf = w / r
                leaf([place(a-a_leaf, r, 0, z), place(a, r-w*.48, 0, z+.042),
                      place(a+a_leaf, r, 0, z), place(a, r-w*.93, 0, z-.07)],
                     hsv(rng.uniform(.16, .25), rng.uniform(.29, .56), rng.uniform(.13, .34)))
    obj('ashlar_growth', bm, [growth])

build_floor(); build_walls(); build_banners(); build_gates(); build_masonry(); build_growth()

# ------------------------------------------------------------------ export
for o in scene.objects: o.select_set(True)
kw = dict(filepath=OUT, export_format='GLB', use_selection=False, export_apply=True, export_yup=True,
          export_image_format='JPEG', export_jpeg_quality=86)
try: bpy.ops.export_scene.gltf(**kw, export_vertex_color='ACTIVE')
except TypeError: bpy.ops.export_scene.gltf(**kw)
print('wrote', OUT)

if PREVIEW:   # a CPU (Cycles) look from a low side-on camera under overcast light
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam)
    cam.location = (6.4, 0.0, 1.25); cam.rotation_euler = (math.radians(86), 0, math.radians(90)); cam.data.lens = 22
    scene.camera = cam
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); scene.collection.objects.link(sun)
    sun.data.energy = 1.6; sun.data.angle = math.radians(30); sun.rotation_euler = (math.radians(35), math.radians(10), math.radians(-30))
    w = bpy.data.worlds.new('w'); scene.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.55, 0.58, 0.62, 1); w.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.8
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 48
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720; scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True); print('preview', PREVIEW)
