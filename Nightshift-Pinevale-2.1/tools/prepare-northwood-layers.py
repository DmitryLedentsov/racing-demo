"""Pack the seven supplied 2K Poly Haven materials, with no procedural maps.
Run prepare-forest-exr.py first; SRC contains named folders/textures.
Colour 2K PC / 1K mobile; linear normal+roughness+height 1K / 512.
Alpha stores height in [128,255] to survive browser image premultiplication.
"""
from pathlib import Path
import numpy as np
from PIL import Image
import sys
src,out=map(Path,sys.argv[1:])
layers=['gravel_ground_01','dry_mud_field_001','forrest_ground_01','forest_leaves_02','roots','grass_path_3','mossy_rock']
R=Image.Resampling.LANCZOS
def read(p):
    if p.suffix=='.exr':return Image.fromarray(np.load(p.with_suffix('.npy')))
    return Image.open(p)
def resize(im,size):return im.resize((size,size),R)
for i,name in enumerate(layers):
    folder=src/name/'textures'
    get=lambda pattern:next(p for p in folder.glob(pattern) if p.suffix!='.npy')
    color=read(get('*diff*.jpg')).convert('RGB')
    normal=read(get('*nor_gl*.exr')).convert('RGB')
    # Gravel Ground 01's normal EXR is sRGB-encoded (neutral x/y ~= .735).
    # Decode the transfer function before packing the linear tangent channels.
    if name=='gravel_ground_01':
        a=np.asarray(normal).astype(np.float32)/255
        a=np.where(a<=.04045,a/12.92,((a+.055)/1.055)**2.4)
        normal=Image.fromarray(np.rint(a.clip(0,1)*255).astype('uint8'),'RGB')
    rough=read(get('*rough*.*')).convert('L')
    h=np.asarray(read(get('*disp*.png')))
    if h.ndim==3:h=h[:,:,0]
    h=h.astype(np.float32)/(65535 if h.dtype==np.uint16 else 255)
    for size,suffix in [(2048,''),(1024,'_mobile')]:
        resize(color,size).save(out/f'nw_layer_{i}_color{suffix}.webp',quality=91,method=4)
        ds=size//2
        n=resize(normal,ds);r=resize(rough,ds)
        hh=np.asarray(Image.fromarray(h).resize((ds,ds),R))
        hh=Image.fromarray(np.rint(np.clip(hh,0,1)*127+128).astype('uint8'),'L')
        rr,gg,_=n.split()
        Image.merge('RGBA',(rr,gg,r,hh)).save(out/f'nw_layer_{i}_data{suffix}.webp',lossless=True,method=4,exact=True)
    print(i,name,flush=True)
