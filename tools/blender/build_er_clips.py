# Original keyframed sword-and-shield move set on the fighter.glb rig, for ?anim=er.
#
#   ~/.local/bin/blender -b --python tools/blender/build_er_clips.py -- web/models/er-moves.json web/models/er-moves.glb
#
# The rig is rebuilt from the same REST joints and bone table as build_fighter.py (same names, same bind), every
# clip is keyed in Blender as pose-bone rotations, and the evaluated curves are sampled at 60 fps into the joint
# pack web/kenshi-motion.js reads (version 2: pelvis-relative, fighter-local, Y up, +Z forward, +X = right).
# The GLB carries the same actions for anyone who wants the raw clips.
#
# Timing was studied (never copied) from AI-vs-AI duel footage: a draw, a held beat before the release, a release
# of ~0.1 s, then a follow-through that decelerates. Poses are authored here from scratch.
import bpy, sys, math, json
from mathutils import Matrix, Vector, Quaternion

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT_JSON = argv[0] if argv else 'er-moves.json'
OUT_GLB = argv[1] if len(argv) > 1 else None
OUT_BLEND = argv[2] if len(argv) > 2 else None
FPS = 60

REST = {
    'pelvis': (0, .98, 0), 'chest': (0, 1.40, 0), 'neck': (0, 1.53, 0), 'head': (0, 1.66, 0),
    'shoulderL': (-.205, 1.43, 0), 'elbowL': (-.38, 1.18, .014), 'handL': (-.54, .945, .055),
    'shoulderR': (.205, 1.43, 0), 'elbowR': (.38, 1.18, .014), 'handR': (.54, .945, .055),
    'hipL': (-.104, .93, 0), 'kneeL': (-.124, .54, .065), 'ankleL': (-.125, .105, 0),
    'hipR': (.104, .93, 0), 'kneeR': (.124, .54, .065), 'ankleR': (.125, .105, 0),
}
JOINTS = ['pelvis', 'chest', 'neck', 'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'handL', 'handR',
          'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR']
V = lambda p: Vector(p)
R = {k: V(v) for k, v in REST.items()}

def unit(v): return v.normalized() if v.length > 1e-6 else Vector((0, 1, 0))
wrist = {s: R['hand' + s] - unit(R['hand' + s] - R['elbow' + s]) * .052 for s in 'LR'}
BONES = [  # name, head, tail, parent: identical to build_fighter.py
    ('hips', (0, .86, 0), (0, 1.04, 0), None),
    ('spine', (0, 1.04, 0), (0, 1.32, 0), 'hips'),
    ('chest', (0, 1.32, 0), (0, 1.50, 0), 'spine'),
    ('neck', (0, 1.50, 0), (0, 1.615, .005), 'chest'),
    ('head', (0, 1.615, .005), (0, 1.78, 0), 'neck'),
]
for s, S in ((-1, 'L'), (1, 'R')):
    BONES += [
        ('clav' + S, (s * .03, 1.46, .02), REST['shoulder' + S], 'chest'),
        ('upperarm' + S, REST['shoulder' + S], REST['elbow' + S], 'clav' + S),
        ('forearm' + S, REST['elbow' + S], tuple(wrist[S]), 'upperarm' + S),
        ('thigh' + S, REST['hip' + S], REST['knee' + S], 'hips'),
        ('shin' + S, REST['knee' + S], REST['ankle' + S], 'thigh' + S),
        ('foot' + S, REST['ankle' + S], (REST['ankle' + S][0], .03, .17), 'shin' + S),
    ]
HEAD = {n: V(h) for n, h, _, _ in BONES}
PARENT = {n: p for n, _, _, p in BONES}
ATTACH = {'pelvis': 'hips', 'chest': 'chest', 'neck': 'neck', 'head': 'head'}
for S in 'LR':
    ATTACH.update({'shoulder' + S: 'upperarm' + S, 'elbow' + S: 'forearm' + S, 'hand' + S: 'forearm' + S,
                   'hip' + S: 'thigh' + S, 'knee' + S: 'shin' + S, 'ankle' + S: 'foot' + S})

# game (three) <-> blender axes: B(x, y, z) = (x, -z, y)
C = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))
B = lambda p: C @ Vector(p)
G = lambda p: C.inverted() @ Vector(p)

def rot(rz=0, rx=0, ry=0):
    """Game-space rotation: roll about Z (+ lifts the right side), pitch about X (+ tips the top forward),
    then yaw about Y (+ turns the chest to face right, bringing the left/shield shoulder forward)."""
    d = math.radians
    return (Matrix.Rotation(d(ry), 3, 'Y') @ Matrix.Rotation(d(rx), 3, 'X') @ Matrix.Rotation(d(rz), 3, 'Z'))

def from_to(a, b):
    return unit(a).rotation_difference(unit(b)).to_matrix()

def elbow(a, hand, pole, L, F):
    d = hand - a; reach = max(abs(L - F) + 1e-5, min(L + F - 1e-5, d.length)); axis = unit(d)
    q = (L * L - F * F + reach * reach) / (2 * reach); h = math.sqrt(max(0, L * L - q * q))
    side = unit(pole - axis * pole.dot(axis))
    return a + axis * q + side * h, a + axis * reach

LT = (R['kneeL'] - R['hipL']).length; LS = (R['ankleL'] - R['kneeL']).length
A_T = math.degrees(math.atan2(R['kneeL'].z - R['hipL'].z, R['hipL'].y - R['kneeL'].y))     # rest thigh: forward
A_S = math.degrees(math.atan2(R['kneeL'].z - R['ankleL'].z, R['kneeL'].y - R['ankleL'].y))  # rest shin: back

def legs(dy, lead=10, trail=-12, hip_pitch=0):
    """Thigh swung forward by the crouch share plus the stride (lead/trail, degrees, absolute), shin solved so the
    ankle lands back on the floor (rest ankle height), foot flattened. Keeps the feet planted while the pelvis drops."""
    h = R['hipL'].y + dy - R['ankleL'].y
    crouch = math.degrees(math.acos(max(-1, min(1, 1 + dy / (LT + LS))))) if dy < 0 else 0
    out = {}
    for S, st in (('L', lead), ('R', trail)):
        th = crouch + st
        for _ in range(40):
            kh = h - LT * math.cos(math.radians(th))
            if kh <= LS: break
            th -= 1 if th > 0 else -1       # hip too high to reach the floor at this stride: bring the thigh in
        phi = math.degrees(math.acos(max(-1, min(1, kh / LS))))
        # pitch is relative to the (tilted) rest bones: + swings a hanging bone back
        tl = -(th - A_T) - hip_pitch; sl = phi - A_S + (th - A_T)
        out['thigh' + S] = (0, tl, 0); out['shin' + S] = (0, sl, 0); out['foot' + S] = (0, (th - A_T) - sl, 0)
    return out

