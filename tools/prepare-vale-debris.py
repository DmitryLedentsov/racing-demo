"""Blender: -b -t 2 -P tools/prepare-vale-debris.py -- extracted_dir output_dir"""
import bpy
import json
import struct
import sys
from pathlib import Path
from mathutils import Vector

source, output = map(Path, sys.argv[sys.argv.index('--')+1:])
output.mkdir(parents=True, exist_ok=True)
buffer = bytearray()
manifest = []

def put(data, code):
    start = len(buffer)
    buffer.extend(struct.pack('<'+code*len(data), *data))
    return start

for i, name in enumerate(('cone_a', 'cone_b', 'fallen_branch')):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(next((source/str(i)).glob('*.fbx')).resolve()))
    objects = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objects: ob.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    ob = bpy.context.object
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ob.data.calc_loop_triangles()
    target = 240 if i < 2 else 480
    if len(ob.data.loop_triangles) > target:
        mod = ob.modifiers.new('Debris decimation', 'DECIMATE'); mod.ratio = target/len(ob.data.loop_triangles)
        bpy.ops.object.modifier_apply(modifier=mod.name)
    mesh = ob.data; mesh.calc_loop_triangles()
    low = Vector(tuple(min(v.co[j] for v in mesh.vertices) for j in range(3)))
    high = Vector(tuple(max(v.co[j] for v in mesh.vertices) for j in range(3)))
    center = (low+high)*.5; center.z=low.z
    size = max(high-low)
    uv = mesh.uv_layers.active.data
    vertices, indices, seen = [], [], {}
    for tri in mesh.loop_triangles:
        for l in tri.loops:
            p=(mesh.vertices[mesh.loops[l].vertex_index].co-center)/size
            n=mesh.corner_normals[l].vector; u,v=uv[l].uv
            key=tuple(round(float(a),6) for a in (p.x,p.z,-p.y,n.x,n.z,-n.y,u,v))
            if key not in seen: seen[key]=len(vertices)//8;vertices.extend(key)
            indices.append(seen[key])
    manifest.append(dict(material=name,vertices=len(vertices)//8,vOffset=put(vertices,'f'),indices=len(indices),iOffset=put(indices,'I')))
(output/'models.json').write_text(json.dumps(manifest,separators=(',',':')))
(output/'models.bin').write_bytes(buffer)
