"""Generate KTX1 native ETC2/sRGB mip chains for opaque mobile albedo.
No transcoder/download dependency: WebP remains the exact fallback.
Usage: python tools/prepare-forest-etc2.py (requires g++, Pillow).
"""
from pathlib import Path
import tempfile, subprocess, struct, os, sys
from PIL import Image
root=Path(__file__).resolve().parents[1]
assets=root/'assets/forest'
names=['gravel_mobile','mud_mobile','ground','verge','rocks','pine_bark','fir_bark']
if len(sys.argv)>1:
    names=sys.argv[1:]
with tempfile.TemporaryDirectory(dir=root) as tmp:
    exe=Path(tmp)/'etc'
    subprocess.run(['g++','-O3','-std=c++17',str(root/'tools/encode-etc1.cpp'),'-o',str(exe)],check=True)
    for name in names:
        im=Image.open(assets/(name+'.webp')).convert('RGB');w,h=im.size
        count=max(w,h).bit_length()
        # KTX1: compressed SRGB8 ETC2, RGB base format, 2D and complete mip chain.
        out=bytearray(b'\xabKTX 11\xbb\r\n\x1a\n')+struct.pack('<13I',0x04030201,0,1,0,0x9275,0x1907,w,h,0,0,1,count,0)
        for level in range(count):
            size=(max(1,w>>level),max(1,h>>level))
            src=im if level==0 else im.resize(size,Image.Resampling.LANCZOS)
            src=src.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
            data=subprocess.run([str(exe),str(size[0]),str(size[1])],input=src.tobytes(),stdout=subprocess.PIPE,check=True).stdout
            assert len(data)==((size[0]+3)//4)*((size[1]+3)//4)*8
            out+=struct.pack('<I',len(data))+data
        target=assets/(name+'.etc2.ktx');target.write_bytes(out);print(name,len(out),flush=True)
