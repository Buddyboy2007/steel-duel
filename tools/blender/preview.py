# Cycles CPU turntable stills of a GLB:  blender -b --python tools/blender/preview.py -- in.glb outprefix
import bpy, sys, math
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]
src, pre = a[0], a[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 24
sc.render.resolution_x, sc.render.resolution_y = 520, 900
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (.35, .37, .4, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .6
for o in bpy.data.objects:
    if o.type == 'MESH':
        for m in o.data.materials:
            m.use_nodes = True; bsdf = m.node_tree.nodes.get('Principled BSDF')
            col = m.node_tree.nodes.new('ShaderNodeVertexColor'); col.layer_name = ''
            mix = m.node_tree.nodes.new('ShaderNodeMixRGB'); mix.blend_type = 'MULTIPLY'; mix.inputs[0].default_value = 1
            mix.inputs[1].default_value = m.diffuse_color
            m.node_tree.links.new(col.outputs[0], mix.inputs[2]); m.node_tree.links.new(mix.outputs[0], bsdf.inputs['Base Color'])
            bsdf.inputs['Roughness'].default_value = .55
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
sun.data.energy = 3.5; sun.rotation_euler = (math.radians(50), 0, math.radians(30))
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
views = {'front': (0, -1), 'q34': (.7, -.7), 'side': (1, 0), 'back': (0, 1)}
for name, (x, y) in views.items():
    cam.data.lens = 50
    cam.location = Vector((x * 4.2, y * 4.2, .95))
    d = Vector((0, 0, .9)) - cam.location; cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = f'{pre}-{name}.png'; bpy.ops.render.render(write_still=True)
# head close-up
cam.data.lens = 50; sc.render.resolution_x = sc.render.resolution_y = 520
for name, (x, y) in {'face': (.35, -1), 'faceside': (1, -.15)}.items():
    cam.location = Vector((x * .75, y * .75, 1.67)); d = Vector((0, 0, 1.665)) - cam.location
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = f'{pre}-{name}.png'; bpy.ops.render.render(write_still=True)
