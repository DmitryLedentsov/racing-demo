"""Remove the single broad legacy trench from the coarse stored survey once.
Keep the rest of the terrain, placements and route unchanged. Both physics
modes subsequently load the same corrected coarse heightfield.
"""
import gzip
import json
from pathlib import Path
import numpy as np

root=Path('assets/vale');index_path=root/'stage.json';index=json.loads(index_path.read_text())
if index.get('roadWearRevision',1)>=2:raise SystemExit('Survey already uses multi-track surface')
survey=bytearray(gzip.decompress((root/'survey.bin').read_bytes()));scenery=bytearray(gzip.decompress((root/'scenery.bin').read_bytes()))
route=np.frombuffer(survey,'<f4',count=15361*4).reshape(-1,4)
heights=np.frombuffer(survey,'<i2',offset=15361*16).reshape(114,6,65,65)

def center(z):
    t=np.clip((z-4)*2,0,15360);i=np.minimum(np.floor(t).astype(int),15359);f=t-i
    return route[i,0]*(1-f)+route[i+1,0]*f

def correction(x,z):
    inv=1/np.hypot(1,center(z+.5)-center(z-.5));offset=(x-center(z))*inv
    return .039*np.exp(-((np.abs(offset)-1.05)/.49)**2)

changed=0
for tz in range(-3,111):
    for tx in range(-3,3):
        x,z=np.meshgrid(tx*72+np.arange(65)*1.125,tz*72+np.arange(65)*1.125)
        c=correction(x,z);q=np.rint(c*800).astype(np.int16)
        if not np.any(q):continue
        heights[tz+3,tx+3]+=q.T;changed+=np.count_nonzero(q)
        offset=index['tiles'][f'{tx},{tz}'][0]+65*65*3
        n=np.frombuffer(scenery,np.int8,count=65*65*3,offset=offset).reshape(65,65,3)
        dx=(correction(x+1.125,z)-correction(x-1.125,z))/2.25
        dz=(correction(x,z+1.125)-correction(x,z-1.125))/2.25
        mask=(np.abs(dx)+np.abs(dz))>.0005
        f=n[mask].astype(np.float32)/127
        f[:,0]-=dx[mask]*f[:,1];f[:,2]-=dz[mask]*f[:,1]
        f/=np.maximum(np.linalg.norm(f,axis=1,keepdims=True),1e-6)
        n[mask]=np.rint(f*127).clip(-127,127).astype(np.int8)
(root/'survey.bin').write_bytes(gzip.compress(survey,compresslevel=6));(root/'scenery.bin').write_bytes(gzip.compress(scenery,compresslevel=6))
index['roadWearRevision']=2;index_path.write_text(json.dumps(index,separators=(',',':')))
print('Corrected legacy trench on',changed,'survey vertices')
