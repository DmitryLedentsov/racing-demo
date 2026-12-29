"""Pack supplied Poly Haven displacement textures (no synthesized texture).
Usage: python tools/prepare-forest-relief.py ASSET_DIR OUT_DIR
ASSET_DIR has gravel/mud/ground/verge folders containing original *disp*.png.
"""
from pathlib import Path
import numpy as np
from PIL import Image
import sys
src,out=map(Path,sys.argv[1:])
def height(folder,size):
    p=next((src/folder).rglob('*disp*.png'))
    a=np.asarray(Image.open(p))
    if a.ndim==3:a=a[:,:,0]
    a=a.astype(np.float32)/(65535 if a.dtype==np.uint16 else 255)
    a=np.asarray(Image.fromarray(a).resize((size,size),Image.Resampling.LANCZOS))
    return np.rint(np.clip(a,0,1)*255).astype(np.uint8)
for size,suffix in [(1024,''),(512,'_mobile')]:
    a=[height(k,size) for k in ('gravel','mud','ground','verge')]
    # Avoid transparent RGB destruction in image decoders: encode verge into
    # nonzero alpha range, inverse transform in shader.
    a[3]=np.rint(a[3].astype(np.float32)*.875+32).astype(np.uint8)
    Image.fromarray(np.stack(a,axis=2),'RGBA').save(out/('terrain_height'+suffix+'.webp'),lossless=True,quality=100,method=6,exact=True)