def solve(p):
    """Pose spec -> world-space delta rotation and posed head per bone, in game space."""
    D, P = {}, {}
    dy = p.get('dy', 0); tilt = p.get('hips', (0, 0, 0))
    rx, rz = p.get('root', (0, 0))           # pelvis travel over the feet (game space: +z forward), the lunge
    D['hips'] = rot(*tilt); P['hips'] = HEAD['hips'] + Vector((rx, dy, rz))
    def chain(n, local):
        par = PARENT[n]; D[n] = D[par] @ rot(*local)
        P[n] = P[par] + D[par] @ (HEAD[n] - HEAD[par])
    yaw = tilt[2] + p.get('spine', (0, 0, 0))[2] + p.get('chest', (0, 0, 0))[2]
    chain('spine', p.get('spine', (0, 0, 0)))
    chain('chest', p.get('chest', (0, 0, 0)))
    look = p.get('look', .8)                  # neck + head turn back toward the foe by this share of the torso yaw
    nk = p.get('neck', (0, 0, 0)); hd = p.get('head', (0, 0, 0))
    chain('neck', (nk[0], nk[1], nk[2] - yaw * look * .45))
    chain('head', (hd[0], hd[1], hd[2] - yaw * look * .55))
    lg = legs(dy, *p.get('stride', (6, -8)), hip_pitch=tilt[1])
    lg.update({k: v for k, v in p.items() if k.startswith(('thigh', 'shin', 'foot'))})
    for S in 'LR':
        chain('thigh' + S, lg['thigh' + S]); chain('shin' + S, lg['shin' + S]); chain('foot' + S, lg['foot' + S])
        chain('clav' + S, (0, 0, 0))
        sh = P['clav' + S] + D['clav' + S] @ (R['shoulder' + S] - HEAD['clav' + S])
        cj = P['chest'] + D['chest'] @ (R['chest'] - HEAD['chest'])
        hand_local, pole_local = p['arm' + S]
        target = cj + D['chest'] @ V(hand_local)
        L1 = (R['elbow' + S] - R['shoulder' + S]).length; L2 = (R['hand' + S] - R['elbow' + S]).length
        e, h = elbow(sh, target, D['chest'] @ unit(V(pole_local)), L1, L2)
        D['upperarm' + S] = from_to(R['elbow' + S] - R['shoulder' + S], e - sh); P['upperarm' + S] = sh
        D['forearm' + S] = from_to(R['hand' + S] - R['elbow' + S], h - e); P['forearm' + S] = e
    return D, P

def joints_of(D, P):
    return {j: P[b] + D[b] @ (R[j] - HEAD[b]) for j, b in ATTACH.items()}

# ---------------------------------------------------------------- poses
# arms: (hand target relative to the chest joint, in the chest's own frame), (elbow pole direction, chest frame)
SW_G = ((.21, -.40, .30), (1, -.8, -.4))       # sword hand low and forward of the right hip, blade on line
SH_G = ((-.06, -.14, .33), (-1, -.6, -.2))     # shield forearm across the chest
GUARD = dict(root=(0, 0), dy=-.055, hips=(0, 4, 14), spine=(0, 7, 6), chest=(0, 4, 4), head=(0, -5, 0), armR=SW_G, armL=SH_G)

def P_(**kw):
    o = dict(GUARD); o.update(kw); return o

def breathe(k):  # tiny chest rise for the held stance
    return P_(chest=(0, 4 - 1.2 * k, 4), dy=-.055 + .006 * k)

SHIELD_UP = ((-.02, .06, .34), (-1, -.4, -.3))
BLOCK = P_(dy=-.085, spine=(0, 12, 6), chest=(0, 7, 4), head=(0, 6, 0), armL=SHIELD_UP, armR=((.24, -.36, .18), (1, -.8, -.4)))

CLIPS = {}
def lerp_spec(a, b, k):
    """Blend two pose specs (k may run past 1 to overshoot): numbers, tuples and nested tuples alike."""
    def L(x, y):
        if isinstance(x, (int, float)) and isinstance(y, (int, float)): return x + (y - x) * k
        if isinstance(x, tuple) and isinstance(y, tuple) and len(x) == len(y): return tuple(L(u, v) for u, v in zip(x, y))
        return y if k >= .5 else x
    out = dict(a)
    for key in set(a) | set(b):
        if key in a and key in b: out[key] = L(a[key], b[key])
        elif key in b: out[key] = b[key]
    return out

def arcs(keys, dur):
    """Animator's arcs on a strike: a small knee dip before the draw (anticipation) and, on the way home, a
    settle that swings past the guard and back (overshoot), so no pose arrives dead-on and stops."""
    if len(keys) < 4: return keys
    (t0, g0, i0), (t1, load, i1) = keys[0], keys[1]
    end_t, end, _ = keys[-2]; tN, gN, iN = keys[-1]
    dip = lerp_spec(g0, load, -.10); dip['dy'] = g0.get('dy', 0) - .018
    over = lerp_spec(end, gN, 1.14)
    out = [(t0, g0, i0), (min(.07, t1 * .3), dip, 'SINE')] + keys[1:-1]
    out += [(end_t + (tN - end_t) * .62, over, 'SINE'), (tN, gN, iN)]
    return out

def clip(name, dur, keys, marks=None, role='action', loop=False):
    if name in STRIKES:
        keys = arcs(keys, dur)
    CLIPS[name] = dict(dur=dur, keys=keys, marks=marks, role=role, loop=loop)
STRIKES = {'swordS', 'swordH', 'swordT', '2h:swingS', '2h:swingH', '2h:thrust'}   # the 1h: copies inherit them

# idle guard: the game holds stance clips at t=.5, so the middle frame is the guard itself
clip('stanceBlade', 2.0, [(0, breathe(0), 'SINE'), (1.0, breathe(1), 'SINE'), (2.0, breathe(0), 'SINE')], role='stance', loop=True)

# shield raise, driven by shieldRaise 0..1
clip('block', .30, [(0, GUARD, 'SINE'), (.30, BLOCK, 'SINE')], role='guard')

# light horizontal cut, right to left. draw .25 s, held beat to .35, release .10 s, follow-through, recover.
LOAD_S = P_(dy=-.08, hips=(0, 4, 24), spine=(0, 9, 22), chest=(0, 6, 18), stride=(8, -14), armR=((.34, .10, -.08), (1, -.2, -.6)))
HOLD_S = P_(dy=-.085, hips=(0, 4, 26), spine=(0, 9, 24), chest=(0, 6, 20), stride=(8, -14), armR=((.35, .13, -.13), (1, -.1, -.6)))
HIT_S = P_(root=(0, .08), dy=-.115, hips=(0, 8, -10), spine=(0, 13, -14), chest=(0, 9, -12), stride=(22, -18), armR=((.10, -.06, .62), (1, -.5, 0)),
           armL=((-.16, -.20, .26), (-1, -.7, -.3)))
END_S = P_(root=(0, .10), dy=-.11, hips=(0, 8, -16), spine=(0, 13, -20), chest=(0, 9, -18), stride=(20, -18), armR=((-.36, -.16, .34), (.4, -1, .3)),
           armL=((-.22, -.24, .18), (-1, -.7, -.3)))
clip('swordS', .90, [(0, GUARD, 'BEZIER'), (.25, LOAD_S, 'SINE'), (.35, HOLD_S, 'EXPO_IN'), (.45, HIT_S, 'QUAD_OUT'),
                     (.57, END_S, 'SINE'), (.90, GUARD, 'SINE')],
     marks=dict(load=.35 / .9, contact=.45 / .9, end=.57 / .9))

# heavy overhead: draw up and back .32 s, a long creeping hold, a 0.08 s chop, a bowed follow-through.
LOAD_H = P_(dy=-.04, hips=(0, -3, 10), spine=(0, -8, 8), chest=(0, -7, 6), head=(0, -2, 0),
            armR=((.13, .40, -.16), (1, .2, -.5)), armL=((-.14, -.06, .28), (-1, -.5, -.2)))
HOLD_H = P_(dy=-.035, hips=(0, -5, 12), spine=(0, -12, 9), chest=(0, -9, 7), head=(0, 0, 0),
            armR=((.10, .45, -.23), (1, .3, -.5)), armL=((-.14, -.04, .27), (-1, -.5, -.2)))
