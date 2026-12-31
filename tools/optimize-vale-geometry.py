"""Reduce packed Pinevale meshes offline without touching placement or textures.
Run: blender -b -t 2 -P tools/optimize-vale-geometry.py -- INPUT OUTPUT
INPUT and OUTPUT contain forest/, pines/ and debris/ model archives.
"""
import json
from pathlib import Path
import sys
import bpy
import numpy as np

source, output = map(Path, sys.argv[sys.argv.index('--') + 1:])


def components(vertex_count, faces):
    parent = list(range(vertex_count))
    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for a, b, c in faces:
        r = root(a)
        parent[root(b)] = r
        parent[root(c)] = r
    groups = {}
    for i, face in enumerate(faces):
        groups.setdefault(root(face[0]), []).append(i)
    return list(groups.values())


def reduce_cards(vertices, faces, ratio):
    # Transparent needles are already two-triangle cards. Never collapse
    # across a card or distort its UVs; remove redundant overlapping cards.
    groups = components(len(vertices), faces)
    if len(groups) < 8:
        return vertices, faces
    positions = vertices[:, :3]
    origin = positions.min(0)
    span = max(float(np.ptp(positions, axis=0).max()), 1e-6)
    bins = {}
    for ids in groups:
        triangles = positions[faces[ids]]
        normal = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
        area = np.linalg.norm(normal, axis=1).sum() * .5
        center = (triangles.min(axis=(0, 1)) + triangles.max(axis=(0, 1))) * .5
        axis = int(np.argmax(np.abs(normal.sum(0))))
        cell = (*np.floor((center-origin)/span*10).astype(int), axis)
        bins.setdefault(cell, []).append((area, ids))
    # Keep the largest complete card in each spatial/orientation bucket,
    # then cover progressively denser regions. Sparse silhouettes survive.
    for items in bins.values():
        items.sort(key=lambda item: item[0], reverse=True)
    selected = []
    target = round(len(faces)*ratio)
    while bins and len(selected) < target:
        for cell, items in list(bins.items()):
            selected.extend(items.pop(0)[1])
            if not items:
                del bins[cell]
    return vertices, faces[np.sort(selected)]


def collapse(vertices, faces, ratio, name):
    # Reconnect positional seams for watertight collapse while retaining the
    # supplied UV and custom normal independently at every face corner.
    positions, mapping = np.unique(vertices[:, :3], axis=0, return_inverse=True)
    welded = mapping[faces]
    valid = (welded[:, 0] != welded[:, 1]) & (welded[:, 1] != welded[:, 2]) & (welded[:, 2] != welded[:, 0])
    original = faces[valid]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(positions.tolist(), [], welded[valid].tolist())
    mesh.update()
    uv = mesh.uv_layers.new(name='Source UV')
    corner = vertices[original.reshape(-1)]
    uv.data.foreach_set('uv', corner[:, 6:8].astype(np.float32).reshape(-1))
    mesh.polygons.foreach_set('use_smooth', np.ones(len(mesh.polygons), dtype=bool))
    normals = corner[:, 3:6].copy()
    lengths = np.linalg.norm(normals, axis=1)
    normals[lengths > 1e-8] /= lengths[lengths > 1e-8, None]
    mesh.normals_split_custom_set(normals.tolist())
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    mod = obj.modifiers.new('Offline shape reduction', 'DECIMATE')
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    result = evaluated.to_mesh()
    result.calc_loop_triangles()
    out = []
    indices = []
    seen = {}
    for face in result.loop_triangles:
        for loop_index in face.loops:
            loop = result.loops[loop_index]
            position = result.vertices[loop.vertex_index].co
            normal = result.corner_normals[loop_index].vector
            texcoord = result.uv_layers.active.data[loop_index].uv
            key = tuple(position) + tuple(normal) + tuple(texcoord)
            if key not in seen:
                seen[key] = len(out)
                out.append(key)
            indices.append(seen[key])
    evaluated.to_mesh_clear()
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.meshes.remove(mesh)
    if not out:
        return vertices, faces
    return np.asarray(out, dtype='<f4'), np.asarray(indices, dtype='<u4').reshape(-1, 3)


