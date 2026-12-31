"""Use the authored stage transforms with the alternative tree geometries.
python3 tools/prepare-vale-pine-bake.py /tmp/vale-pine-bake
"""
import gzip
import json
import struct
import sys
from pathlib import Path

root = Path('assets/vale'); forest = Path('assets/forest'); work = Path(sys.argv[1])
work.mkdir(parents=True, exist_ok=True)
index = json.loads((root/'stage.json').read_text())
scenery = gzip.decompress((root/'scenery.bin').read_bytes())
(work/'grid').write_bytes(gzip.decompress((root/'survey.bin').read_bytes()))
alternative='--original' not in sys.argv
ultra='--ultra' in sys.argv
old = json.loads((forest/'models.json').read_text())
new = json.loads((root/'pines/models.json').read_text()) if alternative else old
pine_data = (root/'pines/models.bin').read_bytes() if alternative else b''
(work/'models.bin').write_bytes(pine_data + (forest/'models.bin').read_bytes())
models = []
for i,t in enumerate(new['trees']):
    for p in t['levels'][0 if ultra else 1]:
        models.append((i,p['vOffset'],p['vertices'],p['iOffset'],p['indices'],(1 if alternative or p['material'].startswith('pine') else 2) if p['material'].endswith('_foliage') else 0))
rock_levels=old['rocks'] if ultra else old['rocksMobile']
for i,parts in enumerate(rock_levels,len(new['trees'])):
    for p in parts:
        models.append((i,p['vOffset']+len(pine_data),p['vertices'],p['iOffset']+len(pine_data),p['indices'],0))
(work/'models').write_text('\n'.join(' '.join(map(str,p)) for p in models))
with (work/'instances').open('wb') as out:
    for tile in index['tiles'].values():
        offset=tile[0]+65*65*7+1
        for i,count in enumerate(tile[1:-3]):
            if i<index['trees']:
                for j in range(0,count,16):
                    out.write(struct.pack('<f',i));out.write(scenery[offset+j*4:offset+(j+16)*4])
            offset+=count*4
        import math
        for i in range(tile[-3]):
            x,y,z,sx,sy,sz,a=struct.unpack_from('<7f',scenery,offset+i*28)
            c,s=math.cos(a),math.sin(a)
            out.write(struct.pack('<17f',index['trees']+i%len(rock_levels),c*sx,0,-s*sx,0,0,sy,0,0,s*sz,0,c*sz,0,x,y,z,1))
