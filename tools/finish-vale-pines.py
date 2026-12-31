"""Prepare compressed pine textures and rasterized orthographic LOD3 cards.
Run after Blender extraction: python3 tools/finish-vale-pines.py TEXTURE_DIR OUTPUT [SOURCE_GLB]
"""
import json
import sys
import io
import struct
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt

source, output = map(Path, sys.argv[1:3])
# The ZIP's external textures are vertically flipped relative to the embedded
# GLB images. The exported UVs belong to the embedded material images.
embedded = {}
if len(sys.argv)>3:
    with Path(sys.argv[3]).open('rb') as f:
        f.read(12);size,_=struct.unpack('<II',f.read(8));doc=json.loads(f.read(size));size,_=struct.unpack('<II',f.read(8));blob=f.read(size)
    for img in doc['images']:
        view=doc['bufferViews'][img['bufferView']];at=view.get('byteOffset',0)
        embedded[img['name']]=blob[at:at+view['byteLength']]


def bleed(im):
    a=np.array(im.convert('RGBA'));transparent=a[:,:,3]<24
    if np.any(~transparent):
        y,x=distance_transform_edt(transparent,return_distances=False,return_indices=True)
        a[transparent,:3]=a[y[transparent],x[transparent],:3]
    return Image.fromarray(a)

for src, dst, name in [('ponderosa-bark-old_1.jpeg','ponderosa_bark','ponderosa-bark-old'),
                       ('brown-bark-old-NORMAL_0.jpeg','ponderosa_bark_normal','brown-bark-old-NORMAL'),
                       ('ponderosa-foliage_2.png','ponderosa_foliage','ponderosa-foliage')]:
    im=Image.open(io.BytesIO(embedded[name])) if name in embedded else Image.open(source/src).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    im.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
    if dst.endswith('_foliage'):im=bleed(im)
    im.save(output/(dst+'.webp'),quality=94,method=6,exact=True,lossless=dst.endswith('_foliage'))

manifest = json.loads((output/'models.json').read_text())
raw = bytearray((output/'models.bin').read_bytes())
textures = {key: np.asarray(Image.open(output/(key+'.webp')).convert('RGBA'))
            for key in ('ponderosa_bark', 'ponderosa_foliage')}

def data(part):
    vertices = np.frombuffer(raw, '<f4', part['vertices']*8, part['vOffset']).reshape(-1, 8).copy()
    faces = np.frombuffer(raw, '<u4', part['indices'], part['iOffset']).reshape(-1, 3).copy()
    return vertices, faces, textures[part['material']],part['material'].endswith('_bark')

def render(parts, axis, width):
    # Orthographic software rasterization of the supplied mesh and cutouts.
    # Two independent views are packed side by side for crossed distant cards.
    w, h = 288, 384
    image = np.zeros((h, w, 4), dtype=np.uint8)
    depth = np.full((h, w), -np.inf)
    across, forward = (0, 2) if axis == 0 else (2, 0)
    for vertices, faces, tex, repeat in parts:
        coords = np.stack(((vertices[:, across]/width+.5)*(w-4)+2,
                           (1-vertices[:, 1]/1.035)*(h-4)+2), axis=-1)
        for face in faces:
            a,b,c = coords[face]
            lo = np.maximum(0, np.floor(np.minimum(np.minimum(a,b),c)).astype(int))
            hi = np.minimum([w-1,h-1], np.ceil(np.maximum(np.maximum(a,b),c)).astype(int))
            if np.any(hi < lo): continue
            ab, ac = b-a, c-a
            det = ab[0]*ac[1]-ab[1]*ac[0]
            if abs(det)<1e-6: continue
            yy,xx=np.mgrid[lo[1]:hi[1]+1,lo[0]:hi[0]+1]
            px,py=xx+.5-a[0],yy+.5-a[1]
            u=(px*ac[1]-py*ac[0])/det; v=(ab[0]*py-ab[1]*px)/det
            f=vertices[face]; z=f[0,forward]+u*(f[1,forward]-f[0,forward])+v*(f[2,forward]-f[0,forward])
            mask=(u>=0)&(v>=0)&(u+v<=1)&(z>depth[yy,xx])
            if not np.any(mask): continue
            yy,xx,u,v,z=yy[mask],xx[mask],u[mask],v[mask],z[mask]
            uv=f[0,6:]+u[:,None]*(f[1,6:]-f[0,6:])+v[:,None]*(f[2,6:]-f[0,6:])
            if repeat:uv=uv-np.floor(uv)
            tx=np.clip((uv[:,0]*tex.shape[1]).astype(int),0,tex.shape[1]-1)
            ty=np.clip(((1-uv[:,1])*tex.shape[0]).astype(int),0,tex.shape[0]-1)
            col=tex[ty,tx].copy(); keep=col[:,3]>109
            if not np.any(keep): continue
            yy,xx,z,col=yy[keep],xx[keep],z[keep],col[keep]
            n=f[:,3:6].mean(axis=0)
            shade=.69+.31*abs(np.dot(n,[.45,.82,.35]))
            col[:,:3]=np.clip(col[:,:3]*shade,0,255);col[:,3]=255
            image[yy,xx]=col;depth[yy,xx]=z
    return bleed(Image.fromarray(image))