def reduce_solid(vertices, faces, ratio, name):
    # A thin protrusion or unusual stone must retain its authored envelope.
    lo, hi = vertices[:, :3].min(0), vertices[:, :3].max(0)
    tolerance = float(max(hi-lo))*.025
    while ratio < .99:
        reduced, indices = collapse(vertices, faces, ratio, name)
        if np.max(np.abs(reduced[:, :3].min(0)-lo)) <= tolerance and np.max(np.abs(reduced[:, :3].max(0)-hi)) <= tolerance:
            return reduced, indices
        ratio += .15
    return vertices, faces


def clean(vertices, faces):
    triangles = vertices[faces, :3].astype(np.float64)
    cross = np.cross(triangles[:, 1]-triangles[:, 0], triangles[:, 2]-triangles[:, 0])
    valid = np.linalg.norm(cross, axis=1) > 0
    faces, cross = faces[valid], cross[valid]
    vertices = vertices.copy()
    bad = np.linalg.norm(vertices[:, 3:6], axis=1) < .5
    if np.any(bad):
        normal = np.zeros((len(vertices), 3), dtype=np.float64)
        for i in range(3):
            np.add.at(normal, faces[:, i], cross)
        lengths = np.linalg.norm(normal, axis=1)
        fix = bad & (lengths > 0)
        vertices[fix, 3:6] = normal[fix]/lengths[fix, None]
        vertices[bad & ~fix, 3:6] = (0, 1, 0)
    return vertices, faces


def optimize_archive(kind):
    directory = source/kind
    dest = output/kind
    dest.mkdir(parents=True, exist_ok=True)
    manifest = json.loads((directory/'models.json').read_text())
    data = (directory/'models.bin').read_bytes()
    packed = bytearray()
    totals = [0, 0]

    def part(p, ratio=1., cards=False):
        vertices = np.frombuffer(data, '<f4', p['vertices']*8, p['vOffset']).reshape(-1, 8)
        faces = np.frombuffer(data, '<u4', p['indices'], p['iOffset']).reshape(-1, 3)
        source_count = len(faces)
        if ratio < 1 and len(faces) > 24:
            vertices, faces = reduce_cards(vertices, faces, ratio) if cards else reduce_solid(vertices, faces, ratio, p['material'])
        vertices, faces = clean(vertices, faces)
        used, indices = np.unique(faces.reshape(-1), return_inverse=True)
        vertices = vertices[used]
        if not len(vertices) or not np.isfinite(vertices).all():
            raise ValueError(f'Invalid resulting geometry: {p["material"]}')
        p.update(sourceIndices=p.get('sourceIndices', source_count*3), vertices=len(vertices), vOffset=len(packed))
        packed.extend(vertices.astype('<f4').tobytes())
        p.update(indices=len(indices), iOffset=len(packed))
        packed.extend(indices.astype('<u4').tobytes())
        totals[0] += source_count
        totals[1] += len(faces)

    if kind == 'debris':
        for p in manifest:
            part(p, .50)
    else:
        for tree in manifest['trees']:
            for level, parts in enumerate(tree['levels']):
                for p in parts:
                    crown = p['material'].endswith('_foliage')
                    # Near alpha cards are already minimal and define the
                    # recognizable needles. Keep every one in the first LOD.
                    ratio = 1 if level == 3 else ([1., .84, .75][level] if crown else [.48, .46, .55][level])
                    part(p, ratio, crown)
            print(tree['name'], [sum(p['indices']//3 for p in level) for level in tree['levels']], flush=True)
        for group, ratio in [('rocks', .50), ('rocksMobile', .45), ('fern', .52)]:
            for parts in manifest.get(group, []):
                for p in parts:
                    part(p, ratio)
    (dest/'models.bin').write_bytes(packed)
    (dest/'models.json').write_text(json.dumps(manifest, separators=(',', ':')))
    print(kind, *totals, f'{totals[1]/totals[0]:.1%}', flush=True)


for kind in ('forest', 'pines', 'debris'):
    optimize_archive(kind)
