"""Extract the five full-detail FBX pines from the supplied GLB.
Run in Blender: blender -b -t 2 -P tools/prepare-vale-pines.py -- GLB FBX_DIR
The runtime LODs are exported separately from exact GLB UV islands.
"""
import bpy
import sys
from pathlib import Path
from mathutils import Matrix

args = sys.argv[sys.argv.index('--') + 1:]
source, fbx = Path(args[0]), Path(args[-1])
fbx.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source.resolve()))
variants = ['FlorasynthTree', 'FlorasynthTree.001', 'FlorasynthTree.002',
            'Ponderosa Pine seedling.001', 'Ponderosa Pine seedling.002']

for i, name in enumerate(variants):
    origin = bpy.data.objects[name].matrix_world.translation.copy()
    parts = []
    bpy.ops.object.select_all(action='DESELECT')
    for suffix in ('_branches', '_foliage'):
        src = bpy.data.objects[name + suffix]
        ob = bpy.data.objects.new(src.name + '_export', src.data.copy())
        bpy.context.collection.objects.link(ob)
        ob.data.transform(Matrix.Translation(-origin) @ src.matrix_world)
        ob.select_set(True)
        parts.append(ob)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.export_scene.fbx(filepath=str((fbx / f'Ponderosa_{i+1}.fbx').resolve()), use_selection=True,
                             axis_forward='-Z', axis_up='Y', path_mode='COPY', embed_textures=True,
                             add_leaf_bones=False, bake_anim=False)
    for ob in parts:bpy.data.objects.remove(ob, do_unlink=True)
