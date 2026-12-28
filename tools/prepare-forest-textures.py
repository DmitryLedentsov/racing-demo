"""Pack textures for web delivery from the supplied source archives.
After running prepare-forest-exr.py, run with Python/Pillow/NumPy:
python tools/prepare-forest-textures.py INPUT_DIR OUTPUT_DIR
"""
from PIL import Image
from pathlib import Path
import numpy as np,sys
src,out=map(Path,sys.argv[1:]);out.mkdir(exist_ok=True,parents=True)
RES=Image.Resampling.LANCZOS
def read(p):
    p=Path(p)
    if p.suffix=='.exr':return Image.fromarray(np.load(p.with_suffix('.npy')))
    im=Image.open(p)
    if im.mode.startswith('I;16') or im.mode=='I':
        return Image.fromarray((np.array(im,dtype=np.float32)/257).clip(0,255).astype('uint8'),'L')
    return im
def resize(im,size):
    im=im.copy();im.thumbnail((size,size),RES);return im
def write(im,name,size,lossless=False):
    im=resize(im,size)
    im.save(out/(name+'.webp'),format='WEBP',quality=90 if not lossless else 100,method=5,lossless=lossless,exact=True)
def get(folder,pattern):return next(p for p in (src/folder/'textures').glob(pattern) if p.suffix!='.npy')
def combined(color,alpha):
    c=read(color).convert('RGB');a=read(alpha).convert('L');c.putalpha(a.resize(c.size,RES));return c
def normal_rough(folder,name,normal='*nor_gl*.exr',rough='*rough*.*',size=1024):
    n=resize(read(get(folder,normal)).convert('RGB'),size)
    r=read(get(folder,rough)).convert('L').resize(n.size,RES)
    rr,gg,_=n.split()
    write(Image.merge('RGB',(rr,gg,r)),name,size,True)
for folder in ['gravel','mud','verge','ground','rocks']:
    im=read(get(folder,'*diff*.jpg')).convert('RGB')
    write(im,folder,2048 if folder in ['gravel','mud'] else 1024)
    if folder in ['gravel','mud']:write(im,folder+'_mobile',1024)
    if folder!='rocks':normal_rough(folder,folder+'_nr',size=1024)
    else:write(read(get(folder,'*nor_gl*.exr')).convert('RGB'),'rocks_normal',1024,True)
# Both tree packs retain their original UVs and authored alpha masks.
for name,folder,col,nor in [('pine_bark','pine','Bark_basecolor.png','Bark_normal.png'),('fir_bark','fir','BarkAlbedo.png','Bark_normal.png')]:
    write(read(get(folder,col)).convert('RGB'),name,1024)
    write(read(get(folder,nor)).convert('RGB'),name+'_normal',1024,True)
write(combined(get('pine','Cluster_full_basecolor.png'),get('pine','Cluster_full_Opacity.png')),'pine_foliage',1024)
write(read(get('fir','BrunchesAlbedo.png')).convert('RGBA'),'fir_foliage',1024)
for name in ['Pine_big_1','Pine_big_3','Pine_large_2']:
    write(read(get('pine',name+'_Billboard_Color.png')).convert('RGBA'),name+'_billboard',1024)
for n in [2,6]:
    write(read(get('fir',f'Christmas_tree_{n}_BillboardAlbedo.png')).convert('RGBA'),f'Christmas_tree_{n}_billboard',512)
write(combined(get('fern','*diff*.jpg'),get('fern','*alpha*.png')),'fern',1024)

# Data textures are linear; preserve their channels when making mobile mips.
for name in ['gravel_nr','mud_nr','ground_nr','verge_nr','rocks_normal','pine_bark_normal','fir_bark_normal']:
    write(Image.open(out/(name+'.webp')),name+'_mobile',512,True)