HIT_H = P_(root=(0, .07), dy=-.11, hips=(0, 6, 0), spine=(0, 12, -4), chest=(0, 8, -4), head=(0, -8, 0),
           armR=((.05, -.18, .58), (1, -.6, .2)), armL=((-.18, -.26, .20), (-1, -.7, -.2)))
END_H = P_(root=(0, .09), dy=-.12, hips=(0, 6, -2), spine=(0, 15, -6), chest=(0, 9, -6), head=(0, -12, 0),
           armR=((.03, -.42, .44), (1, -.6, .3)), armL=((-.20, -.30, .16), (-1, -.7, -.2)))
clip('swordH', 1.40, [(0, GUARD, 'BEZIER'), (.32, LOAD_H, 'SINE'), (.58, HOLD_H, 'EXPO_IN'), (.66, HIT_H, 'QUAD_OUT'),
                      (.80, END_H, 'SINE'), (1.40, GUARD, 'SINE')],
     marks=dict(load=.58 / 1.4, contact=.66 / 1.4, end=.80 / 1.4))

# thrust: pull the point back to the hip, hold, drive it out on a forward lean.
LOAD_T = P_(dy=-.075, hips=(0, 4, 24), spine=(0, 6, 16), chest=(0, 4, 12), stride=(8, -14), armR=((.20, -.30, -.10), (1, -.4, -.8)))
HOLD_T = P_(dy=-.08, hips=(0, 4, 26), spine=(0, 6, 18), chest=(0, 4, 14), stride=(8, -14), armR=((.20, -.28, -.16), (1, -.3, -.8)))
HIT_T = P_(root=(0, .11), dy=-.12, hips=(0, 8, -12), spine=(0, 12, -12), chest=(0, 8, -8), armR=((.04, -.10, .70), (1, -.6, 0)),
           armL=((-.20, -.18, .20), (-1, -.7, -.3)), stride=(26, -20))
END_T = P_(root=(0, .12), dy=-.10, hips=(0, 6, -6), spine=(0, 11, -8), chest=(0, 8, -6), armR=((.02, -.12, .66), (1, -.6, 0)),
           armL=((-.20, -.20, .20), (-1, -.7, -.3)), stride=(22, -18))
clip('swordT', 1.0, [(0, GUARD, 'BEZIER'), (.22, LOAD_T, 'SINE'), (.36, HOLD_T, 'EXPO_IN'), (.46, HIT_T, 'QUAD_OUT'),
                     (.60, END_T, 'SINE'), (1.0, GUARD, 'SINE')],
     marks=dict(load=.36, contact=.46, end=.60))

# block-stagger: the shield is driven back into the body, a half step back, then the guard comes up again
PUSHED = P_(dy=-.10, spine=(0, -6, 10), chest=(0, -5, 6), head=(0, -10, 0), armL=((-.02, .02, .22), (-1, -.3, -.3)),
            armR=((.28, -.28, .14), (1, -.7, -.4)), stride=(4, -20))
clip('blockStagger', .60, [(0, BLOCK, 'QUAD_OUT'), (.10, PUSHED, 'SINE'), (.34, BLOCK, 'SINE'), (.60, GUARD, 'SINE')], role='stagger')

# hit-stagger: torso snaps back and twists off the blow, head whips, guard opens, knees buckle, then a lurch home
RECOIL = P_(dy=-.10, hips=(0, -4, -6), spine=(6, -14, -10), chest=(4, -10, -8), head=(8, -20, 0),
            armR=((.42, -.04, .04), (1, -.2, -.3)), armL=((-.40, -.10, .10), (-1, -.3, -.2)), stride=(2, -18))
LURCH = P_(dy=-.12, spine=(0, 8, 0), chest=(0, 6, 0), head=(0, 4, 0),
           armR=((.30, -.30, .18), (1, -.7, -.4)), armL=((-.22, -.18, .22), (-1, -.6, -.2)))
clip('hitStagger', .60, [(0, GUARD, 'QUAD_OUT'), (.09, RECOIL, 'SINE'), (.30, LURCH, 'SINE'), (.60, GUARD, 'SINE')], role='stagger')

# roll: crouch, tuck behind the shield, roll through, land low, rise into the guard (~0.57 s in the footage)
TUCK_ARMS = dict(armR=((.14, -.34, .16), (1, -.6, -.3)), armL=((-.10, -.24, .22), (-1, -.6, -.2)))
CROUCH = P_(dy=-.14, spine=(0, 25, 4), chest=(0, 12, 2), head=(0, 12, 0), stride=(14, -8), **TUCK_ARMS)
TUCK = P_(dy=-.16, spine=(0, 58, 0), chest=(0, 22, 0), head=(0, 30, 0), thighL=(0, -95, 0), shinL=(0, 120, 0),
          thighR=(0, -80, 0), shinR=(0, 115, 0), **TUCK_ARMS)
TUCK2 = P_(dy=-.16, spine=(-8, 52, 0), chest=(-4, 20, 0), head=(0, 26, 0), thighL=(0, -70, 0), shinL=(0, 110, 0),
           thighR=(0, -95, 0), shinR=(0, 120, 0), **TUCK_ARMS)
LAND = P_(dy=-.15, spine=(0, 30, 2), chest=(0, 12, 2), head=(0, 8, 0), stride=(18, -6), **TUCK_ARMS)
clip('roll', .60, [(0, GUARD, 'QUAD_OUT'), (.07, CROUCH, 'SINE'), (.20, TUCK, 'LINEAR'), (.38, TUCK2, 'SINE'),
                   (.48, LAND, 'SINE'), (.60, GUARD, 'SINE')], role='dodge')

# backstep: push off the lead foot, hop back with the shield up, land low
PUSH = P_(dy=-.08, spine=(0, 4, 6), stride=(16, -4))
AIR = P_(dy=-.02, spine=(0, -8, 6), chest=(0, -4, 4), armL=SHIELD_UP, stride=(-6, -26))
SET = P_(dy=-.10, spine=(0, 10, 6), armL=SHIELD_UP, stride=(4, -22))
clip('evade', .45, [(0, GUARD, 'SINE'), (.08, PUSH, 'QUAD_OUT'), (.22, AIR, 'SINE'), (.32, SET, 'SINE'), (.45, GUARD, 'SINE')], role='dodge')

# circling with the guard up: one stride cycle (the sim walkPhase is 2*pi per cycle); the feet stay the sim's
CIRCLE_SH = ((-.03, -.02, .34), (-1, -.5, -.3))   # between the guard and the full block: rim at the chin
def cycle(lean_z, pitch, bob=.018, sway=3):
    k = lambda dy, roll, yaw: P_(dy=dy, hips=(roll, 4, 12 + yaw), spine=(lean_z - roll, 9 + pitch, 6 - yaw),
                                 chest=(lean_z * .5, 5, 4), head=(0, -4, 0), armL=CIRCLE_SH)
    a, b = k(-.085, sway, 2), k(-.085 + bob, 0, 0)
    c = k(-.085, -sway, -2)
    return [(0, a, 'SINE'), (.25, b, 'SINE'), (.5, c, 'SINE'), (.75, b, 'SINE'), (1.0, a, 'SINE')]
