"""Blender background bake: 4 scanned stones, centred and scaled to unit size."""
from pathlib import Path
from tempfile import TemporaryDirectory
import bpy
import io
import mathutils
import numpy as np
import zipfile
import subprocess

root = Path(__file__).resolve().parents[1]
source = root / 'частицы'
bpy.ops.wm.read_factory_settings(use_empty=True)


def prepare(obj, albedo, normal, name):
    obj.data = obj.data.copy()
    obj.data.transform(obj.matrix_world)
    obj.parent = None
    obj.matrix_world = mathutils.Matrix.Identity(4)
    lo = mathutils.Vector(tuple(min(v.co[k] for v in obj.data.vertices) for k in range(3)))
    hi = mathutils.Vector(tuple(max(v.co[k] for v in obj.data.vertices) for k in range(3)))
    centre = (lo + hi) / 2
    scale = 1 / max(hi - lo)
    obj.data.transform(mathutils.Matrix.Scale(scale, 4) @ mathutils.Matrix.Translation(-centre))
    obj.name = name
    # Keep scanned surface detail while allowing local road albedo to tint each
    # instance. Normalize photographed luminance around .55 in linear space.
    image = bpy.data.images.load(str(albedo), check_existing=False)
    image.scale(128, 128)
    pixels = np.array(image.pixels[:], dtype=np.float32).reshape(-1, 4)
    luma = pixels[:, :3] @ np.array([.2126, .7152, .0722], np.float32)
    luma = np.clip(luma * (.55 / max(.03, float(np.mean(luma)))), .06, 1)
    pixels[:, :3] = luma[:, None]
    pixels[:, 3] = 1
    image.pixels[:] = pixels.ravel()
    image.name = name + '_albedo'
    image.file_format = 'PNG'
    image.pack()
    nmap = bpy.data.images.load(str(normal), check_existing=False)
    nmap.colorspace_settings.name = 'Non-Color'
    nmap.scale(128, 128)
    nmap.pack()
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(node for node in mat.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Roughness'].default_value = .87
    col = mat.node_tree.nodes.new('ShaderNodeTexImage'); col.image = image
    nor = mat.node_tree.nodes.new('ShaderNodeTexImage'); nor.image = nmap
    normal_node = mat.node_tree.nodes.new('ShaderNodeNormalMap')
    normal_node.inputs['Strength'].default_value = .8
    links = mat.node_tree.links
    links.new(col.outputs['Color'], bsdf.inputs['Base Color'])
    links.new(nor.outputs['Color'], normal_node.inputs['Color'])
    links.new(normal_node.outputs['Normal'], bsdf.inputs['Normal'])
    obj.data.materials.clear(); obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.material_index = 0
    return obj


with TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    out = tmp / 'particle-rocks.glb'
    with zipfile.ZipFile(source / 'lowpoly-rocks-free-download.zip') as z:
        with zipfile.ZipFile(io.BytesIO(z.read('source/freeversion.zip'))) as nested:
            nested.extractall(tmp)
    folder = tmp / 'freeversion'
    bpy.ops.import_scene.fbx(filepath=str(folder / 'rocks.fbx'))
    rocks = []
    for index in [90, 86, 83]:
        name = f'rock{index:03d}_LOD4'
        obj = bpy.data.objects.get(name.lower())
        rocks.append(prepare(obj, folder / (name+'_albedo.jpg'), folder / (name+'_normal.jpg'), f'Pebble_{len(rocks)}'))
    # A close-camera chunk from the higher detail photogrammetry pack.
    with zipfile.ZipFile(source / 'lowpoly-rocks-free-download_400.zip') as z:
        z.extractall(tmp / '400')
    folder = tmp / '400'
    name = 'rock_009_LOD4'
    with bpy.data.libraries.load(str(folder / 'source/rock_001.blend'), link=False) as (src, dst):
        dst.objects = [name]
    obj = dst.objects[0]
    bpy.context.collection.objects.link(obj)
    rocks.append(prepare(obj, folder / 'textures' / (name+'.jpeg'), folder / 'textures' / (name+'_normal.jpeg'), 'Pebble_3'))
    bpy.ops.object.select_all(action='DESELECT')
    for obj in rocks:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = rocks[0]
    bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB', use_selection=True, export_yup=True, export_animations=False)
    print('Baked', [(obj.name, len(obj.data.polygons)) for obj in rocks], out)
    subprocess.run(['python', str(root / 'tools/pack-particle-rocks.py'), str(out), str(root / 'assets/vfx')], check=True)
