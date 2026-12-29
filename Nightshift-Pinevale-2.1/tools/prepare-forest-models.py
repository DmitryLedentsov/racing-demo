"""Blender background exporter for the user-provided forest source assets.
Run: blender -b -t 2 -P tools/prepare-forest-models.py -- INPUT_DIR OUTPUT_DIR
"""
import bpy, sys, os, json, struct, re
from mathutils import Vector
from pathlib import Path
src,out=map(lambda s:Path(s).resolve(),sys.argv[sys.argv.index('--')+1:])
out.mkdir(parents=True,exist_ok=True)
manifest={'trees':[],'rocks':[],'rocksMobile':[],'fern':[]}
buf=bytearray()
def put(values,fmt):
    while len(buf)%4:buf.append(0)
    offset=len(buf)
    buf.extend(struct.pack('<'+fmt*len(values),*values))
    return offset
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
def load_fbx(path):
    reset();bpy.ops.import_scene.fbx(filepath=str(path))
def parts(o,scale,material_of,ground=0):
    m=o.data;m.calc_loop_triangles()
    mat=o.matrix_world.to_3x3();nm=mat.inverted().transposed()
    uv=m.uv_layers.active.data
    groups={}
    for tri in m.loop_triangles:
        key=material_of(m.materials[tri.material_index].name)
        ps,indices,seen=groups.setdefault(key,([],[],{}))
        for l in tri.loops:
            p=mat@m.vertices[m.loops[l].vertex_index].co
            n=(nm@m.corner_normals[l].vector).normalized()
            u,v=uv[l].uv
            a=tuple(round(float(x),6) for x in (p.x/scale,(p.z-ground)/scale,-p.y/scale,n.x,n.z,-n.y,u,v))
            i=seen.get(a)
            if i is None:i=len(ps)//8;seen[a]=i;ps.extend(a)
            indices.append(i)
    result=[]
    for key,(data,idx,_) in groups.items():
        result.append({'material':key,'vertices':len(data)//8,'vOffset':put(data,'f'),'indices':len(idx),'iOffset':put(idx,'I')})
    return result
def bounds(o):
    mat=o.matrix_world.to_3x3()
    return [mat@Vector(c) for c in o.bound_box]
def decimate(o,target):
    bpy.context.view_layer.objects.active=o;o.select_set(True)
    o.data.calc_loop_triangles()
    mod=o.modifiers.new('Runtime LOD','DECIMATE');mod.ratio=min(1,target/len(o.data.loop_triangles))
    bpy.ops.object.modifier_apply(modifier=mod.name);o.select_set(False)
for pack,names in [('pine',['Pine_big_1','Pine_big_3','Pine_large_2']),('fir',['Christmas tree_2','Christmas tree_6'])]:
    f=next((src/pack/'source').glob('*.fbx'));load_fbx(f)
    for name in names:
        lod0=bpy.data.objects[name+'_LOD0'];scale=max(p.z for p in bounds(lod0))
        ident=name.replace(' ','_')
        lods=[]
        for i in range(4):
            obj=bpy.data.objects[name+('_Billboard_LOD3' if pack=='pine' and i==3 else '_LOD'+str(i))]
            def material_of(n):
                if i==3:return ident+'_billboard'
                return pack+('_bark' if 'Bark' in n else '_foliage')
            lods.append(parts(obj,scale,material_of))
        manifest['trees'].append({'name':ident,'levels':lods,'originalHeight':scale})
reset();bpy.ops.wm.open_mainfile(filepath=str(next((src/'rocks').glob('*.blend'))))
for o in sorted(list(bpy.data.objects),key=lambda x:x.name):
    if o.type!='MESH':continue
    b=bounds(o);size=max(max(v.x for v in b)-min(v.x for v in b),max(v.y for v in b)-min(v.y for v in b))
    decimate(o,1200)
    manifest['rocks'].append(parts(o,size,lambda n:'rock'))
    decimate(o,420)
    manifest['rocksMobile'].append(parts(o,size,lambda n:'rock'))
reset();bpy.ops.wm.open_mainfile(filepath=str(next((src/'fern').glob('*.blend'))))
for o in sorted(list(bpy.data.objects),key=lambda x:x.name):
    if o.type!='MESH':continue
    # Keep authored world-meter scale (plant placement supplies the variation).
    decimate(o,450)
    manifest['fern'].append(parts(o,1,lambda n:'fern'))
(out/'models.bin').write_bytes(buf)
(out/'models.json').write_text(json.dumps(manifest,separators=(',',':')))
print('EXPORT',len(buf),[(t['name'],[sum(p['indices']//3 for p in l) for l in t['levels']]) for t in manifest['trees']])
