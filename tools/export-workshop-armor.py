"""Bake the original Blender study at bind pose into small game geometry groups."""
import bpy, json, sys
from collections import defaultdict
from pathlib import Path
args=sys.argv[sys.argv.index("--")+1:]
out=Path(args[0])
coll=bpy.data.collections["02 Armor | removable fitted layers"]
deps=bpy.context.evaluated_depsgraph_get()
groups={}
for o in coll.objects:
    e=o.evaluated_get(deps)
    m=e.to_mesh()
    try:
        m.calc_loop_triangles()
        slot="legs" if o.name.startswith("Shin") else "torso"
        color=next((x.name for x in o.data.materials if x),"")
        finish="trim" if "bronze" in color else "cloth" if "canvas" in color else "hide" if "hide" in color else "armor"
        fit="robe" if o.name.startswith("Robe |") else "plate"
        key=(slot,o.parent_bone,finish,fit)
        g=groups.setdefault(key,dict(slot=slot,bone=o.parent_bone,finish=finish,fit=fit,position=[]))
        for tri in m.loop_triangles:
            for i in tri.vertices:
                p=o.matrix_world@m.vertices[i].co
                g["position"].extend((round(p.x,5),round(p.z,5),round(-p.y,5)))
    finally:
        e.to_mesh_clear()
assert len(groups)>=7
data=dict(version=1,source="Original Steel Duel Blender workshop",groups=list(groups.values()))
path=out.with_suffix(".tmp")
path.write_text(json.dumps(data,separators=(",",":")))
path.replace(out)
print("Exported",len(groups),"fitted geometry groups and",sum(len(g["position"])//9 for g in groups.values()),"triangles")
