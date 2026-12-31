#!/usr/bin/env python3
"""Pixel-level test of the actual captured AO and Three PCF shader on GLES3.
Uses a native 4x MSAA framebuffer, depth resolve, a simple plane/box and a
comparison-depth shadow sampler. This is not a full game or FPS benchmark.
Run after node tests/northwood-shader-capture.mjs /tmp/nw-shaders.
"""
import ctypes as C, os, sys, re, math
from pathlib import Path
import numpy as np
os.environ.setdefault('EGL_PLATFORM','surfaceless')
os.environ.setdefault('LIBGL_ALWAYS_SOFTWARE','1')
e=C.CDLL('libEGL.so.1'); g=C.CDLL('libGLESv2.so.2')
P=C.c_void_p;I=C.c_int;U=C.c_uint;F=C.c_float;S=C.c_char_p
def b(lib,n,r,*a):
    f=getattr(lib,n); f.restype=r; f.argtypes=a; return f
def gl(n,r,*a):return b(g,'gl'+n,r,*a)
d=b(e,'eglGetDisplay',P,P)(None)
assert b(e,'eglInitialize',U,P,P,P)(d,C.byref(I()),C.byref(I()))
config=P();n=I()
assert b(e,'eglChooseConfig',U,P,P,P,I,P)(d,(I*9)(0x3033,1,0x3040,0x40,0x3024,8,0x3023,8,0x3038),C.byref(config),1,C.byref(n)) and n.value
assert b(e,'eglBindAPI',U,U)(0x30a0)
c=b(e,'eglCreateContext',P,P,P,P,P)(d,config,None,(I*3)(0x3098,3,0x3038))
s=b(e,'eglCreatePbufferSurface',P,P,P,P)(d,config,(I*5)(0x3057,8,0x3056,8,0x3038))
assert b(e,'eglMakeCurrent',U,P,P,P,P)(d,s,s,c)
geterr=gl('GetError',U)
def check():
    err=geterr();assert err==0,hex(err)
def gen(n):
    v=U();gl('Gen'+n,None,I,P)(1,C.byref(v));return v
def program(v,f):
    p=gl('CreateProgram',U)()
    for typ,src in [(0x8B31,v),(0x8B30,f)]:
        sh=gl('CreateShader',U,U)(typ);txt=S(src.encode());gl('ShaderSource',None,U,I,P,P)(sh,1,C.byref(txt),None);gl('CompileShader',None,U)(sh)
        status=I();gl('GetShaderiv',None,U,U,P)(sh,0x8B81,C.byref(status))
        if not status.value:
            buf=C.create_string_buffer(18000);gl('GetShaderInfoLog',None,U,I,P,P)(sh,len(buf),None,buf);raise RuntimeError(buf.value.decode())
        gl('AttachShader',None,U,U)(p,sh)
    gl('LinkProgram',None,U)(p);status=I();gl('GetProgramiv',None,U,U,P)(p,0x8B82,C.byref(status));assert status.value
    return p
def uniform(p,n):
    return gl('GetUniformLocation',I,U,S)(p,n.encode())
def matrix(p,n,m):
    a=np.ascontiguousarray(m.T,dtype=np.float32);gl('UniformMatrix4fv',None,I,I,U,P)(uniform(p,n),1,0,a.ctypes.data)
viewport=gl('Viewport',None,I,I,I,I)
bindfb=gl('BindFramebuffer',None,U,U); bindrb=gl('BindRenderbuffer',None,U,U); bindtex=gl('BindTexture',None,U,U); texparam=gl('TexParameteri',None,U,U,I)
teximage=gl('TexImage2D',None,U,I,I,I,I,I,U,U,P); attachtex=gl('FramebufferTexture2D',None,U,U,U,U,I)
attachrb=gl('FramebufferRenderbuffer',None,U,U,U,U)
complete=gl('CheckFramebufferStatus',U,U)
use=gl('UseProgram',None,U); draw=gl('DrawArrays',None,U,I,I); enable=gl('Enable',None,U);disable=gl('Disable',None,U)
FBO=0x8D40;TEX=0x0DE1;RB=0x8D41;DEPTH=0x8D00;COLOR=0x8CE0
w,h=map(int,os.getenv("NW_AO_TEST_SIZE","320,180").split(","))
def texture(internal,fmt,typ,w,h):
    t=gen('Textures');bindtex(TEX,t);teximage(TEX,0,internal,w,h,0,fmt,typ,None);texparam(TEX,0x2801,0x2600);texparam(TEX,0x2800,0x2600);texparam(TEX,0x2802,0x812F);texparam(TEX,0x2803,0x812F);return t