for tree in manifest['trees']:
    parts=[data(p) for p in tree['levels'][0]]
    widths=[max(abs(v[:,axis]).max() for v,_,_,_ in parts)*2.12 for axis in (0,2)]
    atlas=Image.new('RGBA',(576,384))
    vertices=[]; indices=[]
    for i, width in enumerate(widths):
        image=render(parts,i,width);atlas.paste(image,(i*288,0))
        base=len(vertices)//8
        for side,y,u,v in [(-.5,0,0,0),(.5,0,1,0),(.5,1.035,1,1),(-.5,1.035,0,1)]:
            x,z=(side*width,0) if i==0 else (0,side*width)
            nx,nz=(0,1) if i==0 else (1,0)
            vertices.extend([x,y,z,nx,0,nz,(i+(u*284+2)/288)/2,(v*380+2)/384])
        indices.extend([base,base+1,base+2,base,base+2,base+3])
    key=tree['name']+'_billboard'
    atlas.save(output/(key+'.webp'),quality=94,method=6,exact=True,lossless=True)
    start=len(raw);raw.extend(np.asarray(vertices,dtype='<f4').tobytes())
    end=len(raw);raw.extend(np.asarray(indices,dtype='<u4').tobytes())
    tree['levels']=tree['levels'][:3]+[[dict(material=key,vertices=len(vertices)//8,vOffset=start,indices=len(indices),iOffset=end)]]
    print(tree['name'],widths,flush=True)
# Mature trees in the stage stand closer together than the source grove.
# Narrow crowns modestly while keeping trunk positions and authored heights.
for tree in manifest['trees']:
    for level in tree['levels']:
        for part in level:
            v=np.frombuffer(raw,'<f4',part['vertices']*8,part['vOffset']).reshape(-1,8)
            v[:,[0,2]]*=.80
            v[:,[3,5]]/=.80
            v[:,3:6]/=np.maximum(np.linalg.norm(v[:,3:6],axis=1,keepdims=True),1e-6)
(output/'models.bin').write_bytes(raw)
(output/'models.json').write_text(json.dumps(manifest,separators=(',',':')))

for i,name in enumerate(('grass_3.png','grass-lush-min_4.png')):
    im=Image.open(source/name).convert('RGBA').rotate(180)
    im=im.crop(im.getchannel('A').point(lambda a:255 if a>35 else 0).getbbox())
    im.thumbnail((512,512),Image.Resampling.LANCZOS)
    bleed(im).save(output/f'grass{i}.webp',quality=94,method=6,exact=True,lossless=True)
Image.open('assets/grass/clump0.webp').save(output/'grass2.webp',quality=90)