clip('strafeR', 1.0, cycle(-5, 0), role='cycle', loop=True)
clip('strafeL', 1.0, cycle(5, 0), role='cycle', loop=True)
clip('walkF', 1.0, cycle(0, 4), role='cycle', loop=True)
clip('walkB', 1.0, [(t, P_(**{**k, 'armL': SHIELD_UP}), i) for t, k, i in cycle(0, -3, sway=2)], role='cycle', loop=True)

# ---------------------------------------------------------------- the other archetypes
# '1h:' a one-hander with nothing in the off hand: the free fist rides at the chest for balance where a shield was.
OFF_G = ((-.20, -.22, .22), (-1, -.7, -.2))
SHIELDISH = (SH_G, SHIELD_UP, CIRCLE_SH)
for n in ['stanceBlade', 'swordS', 'swordH', 'swordT', 'hitStagger', 'roll', 'evade', 'strafeR', 'strafeL', 'walkF', 'walkB']:
    c = CLIPS[n]
    keys = [(t, {**k, 'armL': OFF_G if k.get('armL') in SHIELDISH else k['armL']}, i) for t, k, i in c['keys']]
    clip('1h:' + n, c['dur'], keys, c['marks'], c['role'], c['loop'])

# '2h:' two-handers (greatswords, greataxes, halberds, staves): both fists stacked on the grip low at the right
# hip, a wider bladed stance, and swings that carry the whole body: the charged overhead holds low in a wide
# stance and releases on a lunge (timing studied from the coliseum footage: draw ~.27 s, hold up to ~.6 s,
# release ~.2 s with a body length of travel); the sweep is carried over the shoulder and dragged through.
G2_R = ((.10, -.34, .30), (1, -.8, -.3))
G2_L = ((.02, -.36, .30), (-1, -.8, -.3))
GUARD2 = P_(dy=-.075, hips=(0, 5, 22), spine=(0, 8, 10), chest=(0, 5, 6), stride=(10, -16), armR=G2_R, armL=G2_L)
def P2(**kw):
    o = dict(GUARD2); o.update(kw); return o
clip('2h:stanceBlade', 2.0, [(0, GUARD2, 'SINE'), (1.0, P2(chest=(0, 3.8, 6), dy=-.069), 'SINE'), (2.0, GUARD2, 'SINE')],
     role='stance', loop=True)
LOAD2S = P2(dy=-.09, hips=(0, 4, 40), spine=(0, 8, 30), chest=(0, 6, 22), armR=((.30, .24, -.14), (1, 0, -.6)),
            armL=((.22, .20, -.10), (-1, -.2, -.6)))
HOLD2S = P2(dy=-.10, hips=(0, 4, 44), spine=(0, 8, 33), chest=(0, 6, 24), armR=((.30, .28, -.20), (1, .1, -.6)),
            armL=((.22, .24, -.16), (-1, -.1, -.6)))
HIT2S = P2(root=(0, .10), dy=-.14, hips=(0, 10, -18), spine=(0, 15, -22), chest=(0, 10, -16), stride=(30, -22),
           armR=((.06, -.10, .62), (1, -.5, 0)), armL=((-.02, -.12, .58), (-1, -.5, 0)))
END2S = P2(root=(0, .12), dy=-.15, hips=(0, 12, -28), spine=(0, 17, -30), chest=(0, 10, -24), stride=(28, -22),
           armR=((-.38, -.24, .30), (.4, -1, .3)), armL=((-.42, -.24, .24), (-.4, -1, .3)))
clip('2h:swingS', 1.3, [(0, GUARD2, 'BEZIER'), (.30, LOAD2S, 'SINE'), (.48, HOLD2S, 'EXPO_IN'), (.60, HIT2S, 'QUAD_OUT'),
                        (.78, END2S, 'SINE'), (1.3, GUARD2, 'SINE')],
     marks=dict(load=.48 / 1.3, contact=.60 / 1.3, end=.78 / 1.3))
LOAD2H = P2(dy=-.06, hips=(0, -4, 16), spine=(0, -10, 10), chest=(0, -8, 6), stride=(12, -18),
            armR=((.08, .46, -.10), (1, .3, -.4)), armL=((0, .44, -.08), (-1, .3, -.4)))
HOLD2H = P2(root=(0, -.02), dy=-.15, hips=(0, -2, 18), spine=(0, -6, 12), chest=(0, -8, 8), stride=(20, -22),
            armR=((.06, .50, -.18), (1, .4, -.4)), armL=((-.02, .48, -.16), (-1, .4, -.4)))
HIT2H = P2(root=(0, .16), dy=-.17, hips=(0, 12, 0), spine=(0, 20, -4), chest=(0, 12, -4), head=(0, -10, 0), stride=(34, -24),
           armR=((.04, -.22, .60), (1, -.6, .2)), armL=((-.04, -.22, .58), (-1, -.6, .2)))
END2H = P2(root=(0, .17), dy=-.18, hips=(0, 14, -2), spine=(0, 24, -6), chest=(0, 12, -6), head=(0, -14, 0), stride=(32, -24),
           armR=((.02, -.48, .44), (1, -.6, .3)), armL=((-.06, -.48, .42), (-1, -.6, .3)))
clip('2h:swingH', 1.7, [(0, GUARD2, 'BEZIER'), (.30, LOAD2H, 'SINE'), (.85, HOLD2H, 'EXPO_IN'), (.95, HIT2H, 'QUAD_OUT'),
                        (1.12, END2H, 'SINE'), (1.7, GUARD2, 'SINE')],
     marks=dict(load=.85 / 1.7, contact=.95 / 1.7, end=1.12 / 1.7))
LOAD2T = P2(dy=-.09, hips=(0, 4, 34), spine=(0, 6, 22), chest=(0, 4, 14), armR=((.24, -.30, -.12), (1, -.4, -.8)),
            armL=((.16, -.30, -.02), (-1, -.4, -.8)))
HOLD2T = P2(dy=-.10, hips=(0, 4, 36), spine=(0, 6, 24), chest=(0, 4, 15), armR=((.24, -.28, -.18), (1, -.3, -.8)),
            armL=((.16, -.28, -.08), (-1, -.3, -.8)))
HIT2T = P2(root=(0, .14), dy=-.15, hips=(0, 10, -6), spine=(0, 14, -8), chest=(0, 8, -6), stride=(34, -22),
           armR=((.06, -.14, .66), (1, -.6, 0)), armL=((-.02, -.16, .50), (-1, -.6, 0)))
END2T = P2(root=(0, .15), dy=-.13, hips=(0, 8, -4), spine=(0, 12, -6), chest=(0, 8, -4), stride=(30, -22),
           armR=((.04, -.16, .62), (1, -.6, 0)), armL=((-.03, -.18, .46), (-1, -.6, 0)))
clip('2h:thrust', 1.1, [(0, GUARD2, 'BEZIER'), (.24, LOAD2T, 'SINE'), (.40, HOLD2T, 'EXPO_IN'), (.50, HIT2T, 'QUAD_OUT'),
                        (.66, END2T, 'SINE'), (1.1, GUARD2, 'SINE')],
     marks=dict(load=.40 / 1.1, contact=.50 / 1.1, end=.66 / 1.1))
# the rest of the two-hand set: the same stagger/dodge/circling shapes with the weapon carried in both hands
TWO = dict(armR=G2_R, armL=G2_L)
for n in ['hitStagger', 'roll', 'evade', 'strafeR', 'strafeL', 'walkF', 'walkB']:
    c = CLIPS[n]; guardish = lambda k: k.get('armR') == SW_G
    keys = [(t, {**k, **TWO, 'hips': (k['hips'][0], k['hips'][1], k['hips'][2] + 8)} if guardish(k) else k, i)
            for t, k, i in c['keys']]
    clip('2h:' + n, c['dur'], keys, c['marks'], c['role'], c['loop'])