def target(w,h,depth=False):
    f=gen('Framebuffers');bindfb(FBO,f);color=texture(0x8058,0x1908,0x1401,w,h);attachtex(FBO,COLOR,TEX,color,0)
    dt=None
    if depth:dt=texture(0x81A6,0x1902,0x1405,w,h);attachtex(FBO,DEPTH,TEX,dt,0)
    assert complete(FBO)==0x8CD5
    return f,color,dt
ms=gen('Framebuffers');bindfb(FBO,ms)
for attachment,fmt in [(COLOR,0x8058),(DEPTH,0x81A6)]:
    rb=gen('Renderbuffers');bindrb(RB,rb);gl('RenderbufferStorageMultisample',None,U,I,U,I,I)(RB,4,fmt,w,h);attachrb(FBO,attachment,RB,rb)
assert complete(FBO)==0x8CD5
resolved,_,depth=target(w,h,True);output,_,_=target(w//2,h//2)
vao=gen('VertexArrays');gl('BindVertexArray',None,U)(vao)
solid=program('#version 300 es\nlayout(location=0) in vec3 p;uniform mat4 vp;void main(){gl_Position=vp*vec4(p,1.);}', '#version 300 es\nprecision highp float;out vec4 c;void main(){c=vec4(1.);}')
vbo=gen('Buffers');gl('BindBuffer',None,U,U)(0x8892,vbo);gl('EnableVertexAttribArray',None,U)(0);gl('VertexAttribPointer',None,U,I,U,U,I,P)(0,3,0x1406,0,0,None)
def mesh(p,vp,verts):
    data=np.ascontiguousarray(verts,dtype=np.float32).reshape(-1,3)
    use(p);matrix(p,'vp',vp);gl('BufferData',None,U,C.c_ssize_t,P,U)(0x8892,data.nbytes,data.ctypes.data,0x88E4);draw(4,0,len(data))
def resolve():
    bindfb(0x8CA8,ms);bindfb(0x8CA9,resolved)
    gl('BlitFramebuffer',None,*([I]*8),U,U)(0,0,w,h,0,0,w,h,0x4100,0x2600);check()
def clear():
    bindfb(FBO,ms);viewport(0,0,w,h);enable(0x0B71);gl('ClearDepthf',None,F)(1);gl('Clear',None,U)(0x4100)
def norm(x):return x/np.linalg.norm(x)
eye=np.array([0,2.4,5.5]);f=norm(np.array([0,.4,0])-eye);right=norm(np.cross(f,[0,1,0]));up=np.cross(right,f)
view=np.eye(4);view[:3,:3]=np.array([right,up,-f]);view[:3,3]=-view[:3,:3]@eye
near,far=.1,850.;t=1/math.tan(math.radians(63)/2)
proj=np.array([[t/(w/h),0,0,0],[0,t,0,0],[0,0,(far+near)/(near-far),2*far*near/(near-far)],[0,0,-1,0]])
plane=[[-20,0,-20],[20,0,-20],[20,0,20],[-20,0,-20],[20,0,20],[-20,0,20]]
corners=[[-.65,0,-.55],[.65,0,-.55],[.65,1.4,-.55],[-.65,1.4,-.55],[-.65,0,.55],[.65,0,.55],[.65,1.4,.55],[-.65,1.4,.55]]
box=[corners[i]for q in [(0,1,2,3),(4,5,6,7),(0,4,7,3),(1,5,6,2),(3,2,6,7),(0,1,5,4)] for i in [q[0],q[1],q[2],q[0],q[2],q[3]]]
clear();mesh(solid,proj@view,plane+box);resolve()
folder=Path(sys.argv[1]);ao_source=next(p.read_text() for p in folder.glob('*.frag') if 'Gentle indirect' in p.read_text())
fullscreen='#version 300 es\nout vec2 vUv;void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));vUv=p;gl_Position=vec4(p*2.-1.,0.,1.);}'
ao_programs={}
for algorithm in (0,1):
    for level in (4,8):
        source=re.sub(r'#define NW_AO_SAMPLES \d+',f'#define NW_AO_SAMPLES {level}',ao_source)
        source=re.sub(r'#define NW_AO_ALGORITHM \d+',f'#define NW_AO_ALGORITHM {algorithm}',source)
        ao_programs[algorithm,level]=program(fullscreen,source)
def read_result(width=None,height=None):
    width=width or w//2;height=height or h//2
    out=np.empty((height,width,4),dtype=np.uint8)
    gl('ReadPixels',None,I,I,I,I,U,U,P)(0,0,width,height,0x1908,0x1401,out.ctypes.data);check();return out[:,:,0]
def screen(p):
    bindfb(FBO,output);viewport(0,0,w//2,h//2);disable(0x0B71);use(p);bindtex(TEX,depth)
def ao_render(algorithm, level=8):
    ao=ao_programs[algorithm,level]
    screen(ao)
    width,height=(w//2,h//2) if level==8 else (w//4,h//4)
    viewport(0,0,width,height)
    gl('Uniform1i',None,I,I)(uniform(ao,'depthMap'),0)
    matrix(ao,'projection',proj);matrix(ao,'invProjection',np.linalg.inv(proj))
    gl('Uniform2f',None,I,F,F)(uniform(ao,'pixel'),1/w,1/h)
    draw(4,0,3);return read_result(width,height)
for algorithm in (0,1):
    pix=ao_render(algorithm)
    dark=np.count_nonzero(pix<230);print('Real GLES 4x MSAA + depth resolve +',('SSAO','GTAO')[algorithm],': min',pix.min(),'dark pixels',dark,'flat/sky',np.count_nonzero(pix==255))
    assert pix.min()<230 and dark>5 and np.count_nonzero(pix==255)>pix.size//3
# Regression: sloped, uninterrupted planar surface must not self-occlude
# in stripes just because half-res rays land between source depth texels.
# Cover horizontal, diagonal and steep slopes (including x gradients).
for slope in ((0,0),(.37,.13),(.65,-.20),(-.49,.41),(.10,.9)):
    clear();verts=np.array(plane,dtype=np.float32);verts[:,1]=verts[:,0]*slope[0]+verts[:,2]*slope[1]-.5
    mesh(solid,proj@view,verts);resolve()
    for algorithm in (0,1):
      for level in (4,8):
        pix=ao_render(algorithm,level)
        margin=max(2,pix.shape[0]//12);crop=pix[margin:-margin,margin:-margin];dark=np.count_nonzero(crop<250)
        print('Plane',slope,('SSAO','GTAO')[algorithm],level,'min',int(crop.min()),'pixels <250',dark, '/',crop.size)
        assert np.quantile(crop,.01)>=250,(slope,algorithm,level,crop.min())
if os.getenv('NW_AO_ONLY'):sys.exit(0)
# Use exact Three.js PCF helper extracted from a captured lit material.
lit=next(p.read_text() for p in folder.glob('*.frag') if 'NW fixed symmetric' in p.read_text())
helpers=lit[lit.index('float interleavedGradientNoise('):lit.index('#elif defined( SHADOWMAP_TYPE_VSM )',lit.index('float getShadow( sampler2DShadow'))]
helpers=re.sub(r'^\s*#(?:endif|if defined\( SHADOWMAP_TYPE_PCF \)).*$', '',helpers, flags=re.M)
# Retain the normal (non-reversed) depth branch from stock r188.
helpers=re.sub(r'#ifdef USE_REVERSED_DEPTH_BUFFER.*?#else','',helpers,flags=re.S)
helpers=helpers.replace('#endif','')  # endif is already removed in above regex
# A native shadow map containing a left-side occluder at depth .25.
clear();mesh(solid,np.eye(4),[[-1,-1,-.5],[0,-1,-.5],[0,1,-.5],[-1,-1,-.5],[0,1,-.5],[-1,1,-.5]]);resolve()
bindtex(TEX,depth);texparam(TEX,0x884C,0x884E);texparam(TEX,0x884D,0x0203);texparam(TEX,0x2801,0x2601);texparam(TEX,0x2800,0x2601)
shadow=program(fullscreen,'#version 300 es\nprecision highp float;precision highp sampler2DShadow;in vec2 vUv;out vec4 c;uniform sampler2DShadow d;const float PI2=6.28318530718;\n'+helpers+'\nvoid main(){float v=getShadow(d,vec2(320.,180.),.98,-.00028,1.,vec4(vUv,.65,1.));c=vec4(v,v,v,1.);}')
screen(shadow);gl('Uniform1i',None,I,I)(uniform(shadow,'d'),0);draw(4,0,3);p=read_result()
left=float(p[:,10:60].mean());right=float(p[:,100:150].mean());print('Real comparison depth + Three PCF: shadow',left,'lit',right)
assert left<15 and right>245
# The new fixed tent must be invariant down a perfectly straight shadow edge.
if 'NW fixed symmetric' in helpers:
    edge_spread=int(np.max(np.ptp(p[:,76:84],axis=0)))
    print('Fixed shadow kernel vertical edge row variation:',edge_spread,'/255')
    assert edge_spread<=2
# Feed the actual packed source displacement into the relief block captured from
# the game shader. Compare the same oblique plane with relief Off and High.
terrain=next(p.read_text() for p in folder.glob('*.frag') if 'float nwHeight(vec2 p' in p.read_text())
start=terrain.index('float nwHeight(vec2 p')
end=terrain.index('\n  }',start)+4
height_fn=terrain[start:end]
start=terrain.index('vec3 reliefCross=')
end=terrain.index('// Height-weighted edges',start)
relief_block=terrain[start:end]
from PIL import Image
height=np.ascontiguousarray(Image.open('assets/forest/terrain_height.webp').convert('RGBA'))
tex=gen('Textures');bindtex(TEX,tex)
teximage(TEX,0,0x8058,height.shape[1],height.shape[0],0,0x1908,0x1401,height.ctypes.data)
texparam(TEX,0x2801,0x2703);texparam(TEX,0x2800,0x2601);texparam(TEX,0x2802,0x2901);texparam(TEX,0x2803,0x2901)
gl('GenerateMipmap',None,U)(TEX);check()
surface=program(fullscreen,'#version 300 es\nprecision highp float;in vec2 vUv;out vec4 c;uniform sampler2D forestHeight;uniform float nw_relief;uniform float nw_detail;uniform vec3 cameraPosition;\n'+height_fn+'''
void main(){
 vec3 fWorld=vec3(vUv.x*6.-3.,0.,vUv.y*6.-3.);
 vec2 fUV=fWorld.xz/2.7,fDx=dFdx(fUV),fDy=dFdy(fUV);
 float fRoad=1.,fMud=0.,fBank=0.;
'''+relief_block+'''
 float hi=nwHeight(fUV,fDx,fDy,0);c=vec4(vec3(hi),1.);
}
''')
def relief_render(value):
    screen(surface);bindtex(TEX,tex);gl('Uniform1i',None,I,I)(uniform(surface,'forestHeight'),0);gl('Uniform1f',None,I,F)(uniform(surface,'nw_relief'),value)
    gl('Uniform3f',None,I,F,F,F)(uniform(surface,'cameraPosition'),0,1.2,5.5);draw(4,0,3);return read_result()
a=relief_render(0);after=relief_render(1)
diff=np.abs(a.astype(np.float32)-after)
print('Asset-backed relief Off vs High:',round(float(diff.mean()),2),'mean pixel difference; changed',int(np.count_nonzero(diff>3)),'pixels')
assert diff.mean()>1 and np.count_nonzero(diff>3)>a.size*.08

# Exercise the new actual array sampling code on GLES, with all seven
# owner-provided layer images and their mobile-sized packed normal/height maps.
arrayGL=0x8C1A
active=gl('ActiveTexture',None,U)
arrays=[]
for kind,size,fmt in [('color',1024,0x8C43),('data',512,0x8058)]:
    pixels=[]
    for layer in range(7):
        path=Path(f'assets/forest/nw_layer_{layer}_{kind}_mobile.webp')
        image=Image.open(path).convert('RGBA')
        assert image.size==(size,size)
        hi=Image.open(Path(str(path).replace('_mobile','')))
        assert hi.size==(size*2,size*2)
        pixels.append(np.asarray(image.transpose(Image.Transpose.FLIP_TOP_BOTTOM)))
    pack=np.ascontiguousarray(np.stack(pixels))
    array=gen('Textures');bindtex(arrayGL,array)
    gl('TexImage3D',None,U,I,I,I,I,I,I,U,U,P)(arrayGL,0,fmt,size,size,7,0,0x1908,0x1401,pack.ctypes.data)
    texparam(arrayGL,0x2801,0x2703);texparam(arrayGL,0x2800,0x2601)
    texparam(arrayGL,0x2802,0x2901);texparam(arrayGL,0x2803,0x2901)
    gl('GenerateMipmap',None,U)(arrayGL);check();arrays.append(array)
i=terrain.index('uniform highp sampler2DArray nwColorLayers')
j=terrain.index('// All four channels',i)
layer_src=terrain[i:j]
new_surface=program(fullscreen,'#version 300 es\nprecision highp float;in vec2 vUv;out vec4 c;uniform int layer;uniform float slope,relief;\n'+layer_src+'''
void main(){
 vec3 p=vec3(vUv.x*3.,vUv.y*3.*slope,vUv.y*3.*(1.-slope));
 vec3 N=normalize(vec3(0.,1.-slope,-slope));
 vec3 V=normalize(vec3(.4,.8,-.4));
 NWLayer a=nwLayer(layer,2.,p,N,V,dFdx(p),dFdy(p),relief);
 vec3 n=normalize(N+a.gradient*.8);
 float lighting=.52+.48*max(dot(n,normalize(vec3(.4,.7,-.5))),0.);
 c=vec4(pow(a.color*lighting,vec3(1./2.2)),1.);
}
''')
def new_render(layer,slope,relief):
    screen(new_surface)
    for slot,tex in enumerate(arrays):
        active(0x84C0+slot);bindtex(arrayGL,tex)
    gl('Uniform1i',None,I,I)(uniform(new_surface,'nwColorLayers'),0)
    gl('Uniform1i',None,I,I)(uniform(new_surface,'nwDataLayers'),1)
    gl('Uniform1i',None,I,I)(uniform(new_surface,'layer'),layer)
    gl('Uniform1f',None,I,F)(uniform(new_surface,'slope'),slope)
    gl('Uniform1f',None,I,F)(uniform(new_surface,'relief'),relief)
    draw(4,0,3);res=read_result();active(0x84C0);return res
means=[]
for layer in range(7):
    flat=new_render(layer,0,0);wall=new_render(layer,1,0)
    means.append(float(flat.mean()))
    varY=float(np.mean(np.abs(np.diff(wall.astype(float),axis=0))))
    delta=float(np.mean(np.abs(new_render(layer,.6,1).astype(float)-new_render(layer,.6,0).astype(float))))
    print('Authored array layer',layer,'flat/vertical std',round(flat.std(),1),round(wall.std(),1),'vertical row variation',round(varY,2),'relief delta',round(delta,2))
    assert flat.std()>1 and wall.std()>1 and varY>.3 and delta>.1
assert np.ptp(means)>10,'material palette must have visible variation'
