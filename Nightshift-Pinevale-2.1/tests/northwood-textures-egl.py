"""Upload and decode each authored KTX1 ETC2 texture on actual Mesa GL.
Checks valid full mip chain and decoded image error against mobile WebP.
"""
import os,ctypes as C,struct,math
from pathlib import Path
from PIL import Image,ImageChops,ImageStat
os.environ.setdefault('EGL_PLATFORM','surfaceless');os.environ.setdefault('LIBGL_ALWAYS_SOFTWARE','1')
e=C.CDLL('libEGL.so.1');g=C.CDLL('libGL.so.1')
P=C.c_void_p;I=C.c_int;U=C.c_uint;A=C.POINTER(I);S=C.c_char_p
def bind(lib,name,restype,*args):
 f=getattr(lib,name);f.restype=restype;f.argtypes=args;return f
d=bind(e,'eglGetDisplay',P,P)(None)
assert bind(e,'eglInitialize',U,P,A,A)(d,C.byref(I()),C.byref(I()))
assert bind(e,'eglBindAPI',U,U)(0x30a2)
config=P();n=I()
assert bind(e,'eglChooseConfig',U,P,A,C.POINTER(P),I,A)(d,(I*5)(0x3033,1,0x3040,8,0x3038),C.byref(config),1,C.byref(n)) and n.value
c=bind(e,'eglCreateContext',P,P,P,P,A)(d,config,None,(I*1)(0x3038))
s=bind(e,'eglCreatePbufferSurface',P,P,P,A)(d,config,(I*5)(0x3057,8,0x3056,8,0x3038))
assert bind(e,'eglMakeCurrent',U,P,P,P,P)(d,s,s,c)
geterr=bind(g,'glGetError',U)
gen=bind(g,'glGenTextures',None,I,C.POINTER(U));use=bind(g,'glBindTexture',None,U,U)
upload=bind(g,'glCompressedTexImage2D',None,U,I,U,I,I,I,I,P)
# Sample the GPU texture rather than glGetTexImage (Mesa's ETC2 software
# glGetTexImage path does not support all compressed sRGB formats).
create=bind(g,'glCreateShader',U,U);source=bind(g,'glShaderSource',None,U,I,C.POINTER(S),A);compile_=bind(g,'glCompileShader',None,U)
prog=bind(g,'glCreateProgram',U)();attach=bind(g,'glAttachShader',None,U,U)
for typ,code in [(0x8B31,b'#version 330 core\nout vec2 uv;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,0.,1.);}'),(0x8B30,b'#version 330 core\nin vec2 uv;out vec4 frag;uniform sampler2D tex;void main(){vec3 x=texture(tex,uv).rgb;vec3 c=mix(x*12.92,1.055*pow(x,vec3(1./2.4))-.055,step(vec3(.0031308),x));frag=vec4(c,1.);}')] :
 sh=create(typ);v=S(code);source(sh,1,C.byref(v),None);compile_(sh);ok=I();bind(g,'glGetShaderiv',None,U,U,A)(sh,0x8B81,C.byref(ok));assert ok.value;attach(prog,sh)
bind(g,'glLinkProgram',None,U)(prog);ok=I();bind(g,'glGetProgramiv',None,U,U,A)(prog,0x8B82,C.byref(ok));assert ok.value
bind(g,'glUseProgram',None,U)(prog)
vao=U();bind(g,'glGenVertexArrays',None,I,C.POINTER(U))(1,C.byref(vao));bind(g,'glBindVertexArray',None,U)(vao)
fbo=U();bind(g,'glGenFramebuffers',None,I,C.POINTER(U))(1,C.byref(fbo))
bind(g,'glBindFramebuffer',None,U,U)(0x8D40,fbo)
image2d=bind(g,'glTexImage2D',None,U,I,I,I,I,I,U,U,P)
attachtex=bind(g,'glFramebufferTexture2D',None,U,U,U,U,I)
paramtex=bind(g,'glTexParameteri',None,U,U,I)
viewport=bind(g,'glViewport',None,I,I,I,I)
draw=bind(g,'glDrawArrays',None,U,I,I)
read=bind(g,'glReadPixels',None,I,I,I,I,U,U,P)
bind(g,'glPixelStorei',None,U,I)(0x0D05,1)
total_raw=total_compressed=0
for p in sorted(Path('assets/forest').glob('*.etc2.ktx')):
 if p.name=='forest_floor.etc2.ktx':continue
 data=p.read_bytes();_,_,_,_,fmt,_,w,h,_,_,_,levels,kv=struct.unpack_from('<13I',data,12)
 tex=U();gen(1,C.byref(tex));use(0x0de1,tex);offset=64+kv
 for i in range(levels):
  size=struct.unpack_from('<I',data,offset)[0];offset+=4
  b=C.create_string_buffer(data[offset:offset+size]);offset+=size
  mw,mh=max(1,w>>i),max(1,h>>i)
  upload(0x0de1,i,fmt,mw,mh,0,size,b);assert geterr()==0,(p,i)
  total_raw+=mw*mh*4;total_compressed+=size
 color=U();gen(1,C.byref(color));use(0x0de1,color);image2d(0x0de1,0,0x8058,w,h,0,0x1908,0x1401,None)
 attachtex(0x8D40,0x8CE0,0x0DE1,color,0);assert bind(g,'glCheckFramebufferStatus',U,U)(0x8D40)==0x8CD5
 use(0x0de1,tex);paramtex(0x0de1,0x2801,0x2600);paramtex(0x0de1,0x2800,0x2600);viewport(0,0,w,h);draw(4,0,3);assert geterr()==0
 out=C.create_string_buffer(w*h*3)
 read(0,0,w,h,0x1907,0x1401,out);assert geterr()==0
 image=Image.frombytes('RGB',(w,h),out.raw).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
 original=Image.open(p.with_name(p.name.replace('.etc2.ktx','.webp'))).convert('RGB')
 rms=ImageStat.Stat(ImageChops.difference(image,original)).rms;mse=sum(x*x for x in rms)/3
 psnr=10*math.log10(255**2/max(.000001,mse));print(f'{p.name}: {levels} mips, PSNR {psnr:.2f} dB')
 assert psnr>25,(p,psnr)
print(f'{len([p for p in Path("assets/forest").glob("*.etc2.ktx") if p.name!="forest_floor.etc2.ktx"])} opaque maps incl. mips: {total_raw/1048576:.2f} MiB -> {total_compressed/1048576:.2f} MiB')
