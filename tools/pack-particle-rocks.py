"""Pack the four baked GLB meshes into a shared texture atlas and small binary."""
import io
import json
import struct
import sys
from pathlib import Path
import numpy as np
from PIL import Image

source, output = Path(sys.argv[1]), Path(sys.argv[2])
raw = source.read_bytes()
size = struct.unpack_from('<I', raw, 12)[0]
model = json.loads(raw[20:20 + size])
blob = raw[28 + size:]
atlases = [Image.new('RGB', (256, 256)), Image.new('RGB', (256, 256))]


def read_view(index):
    v = model['bufferViews'][index]
    offset = v.get('byteOffset', 0)
    return blob[offset:offset + v['byteLength']]


def accessor(index):
    a = model['accessors'][index]
    types = {5126: '<f4', 5123: '<u2', 5125: '<u4'}
    width = {'VEC3': 3, 'VEC2': 2, 'SCALAR': 1}[a['type']]
    return np.frombuffer(read_view(a['bufferView']), types[a['componentType']],
                         count=a['count'] * width, offset=a.get('byteOffset', 0)).reshape(-1, width)


parts = [struct.pack('<I', len(model['nodes']))]
for i, node in enumerate(sorted(model['nodes'], key=lambda n:n['name'])):
    primitive = model['meshes'][node['mesh']]['primitives'][0]
    attrs = primitive['attributes']
    p, n, uv = (accessor(attrs[k]).copy() for k in ('POSITION', 'NORMAL', 'TEXCOORD_0'))
    x, y = (i % 2) * 128, (i // 2) * 128
    uv[:] = (uv * 124 + np.array([x + 2, y + 2])) / 256
    indices = accessor(primitive['indices']).astype('<u4')
    parts.extend([struct.pack('<II', len(p), len(indices)), np.concatenate((p, n, uv), axis=1).astype('<f4').tobytes(), indices.tobytes()])
    mat = model['materials'][primitive['material']]
    for atlas, tex in zip(atlases, [mat['pbrMetallicRoughness']['baseColorTexture'], mat['normalTexture']]):
        image = model['images'][model['textures'][tex['index']]['source']]
        tile = Image.open(io.BytesIO(read_view(image['bufferView']))).convert('RGB').resize((124, 124), Image.Resampling.LANCZOS)
        padded = np.pad(np.asarray(tile), ((2, 2), (2, 2), (0, 0)), mode='edge')
        atlas.paste(Image.fromarray(padded), (x, y))
(output / 'particle-rocks.bin').write_bytes(b''.join(parts))
for image, name in zip(atlases, ['particle-rocks-color.webp', 'particle-rocks-normal.webp']):
    image.save(output / name, lossless=True)
print('Packed four scan meshes and two shared 256px PBR atlases')