# The lash hand opens from the shoulder, then folds inward while the tip finishes its arc.
LASH_LOAD = P_(dy=-.075, hips=(2, 5, 16), chest=(4, 2, 23), armR=((.38, .18, -.09), (1, -.2, -.6)))
LASH_SEND = P_(root=(0, .055), hips=(-2, 6, -6), chest=(-4, 8, -13), armR=((.22, .04, .55), (1, -.65, 0)))
LASH_FOLD = P_(root=(0, .06), chest=(-3, 7, -19), armR=((.02, -.16, .37), (1, -.7, .15)))
clip('lashSweep', .60, [(0, GUARD, 'SINE'), (.17, LASH_LOAD, 'EXPO_IN'), (.24, LASH_SEND, 'QUAD_OUT'),
                        (.34, LASH_FOLD, 'SINE'), (.60, GUARD, 'SINE')],
     marks=dict(load=.17/.6, contact=.24/.6, end=.34/.6))

CAST_GATHER = P_(dy=-.09, hips=(0, -4, 8), chest=(0, -8, 14), armL=((-.25, .32, -.03), (-1, -.3, -.45)))
CAST_SEND = P_(root=(0, .08), dy=-.10, chest=(0, 12, -8), armL=((-.14, .12, .57), (-1, -.6, 0)))
CAST_SETTLE = P_(root=(0, .05), chest=(0, 8, -6), armL=((-.18, .02, .47), (-1, -.7, -.1)))
clip('cast', 1.0, [(0, GUARD, 'SINE'), (.50, CAST_GATHER, 'EXPO_IN'), (.63, CAST_SEND, 'QUAD_OUT'),
                   (.76, CAST_SETTLE, 'SINE'), (1, GUARD, 'SINE')], marks=dict(load=.50, contact=.63, end=.76))

# Spear and shield: keep the shield-side shoulder forward, then push from the rear leg.
SPEAR_GUARD = P_(dy=-.12, hips=(0, 7, 20), chest=(0, 7, 10), stride=(17, -23),
                 armR=((.27, -.23, .14), (1, -.4, -.7)), armL=SHIELD_UP)
SPEAR_DRAW = {**SPEAR_GUARD, 'root': (.018, -.086), 'dy': -.16, 'armR': ((.24, -.22, -.22), (1, -.68, -.58))}
SPEAR_POINT = {**SPEAR_GUARD, 'root': (.014, .16), 'dy': -.143, 'stride': (29, -28),
               'spine': (0, 23, -3), 'chest': (0, 9, -8), 'armR': ((.18, -.16, .66), (1, -.65, 0))}
SPEAR_RETRACT = {**SPEAR_GUARD, 'root': (0, .084), 'dy': -.14, 'spine': (0, 15, 4),
                 'armR': ((.27, -.22, .12), (1, -.66, -.72))}
SPEAR_SWEEP_DRAW = {**SPEAR_GUARD, 'root': (.045, -.027), 'hips': (4, 4, 34), 'chest': (6, 4, 24),
                    'armR': ((.41, .02, -.10), (1, -.4, -.35))}
SPEAR_SWEEP_HIT = {**SPEAR_GUARD, 'root': (-.055, .04), 'hips': (-3, 8, -5), 'chest': (-5, 9, -28),
                   'armR': ((.21, -.095, .53), (1, -.6, .18))}
SPEAR_SWEEP = {**SPEAR_SWEEP_HIT, 'root': (-.07, .055), 'chest': (-8, 11, -32),
               'armR': ((-.16, -.18, .42), (.2, -1, .4))}
clip('spear:stanceBlade', 1, [(0, SPEAR_GUARD, 'SINE'), (1, SPEAR_GUARD, 'SINE')], role='stance', loop=True)
clip('spear:swordT', .83, [(0, SPEAR_GUARD, 'SINE'), (.26, SPEAR_DRAW, 'SINE'), (.38, SPEAR_POINT, 'EXPO_IN'),
                         (.48, SPEAR_RETRACT, 'QUAD_OUT'), (.83, SPEAR_GUARD, 'SINE')],
     marks=dict(load=.26/.83, contact=.38/.83, end=.48/.83))
clip('spear:swordS', .94, [(0, SPEAR_GUARD, 'SINE'), (.30, SPEAR_SWEEP_DRAW, 'SINE'), (.43, SPEAR_SWEEP_HIT, 'EXPO_IN'),
                         (.59, SPEAR_SWEEP, 'QUAD_OUT'), (.94, SPEAR_GUARD, 'SINE')],
     marks=dict(load=.30/.94, contact=.43/.94, end=.59/.94))
for name in ['walkF', 'walkB', 'strafeL', 'strafeR']:
    c = CLIPS[name]
    clip('spear:' + name, c['dur'], [(t, {**p, 'armR': SPEAR_GUARD['armR'], 'armL': SHIELD_UP}, ease)
                                      for t, p, ease in c['keys']], role='cycle', loop=True)

# Lash: close flick from a tucked elbow, straight extension at distance, and heavier chain recovery.
LASH_GUARD = P_(dy=-.09, hips=(0, 6, 17), chest=(0, 6, 9), armL=SHIELD_UP,
                armR=((.34, -.34, .14), (1, -.5, -.6)))
LASH_FLICK = {**LASH_GUARD, 'root': (.025, -.019), 'chest': (4, 4, 13), 'armR': ((.31, -.16, .03), (1, -.65, -.35))}
FLICK_SEND = {**LASH_GUARD, 'root': (.01, .024), 'chest': (-3, 7, -3), 'armR': ((.25, -.17, .45), (1, -.63, .17))}
FLICK_FOLD = {**LASH_GUARD, 'root': (-.008, .027), 'chest': (1, 8, -7), 'armR': ((.22, -.29, .22), (1, -.65, -.2))}
SWEEP_COIL = {**LASH_GUARD, 'root': (.074, -.044), 'hips': (5, 6, 27), 'spine': (8, 7, 19),
              'chest': (6, 2, 26), 'armR': ((.38, .12, -.20), (1, -.6, -.42))}
SWEEP_SEND = {**LASH_SEND, 'root': (-.061, .055), 'armL': SHIELD_UP, 'hips': (-5, 8, -8),
              'chest': (-10, 8, -20), 'armR': ((.16, -.11, .53), (1, -.65, .15))}
SWEEP_FOLD = {**SWEEP_SEND, 'root': (-.086, .043), 'chest': (-10, 10, -29),
              'armR': ((-.17, -.22, .37), (.4, -.8, .12))}
REACH_COIL = {**LASH_GUARD, 'root': (.034, -.093), 'dy': -.102, 'hips': (1, 6, 21),
              'chest': (3, -4, 26), 'armR': ((.38, .27, -.17), (1, -.35, -.45))}
LASH_REACH = {**LASH_SEND, 'armL': SHIELD_UP, 'root': (.008, .13), 'stride': (24, -20),
              'spine': (0, 14, 6), 'chest': (-4, 12, -7), 'armR': ((.17, -.015, .61), (1, -.6, .12))}
CHAIN_FOLLOW = {**LASH_FOLD, 'root': (0, .12), 'dy': -.13, 'hips': (-6, 9, -20),
                'chest': (-9, 14, -26), 'armR': ((-.12, -.29, .35), (.3, -.8, .2)), 'armL': SHIELD_UP}
