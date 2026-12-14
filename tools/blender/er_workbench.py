# Opens the ?anim=er clips in the Blender app for hand-tuning, wearing the fighter.glb mesh, with an optional
# reference video behind the camera for timing (that video is the user's own footage and stays outside the repo).
#
#   ~/.local/bin/blender --python tools/blender/er_workbench.py -- [reference.mp4 [start_seconds]] [--save out.blend]
#
# Nothing here writes to web/: the clip pack is rebuilt into a temp file so the GUI session can be thrown away.
# To ship a change, edit the poses in build_er_clips.py and rerun it headless (see its header).
import bpy, sys, os, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
save = None
if '--save' in args:
    i = args.index('--save'); save = args[i + 1]; del args[i:i + 2]
ref = args[0] if args else None
ref_start = float(args[1]) if len(args) > 1 else 0.0

# 1. build the rig and every clip (same code that ships the pack), output to a throwaway JSON
argv0 = sys.argv
sys.argv = ['blender', '--', os.path.join(tempfile.gettempdir(), 'er-moves-workbench.json')]
src = open(os.path.join(HERE, 'build_er_clips.py')).read()
g = {'__name__': 'er_build', '__file__': os.path.join(HERE, 'build_er_clips.py')}
exec(compile(src, 'build_er_clips.py', 'exec'), g)
sys.argv = argv0
rig = g['rig']; CLIPS = g['CLIPS']; FPS = g['FPS']; scene = bpy.context.scene

# 2. dress the rig in the game mesh: same bone names and bind as build_fighter.py, so retarget the skin modifier
bpy.ops.object.mode_set(mode='OBJECT')
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, 'web', 'models', 'fighter.glb'))
for o in set(bpy.data.objects) - before:
    if o.type == 'MESH' and o.name.startswith('FighterBody'):
        mw = o.matrix_world.copy(); o.parent = rig; o.matrix_world = mw
        for m in o.modifiers:
            if m.type == 'ARMATURE': m.object = rig
for o in set(bpy.data.objects) - before:
    if o.type == 'ARMATURE' or (o.type == 'MESH' and not o.name.startswith('FighterBody')):
        bpy.data.objects.remove(o, do_unlink=True)
rig.show_in_front = True; rig.data.display_type = 'STICK'

# 3. ground, light, a low side-on camera like the coliseum broadcast
bpy.ops.mesh.primitive_plane_add(size=8); bpy.context.object.name = 'Floor'
bpy.ops.object.light_add(type='SUN', rotation=(0.8, 0.2, 0.6))
bpy.ops.object.camera_add(location=(6.0, -0.6, 1.1), rotation=(1.5708, 0, 1.4708))
cam = bpy.context.object; cam.name = 'SideCam'; scene.camera = cam; cam.data.lens = 40

# 4. clips: every one is an NLA track; start on swordS as the active action, its marks as timeline markers
for tr in rig.animation_data.nla_tracks: tr.mute = True
def show(name):
    c = CLIPS[name]; rig.animation_data.action = bpy.data.actions[name]
    scene.frame_start, scene.frame_end = 1, 1 + round(c['dur'] * FPS)
    scene.timeline_markers.clear()
    for k, v in (c['marks'] or {}).items(): scene.timeline_markers.new(k, frame=1 + round(v * FPS))
    scene.frame_set(1)
show('swordS')
scene.render.fps = FPS

# 5. the reference footage as the camera's background, frame-aligned to the clip start
if ref and os.path.exists(ref):
    mc = bpy.data.movieclips.load(ref)
    cam.data.show_background_images = True
    bg = cam.data.background_images.new(); bg.source = 'MOVIE_CLIP'; bg.clip = mc
    bg.alpha = .55; bg.display_depth = 'BACK'; bg.frame_method = 'FIT'
    bg.clip_user.use_render_undistorted = False
    mc.frame_offset = round(ref_start * mc.fps) if mc.fps else 0
    print('reference', ref, 'from', ref_start, 's')

# 6. GUI: look through the camera in solid shading, timeline at the bottom
def setup_view():
    for win in bpy.context.window_manager.windows:
        for area in win.screen.areas:
            if area.type == 'VIEW_3D':
                sp = area.spaces.active; sp.shading.type = 'SOLID'; sp.overlay.show_bones = True
                sp.region_3d.view_perspective = 'CAMERA'
    return None
if not bpy.app.background:
    bpy.app.timers.register(setup_view, first_interval=0.5)

note = bpy.data.texts.new('ER clips - read me')
note.write('Clips: ' + ', '.join(CLIPS) + '\n'
           'Switch clip: Python console ->  show = bpy.app.driver_namespace["er_show"]; show("swordT")\n'
           'Or the NLA editor: un-mute and solo a track.\n'
           'Shipping a change: edit build_er_clips.py, rerun it headless; this file is a throwaway view.\n')
bpy.app.driver_namespace['er_show'] = show
if save: bpy.ops.wm.save_as_mainfile(filepath=save)
print('workbench ready:', ', '.join(CLIPS))
