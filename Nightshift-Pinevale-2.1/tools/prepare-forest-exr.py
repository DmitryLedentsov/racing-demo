"""Convert the provided EXR data maps to linear byte arrays, no display transform."""
import bpy,sys,numpy as np
from pathlib import Path
src=Path(sys.argv[-1]).resolve()
for f in src.glob('*/textures/*.exr'):
    im=bpy.data.images.load(str(f),check_existing=False)
    im.colorspace_settings.name='Non-Color'
    w,h=im.size
    size=1024
    if max(w,h)>size:im.scale(round(size*w/max(w,h)),round(size*h/max(w,h)))
    w,h=im.size
    pix=np.empty(w*h*4,dtype=np.float32);im.pixels.foreach_get(pix)
    a=np.clip(np.flipud(pix.reshape(h,w,4))[:,:,:3],0,1)
    np.save(f.with_suffix('.npy'),np.rint(a*255).astype(np.uint8));bpy.data.images.remove(im)
    print(f.name,a.mean(axis=(0,1)),flush=True)