clip('lash:stanceBlade', 1, [(0, LASH_GUARD, 'SINE'), (1, LASH_GUARD, 'SINE')], role='stance', loop=True)
clip('lashFlick', .49, [(0, LASH_GUARD, 'SINE'), (.13, LASH_FLICK, 'SINE'), (.19, FLICK_SEND, 'EXPO_IN'),
                       (.27, FLICK_FOLD, 'QUAD_OUT'), (.49, LASH_GUARD, 'SINE')],
     marks=dict(load=.13/.49, contact=.19/.49, end=.27/.49))
clip('lashSweep', .60, [(0, LASH_GUARD, 'SINE'), (.17, SWEEP_COIL, 'EXPO_IN'), (.24, SWEEP_SEND, 'QUAD_OUT'),
                        (.37, SWEEP_FOLD, 'SINE'), (.60, LASH_GUARD, 'SINE')],
     marks=dict(load=.17/.60, contact=.24/.60, end=.37/.60))
clip('lashReach', .68, [(0, LASH_GUARD, 'SINE'), (.20, REACH_COIL, 'SINE'), (.28, LASH_REACH, 'EXPO_IN'),
                       (.38, LASH_FOLD, 'QUAD_OUT'), (.68, LASH_GUARD, 'SINE')],
     marks=dict(load=.20/.68, contact=.28/.68, end=.38/.68))
for name in ['lashFlick', 'lashSweep', 'lashReach']:
    source = CLIPS[name]
    keys = [(t, CHAIN_FOLLOW if i == len(source['keys'])-2 else p, ease)
            for i, (t, p, ease) in enumerate(source['keys'])]
    clip('chain:' + name, source['dur'], keys, source['marks'])

# The staff stays in the right hand. The free hand draws the charge up, holds it, then sends it forward.
STAFF_GUARD = P_(dy=-.045, hips=(0, 2, -7), chest=(0, 0, -6),
                 armR=((.29, -.10, .23), (1, -.7, -.35)), armL=((-.21, -.37, .25), (-1, -.6, -.4)))
CHARGE = {**CAST_GATHER, 'armR': STAFF_GUARD['armR'], 'root': (0, -.04), 'dy': -.14,
          'armL': ((-.28, .38, .18), (-1, -.4, -.35))}
HOLD_CHARGE = {**CHARGE, 'chest': (4, -7, 18), 'armL': ((-.25, .43, .27), (-1, -.35, -.35))}
clip('staff:stanceBlade', 1, [(0, STAFF_GUARD, 'SINE'), (1, STAFF_GUARD, 'SINE')], role='stance', loop=True)
clip('staff:cast', 1.24, [(0, STAFF_GUARD, 'SINE'), (.29, CHARGE, 'SINE'), (.67, HOLD_CHARGE, 'SINE'),
                        (.78, CAST_SEND, 'EXPO_IN'), (.92, CAST_SETTLE, 'QUAD_OUT'), (1.24, STAFF_GUARD, 'SINE')],
     marks=dict(load=.67/1.24, contact=.78/1.24, end=.92/1.24))
STAFF_SET = {**STAFF_GUARD, 'root': (0, -.055), 'dy': -.08, 'hips': (0, 2, -12), 'spine': (-3, -9, 16),
             'armL': ((-.36, .39, .14), (-1, -.3, -.45))}
STAFF_DROP = {**STAFF_GUARD, 'root': (0, .085), 'dy': -.17, 'stride': (25, -22),
              'hips': (0, 8, -3), 'spine': (0, 22, -4), 'chest': (0, 13, -3),
              'armL': ((-.19, -.29, .49), (-1, -.6, .14))}
STAFF_SWELL = {**STAFF_GUARD, 'root': (0, .055), 'dy': -.121, 'spine': (0, 18, 0),
               'armL': ((-.24, -.19, .32), (-1, -.75, .12))}
clip('staff:castGround', 1.37, [(0, STAFF_GUARD, 'SINE'), (.28, STAFF_SET, 'SINE'), (.69, STAFF_SET, 'EXPO_IN'),
                                (.83, STAFF_DROP, 'QUAD_OUT'), (1.03, STAFF_SWELL, 'SINE'), (1.37, STAFF_GUARD, 'SINE')],
     marks=dict(load=.69/1.37, contact=.83/1.37, end=1.03/1.37))
WARD_DRAW = {**STAFF_GUARD, 'dy': -.052, 'spine': (4, 6, -8), 'armL': ((-.12, .09, .37), (-1, -.55, -.52))}
WARD_OPEN = {**STAFF_GUARD, 'dy': -.017, 'spine': (-2, -5, -4), 'chest': (-4, -2, -7),
             'armL': ((-.33, .28, .22), (-1, -.4, .15))}
clip('staff:castWard', 1.12, [(0, STAFF_GUARD, 'SINE'), (.48, WARD_DRAW, 'SINE'), (.65, WARD_OPEN, 'QUAD_OUT'),
                             (.81, WARD_DRAW, 'SINE'), (1.12, STAFF_GUARD, 'SINE')],
     marks=dict(load=.48/1.12, contact=.65/1.12, end=.81/1.12))

# An axe cuts with a high elbow and checks the head on the way back.
# A hammer loads deeper and finishes lower with the weight over its lead leg.
AXE_GUARD = P_(dy=-.08, hips=(0, 7, 22), armR=((.32, -.16, .17), (1, -.45, -.55)))
AXE_DRAW = {**LOAD_H, 'armR': ((.33, .34, -.13), (1, .1, -.65))}
AXE_CHECK = {**END_S, 'dy': -.13, 'armR': ((-.08, -.28, .41), (.75, -.8, .25))}
MAUL_GUARD = P2(dy=-.11, hips=(0, 8, 20), chest=(0, 8, 11), stride=(16, -22))
MAUL_LOAD = {**HOLD2H, 'root': (0, -.07), 'dy': -.19}
MAUL_END = {**END2H, 'root': (0, .20), 'dy': -.25, 'chest': (5, 20, -8)}
for family, guard, load, contact, settle, times in [
    ('axe', AXE_GUARD, AXE_DRAW, HIT_S, AXE_CHECK, (.32, .43, .58, 1.04)),
    ('maul', MAUL_GUARD, MAUL_LOAD, HIT2H, MAUL_END, (.68, .79, 1.01, 1.62)),
]:
    l, h, e, d = times
    clip(family + ':stanceBlade', 1, [(0, guard, 'SINE'), (1, guard, 'SINE')], role='stance', loop=True)
    clip(family + ':heavy', d, [(0, guard, 'SINE'), (l * .65, load, 'SINE'), (l, load, 'SINE'),
                               (h, contact, 'EXPO_IN'), (e, settle, 'QUAD_OUT'), (d, guard, 'SINE')],
         marks=dict(load=l/d, contact=h/d, end=e/d))
clip('maul:sweep', 1.45, [(0, MAUL_GUARD, 'SINE'), (.52, HOLD2S, 'SINE'), (.66, HIT2S, 'EXPO_IN'),
                         (.89, {**END2S, 'dy': -.20}, 'QUAD_OUT'), (1.45, MAUL_GUARD, 'SINE')],
     marks=dict(load=.52/1.45, contact=.66/1.45, end=.89/1.45))

