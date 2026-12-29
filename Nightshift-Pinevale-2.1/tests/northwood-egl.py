#!/usr/bin/env python3
"""Compile/link the actual expanded Three.js GLSL on Mesa GLES3.
Run after node tests/northwood-shader-capture.mjs /path/to/capture.
No browser/FPS claim: this verifies shader compatibility on the software driver.
"""
import ctypes as C, os, sys
from pathlib import Path
os.environ.setdefault('EGL_PLATFORM','surfaceless')
os.environ.setdefault('LIBGL_ALWAYS_SOFTWARE','1')
e=C.CDLL('libEGL.so.1'); g=C.CDLL('libGLESv2.so.2')
def bind(lib,name,restype,*args):
    f=getattr(lib,name); f.restype=restype;f.argtypes=args;return f
P=C.c_void_p;I=C.c_int;U=C.c_uint;A=C.POINTER(I);S=C.c_char_p
d=bind(e,'eglGetDisplay',P,P)(None)
assert bind(e,'eglInitialize',U,P,A,A)(d,C.byref(I()),C.byref(I()))
config=P();n=I()
assert bind(e,'eglChooseConfig',U,P,A,C.POINTER(P),I,A)(d,(I*9)(0x3033,1,0x3040,0x40,0x3024,8,0x3023,8,0x3038),C.byref(config),1,C.byref(n)) and n.value
assert bind(e,'eglBindAPI',U,U)(0x30a0)
c=bind(e,'eglCreateContext',P,P,P,P,A)(d,config,None,(I*3)(0x3098,3,0x3038))
s=bind(e,'eglCreatePbufferSurface',P,P,P,A)(d,config,(I*5)(0x3057,8,0x3056,8,0x3038))
assert bind(e,'eglMakeCurrent',U,P,P,P,P)(d,s,s,c)
getstr=bind(g,'glGetString',S,U)
print(getstr(0x1F02).decode(),getstr(0x1F01).decode())
create=bind(g,'glCreateShader',U,U)
source=bind(g,'glShaderSource',None,U,I,C.POINTER(S),A)
compile_=bind(g,'glCompileShader',None,U)
param=bind(g,'glGetShaderiv',None,U,U,A)
log=bind(g,'glGetShaderInfoLog',None,U,I,A,P)
program=bind(g,'glCreateProgram',U)
attach=bind(g,'glAttachShader',None,U,U)
link=bind(g,'glLinkProgram',None,U)
p_param=bind(g,'glGetProgramiv',None,U,U,A)
p_log=bind(g,'glGetProgramInfoLog',None,U,I,A,P)
def status(obj,get,info,enum):
    ok=I();get(obj,enum,C.byref(ok))
    if not ok.value:
        size=I();get(obj,0x8B84,C.byref(size));buf=C.create_string_buffer(max(1,size.value))
        info(obj,len(buf),None,buf);return buf.value.decode()
    return ''
folder=Path(sys.argv[1] if len(sys.argv)>1 else 'shader-capture')
fail=0;count=0
for vert in sorted(folder.glob('*.vert'),key=lambda f:int(f.stem)):
    shaders=[];errors=[]
    for path,etype in [(vert,0x8B31),(vert.with_suffix('.frag'),0x8B30)]:
        sh=create(etype);text=S(path.read_bytes());source(sh,1,C.byref(text),None);compile_(sh)
        problem=status(sh,param,log,0x8B81)
        if problem:errors.append(str(path.name)+': '+problem)
        shaders.append(sh)
    if not errors:
        p=program()
        for sh in shaders:attach(p,sh)
        link(p)
        problem=status(p,p_param,p_log,0x8B82)
        if problem:errors.append('link '+vert.stem+': '+problem)
    count+=1
    if errors:fail+=1;print('\n'.join(errors))
print(f'{count-fail}/{count} programs compiled and linked')
sys.exit(bool(fail))