AXE_CUT = {**HIT_S, 'chest': (-5, 12, -19), 'armR': ((.13, -.13, .53), (1, -.52, -.1))}
clip('axe:sweep', .85, [(0, AXE_GUARD, 'SINE'), (.26, AXE_DRAW, 'SINE'), (.37, AXE_CUT, 'EXPO_IN'),
                       (.55, AXE_CHECK, 'QUAD_OUT'), (.85, AXE_GUARD, 'SINE')],
     marks=dict(load=.26/.85, contact=.37/.85, end=.55/.85))

POLE_GUARD = P2(dy=-.09, hips=(0, 7, 19), chest=(0, 6, 10), stride=(14, -19),
                 armR=((.28, -.34, -.012), (1, -.6, -.5)), armL=((-.08, -.17, .43), (-1, -.7, -.25)))
POLE_DRAW = {**POLE_GUARD, 'root': (0, -.075), 'dy': -.13, 'armR': ((.29, -.31, -.17), (1, -.45, -.7)),
             'armL': ((-.03, -.18, .33), (-1, -.7, -.3))}
POLE_JAB = {**POLE_GUARD, 'root': (0, .13), 'spine': (0, 15, -4), 'chest': (0, 13, -5),
            'armR': ((.14, -.29, .43), (1, -.7, -.2)), 'armL': ((-.04, -.16, .65), (-1, -.75, 0))}
POLE_HOOK = {**POLE_JAB, 'chest': (-7, 15, -25), 'armL': ((-.31, -.19, .39), (-.5, -.7, .3)),
             'armR': ((.02, -.34, .34), (1, -.65, 0))}
clip('pole:stanceBlade', 1, [(0, POLE_GUARD, 'SINE'), (1, POLE_GUARD, 'SINE')], role='stance', loop=True)
clip('pole:thrust', .98, [(0, POLE_GUARD, 'SINE'), (.29, POLE_DRAW, 'SINE'), (.42, POLE_JAB, 'EXPO_IN'),
                         (.56, POLE_DRAW, 'QUAD_OUT'), (.98, POLE_GUARD, 'SINE')],
     marks=dict(load=.29/.98, contact=.42/.98, end=.56/.98))
clip('pole:sweep', 1.13, [(0, POLE_GUARD, 'SINE'), (.34, POLE_DRAW, 'SINE'), (.46, POLE_JAB, 'EXPO_IN'),
                         (.68, POLE_HOOK, 'QUAD_OUT'), (1.13, POLE_GUARD, 'SINE')],
     marks=dict(load=.34/1.13, contact=.46/1.13, end=.68/1.13))

DAGGER_GUARD = P_(dy=-.11, hips=(0, 10, 17), chest=(0, 13, 5),
                  armR=((.26, -.13, .24), (1, -.6, -.5)), armL=((-.21, -.08, .33), (-1, -.6, -.3)))
DAGGER_LOAD = {**DAGGER_GUARD, 'armR': ((.30, -.09, .03), (1, -.6, -.55)), 'chest': (2, 10, 18)}
DAGGER_JAB = {**DAGGER_GUARD, 'root': (0, .07), 'chest': (-3, 17, -10),
              'armR': ((.12, -.13, .56), (1, -.5, .1))}
DAGGER_CUT = {**DAGGER_JAB, 'armR': ((-.05, -.16, .39), (.6, -.7, .3))}
clip('dagger:stanceBlade', 1, [(0, DAGGER_GUARD, 'SINE'), (1, DAGGER_GUARD, 'SINE')], role='stance', loop=True)
clip('dagger:cut', .53, [(0, DAGGER_GUARD, 'SINE'), (.15, DAGGER_LOAD, 'SINE'), (.21, DAGGER_JAB, 'EXPO_IN'),
                        (.31, DAGGER_CUT, 'QUAD_OUT'), (.53, DAGGER_GUARD, 'SINE')],
     marks=dict(load=.15/.53, contact=.21/.53, end=.31/.53))

# Preserve each kit's silhouette in motion. Staff carriers stay upright while the tower-shield
# fighter advances with the hips lower and the weapon clear of the shield rim.
for family, guard, drop in [('staff', STAFF_GUARD, .025), ('lash', LASH_GUARD, -.025)]:
    for name in ['walkF', 'walkB', 'strafeL', 'strafeR']:
        c = CLIPS[name]
        keys = [(t, {**p, 'dy': p['dy'] + drop, 'armR': guard['armR'], 'armL': guard['armL']}, ease)
                for t, p, ease in c['keys']]
        clip(family + ':' + name, c['dur'], keys, role='cycle', loop=True)

# Close shield exchange at 8:43 in the reference recording: the load-bearing shoulder yields
# first, the rear knee sinks, then the shield returns while the main hand stays ready.
for family, guard, recoil_depth in [('spear', SPEAR_GUARD, .055), ('lash', LASH_GUARD, .085)]:
    recoil = {**guard, 'root': (0, -recoil_depth), 'dy': guard['dy'] - .045,
              'spine': (4, -9, 9), 'chest': (4, -8, 12), 'head': (0, -3, 0)}
    rebrace = {**guard, 'dy': guard['dy'] - .018, 'spine': (0, 10, 4), 'head': (0, 2, 0)}
    clip(family + ':blockStagger', .47, [(0, guard, 'QUAD_OUT'), (.07, recoil, 'SINE'),
                                        (.24, rebrace, 'SINE'), (.47, guard, 'SINE')], role='stagger')
CAST_INTERRUPT = {**RECOIL, 'root': (.035, -.065), 'armR': STAFF_GUARD['armR'],
                  'armL': ((-.42, .07, .17), (-1, -.4, -.35))}
clip('staff:hitStagger', .54, [(0, STAFF_GUARD, 'QUAD_OUT'), (.08, CAST_INTERRUPT, 'SINE'),
                             (.26, CAST_SETTLE, 'SINE'), (.54, STAFF_GUARD, 'SINE')], role='stagger')

# death fall: authored for the GLB only. The game hands death to the ragdoll, so the pack never routes it.
BUCKLE = P_(dy=-.26, spine=(8, 24, -6), chest=(6, 14, -4), head=(14, 20, 0), armR=((.38, -.40, .10), (1, -.6, 0)),
            armL=((-.36, -.38, .10), (-1, -.6, 0)), stride=(-10, -30))
SLUMP = P_(dy=-.48, spine=(14, 55, -10), chest=(8, 22, -6), head=(18, 30, 0), armR=((.30, -.60, .20), (1, -.4, .2)),
           armL=((-.30, -.58, .24), (-1, -.4, .2)), thighL=(0, -100, 0), shinL=(0, 140, 0), thighR=(0, -60, 0), shinR=(0, 120, 0))
clip('death', 1.2, [(0, GUARD, 'QUAD_OUT'), (.25, BUCKLE, 'SINE'), (.80, SLUMP, 'QUAD_IN'), (1.2, SLUMP, 'LINEAR')], role='death')

# Draw from high on the weapon side and finish across the opposite hip. The one-hand
# fighter turns freely, the shielded draw stays to the side, and the greatblade loads the rear knee.
for prefix, guard, travel, reach, depth, total in [
    ('1h:', {**GUARD, 'armL': OFF_G}, .115, .59, .104, .76),
    ('', GUARD, .075, .55, .112, .84),
    ('2h:', GUARD2, .17, .62, .155, 1.26),
]:
    two = prefix == '2h:'
    off = guard['armL']
    draws = ((.23, .36, -.105), (1, -.13, -.48))
    draw = {**guard, 'root': (.04, -.065 if two else -.034), 'dy': -depth * .53,
            'hips': (3, 4, 27 if two else 18), 'spine': (8, -3, 27 if two else 19), 'chest': (5, -4, 17),
            'armR': draws, 'armL': ((.12, .28, -.05), (-1, -.2, -.45)) if two else off}
    cut = {**guard, 'root': (-.042, travel), 'dy': -depth, 'hips': (-4, 9, -16),
           'spine': (-8, 17 if two else 11, -15), 'chest': (-7, 7, -12), 'stride': (27 if two else 19, -16),
           'armR': ((.09, -.095, reach), (1, -.72, 0)),
           'armL': ((-.03, -.17, reach - .065), (-1, -.6, 0)) if two else off}
    across = {**cut, 'root': (-.055, travel * 1.08), 'dy': -depth * .97,
              'spine': (-10, 18 if two else 13, -23), 'chest': (-8, 9, -19),
              'armR': ((-.29, -.28, .35), (.4, -.75, .2)),
              'armL': ((-.37, -.30, .30), (-.5, -.7, .2)) if two else off}
    load, contact, settle = (.43, .59, .77) if two else (.38, .53, .71)
    clip(prefix + 'swordD', total, [(0, guard, 'SINE'), (total * .26, draw, 'SINE'),
         (total * load, {**draw, 'dy': draw['dy'] - .022}, 'EXPO_IN'),
         (total * contact, cut, 'QUAD_OUT'), (total * settle, across, 'SINE'), (total, guard, 'SINE')],
         marks=dict(load=load, contact=contact, end=settle))

for family, guard in [('lash', LASH_GUARD), ('spear', SPEAR_GUARD)]:
    raised = {**guard, 'armL': SHIELD_UP, 'dy': guard['dy'] - .035,
              'spine': (2, 9, 9), 'chest': (1, 5, 8)}
    clip(family + ':block', .32, [(0, guard, 'QUAD_OUT'), (.32, raised, 'SINE')], role='guard')

# ---------------------------------------------------------------- blender rig + keys
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
arm = bpy.data.armatures.new('Rig'); rig = bpy.data.objects.new('Rig', arm)
bpy.context.scene.collection.objects.link(rig); bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
for n, h, t, par in BONES:
    eb = arm.edit_bones.new(n); eb.head = B(h); eb.tail = B(t)
    if par: eb.parent = arm.edit_bones[par]; eb.use_connect = False
bpy.ops.object.mode_set(mode='POSE')
REST_M = {b.name: b.matrix_local.copy() for b in arm.bones}
ORDER = [n for n, *_ in BONES]

def posed_matrices(D, P):
    M = {}
    for n in ORDER:
        rr = REST_M[n].to_3x3()
        M[n] = Matrix.Translation(B(P[n])) @ (C @ D[n] @ C.inverted() @ rr).to_4x4()
    return M

def basis(M):
    out = {}
    for n in ORDER:
        par = PARENT[n]
        if par is None: out[n] = REST_M[n].inverted() @ M[n]
        else: out[n] = (REST_M[par].inverted() @ REST_M[n]).inverted() @ M[par].inverted() @ M[n]
    return out

# key offsets in frames at 60 fps (negative = earlier): the chain the weight travels along
OVERLAP = {'hips': -5, 'thighL': -5, 'shinL': -5, 'footL': -5, 'thighR': -5, 'shinR': -5, 'footR': -5,
           'spine': -3, 'chest': -2, 'neck': -1, 'head': -1, 'clavL': -1, 'clavR': -1, 'forearmL': 1, 'forearmR': 1}
INTERP = {'BEZIER': ('BEZIER', 'AUTO'), 'SINE': ('SINE', 'EASE_IN_OUT'), 'LINEAR': ('LINEAR', 'AUTO'),
          'EXPO_IN': ('EXPO', 'EASE_IN'), 'QUAD_OUT': ('QUAD', 'EASE_OUT'), 'QUAD_IN': ('QUAD', 'EASE_IN')}
scene = bpy.context.scene; scene.render.fps = FPS
pack = {'version': 2, 'er': True, 'sources': {'er-moves': 'original keyframes, tools/blender/build_er_clips.py'},
        'weights': {'stance': .5, 'guard': .62, 'action': .9, 'cycle': .5, 'stagger': .85},
        'clips': {}, 'variants': {}, 'joints': JOINTS}

for name, c in CLIPS.items():
    act = bpy.data.actions.new(name); rig.animation_data_create(); rig.animation_data.action = act
    # Overlapping action: on a strike the hips and legs reach each pose first, the spine and chest a beat later and
    # the arm last, so the swing travels up the body (hips lead, shoulders follow, the blade comes last). The first
    # and last keys (the guard) stay put, so the clip still starts and ends on the stance it blends from.
    lead = c['role'] in ('action', 'death') and not c['loop']
    nk = len(c['keys']); interp = {}
    for ki, (t, spec, ip) in enumerate(c['keys']):
        f0 = 1 + round(t * FPS)
        bs = basis(posed_matrices(*solve(spec)))
        for n in ORDER:
            f = f0 + (OVERLAP.get(n, 0) if lead and 0 < ki < nk - 1 else 0)
            pb = rig.pose.bones[n]; loc, q, _ = bs[n].decompose()
            pb.rotation_mode = 'QUATERNION'; pb.rotation_quaternion = q; pb.location = loc
            pb.keyframe_insert('rotation_quaternion', frame=f); pb.keyframe_insert('location', frame=f)
            interp[(n, f)] = INTERP[ip]
    for fc in act.fcurves:
        bn = fc.data_path.split('"')[1]
        for kp in fc.keyframe_points:
            ip, ease = interp.get((bn, round(kp.co[0])), ('BEZIER', 'AUTO'))
            kp.interpolation = ip; kp.easing = ease
    # sample the evaluated rig
    n_frames = round(c['dur'] * FPS) + 1; raw = []
    for i in range(n_frames):
        scene.frame_set(1 + i)
        J = {}
        for j, b in ATTACH.items():
            pb = rig.pose.bones[b]
            J[j] = G(pb.matrix @ REST_M[b].inverted() @ B(R[j]))
        pel = J['pelvis']; row = []
        rootv = G(rig.pose.bones['hips'].head) - HEAD['hips']   # the hips bone's own travel = the authored root
        for j in JOINTS:
            v = Vector((rootv.x, pel.y - R['pelvis'].y, rootv.z)) if j == 'pelvis' else J[j] - pel
            row += [round(v.x, 4), round(v.y, 4), round(v.z, 4)]
        raw.append(row)
    m = c['marks']
    pack['clips'][name] = {'source': 'er-moves', 'name': name, 'duration': c['dur'], 'role': c['role'],
                           'peak': round(m['contact'], 4) if m else .5, 'raw': raw, 'loop': c['loop'],
                           **({'marks': {k: round(v, 4) for k, v in m.items()}} if m else {})}
    pack['variants'][name] = [name]
    tr = rig.animation_data.nla_tracks.new(); tr.name = name; tr.strips.new(name, 1, act); act.use_fake_user = True
    rig.animation_data.action = None
    print(f'{name}: {n_frames} frames')

with open(OUT_JSON, 'w') as fh: json.dump(pack, fh, separators=(',', ':'))
print('wrote', OUT_JSON)
if OUT_GLB:
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', export_animations=True,
                              export_animation_mode='NLA_TRACKS', export_yup=True, export_def_bones=False)
    print('wrote', OUT_GLB)

if OUT_BLEND:
    for track in rig.animation_data.nla_tracks:
        track.mute = True
    rig.animation_data.action = bpy.data.actions['spear:swordT']
    scene.frame_end = 51
    scene.frame_set(23)
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
