#!/usr/bin/env python3
"""Bake the supplied photographic road materials and the fixed Pinevale layout.

The puddles and asphalt repairs are crops of the supplied opacity photographs.
The traffic field records the wheel paths of 100 distinct runs, with the most
recent passes carrying the photographic tread pattern. No art is generated.
"""
import gzip
import io
import math
import sys
import subprocess
import tempfile
import zipfile
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'почва' / 'дорога'
OUT = ROOT / 'assets' / 'vale' / 'road'
OUT.mkdir(parents=True, exist_ok=True)

# Layer order shared by vale-road-material.js. Only maps actually used by the
# game are packed. The originals stay in the user's download directory.
LAYERS = [
    ('Ground110_2K-PNG.zip', 'ambient'),
    ('gravel_road_2k.blend.zip', 'poly'),
    ('dirt_aerial_02_2k.blend.zip', 'poly'),
    ('Ground109_2K-PNG.zip', 'ambient'),
    ('Asphalt027C_2K-PNG.zip', 'ambient'),
    ('Road015B_2K-PNG.zip', 'ambient'),
    ('Ground023_2K-PNG.zip', 'ambient'),
    ('Ground071_2K-PNG.zip', 'ambient'),
    ('snow_01_2k.blend.zip', 'poly'),
    ('snow_02_2k.blend.zip', 'poly'),
    ('snow_05_2k.blend.zip', 'poly'),
    ('tire_tracks_on_mud_seymxkg_2k.zip', 'tire'),
    ('decals_0006_2k_3VUpnY.zip', 'decal'),
]


def entry(archive, token):
    return next(n for n in archive.namelist() if token in Path(n).stem.lower() and n.lower().endswith(('.jpg', '.png', '.exr', '.jpeg')))


def read(archive, token, channels):
    name = entry(archive, token)
    raw = archive.read(name)
    if name.lower().endswith('.exr'):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'source.exr'
            path.write_bytes(raw)
            # EXR contains linear normal/roughness values, including half floats.
            width, height = map(int, subprocess.check_output(['magick', 'identify', '-format', '%w %h', str(path)]).split())
            converted = subprocess.check_output(['magick', str(path), '-define', 'quantum:format=floating-point', '-depth', '32', '-endian', 'LSB', 'RGB:-'])
        image = np.frombuffer(converted, '<f4').reshape(height, width, 3)
        image = np.clip(image * 255, 0, 255).round().astype(np.uint8)
        return image if channels == 3 else image[:, :, 0]
    image = Image.open(io.BytesIO(raw))
    if channels == 3:
        return np.asarray(image.convert('RGB'))
    array = np.asarray(image)
    if array.dtype == np.uint16 or image.mode.startswith('I;16') or image.mode == 'I':
        return np.clip(array.astype(np.float32) / 257, 0, 255).round().astype(np.uint8)
    return np.asarray(image.convert('L'))


def resize(image, size):
    return cv2.resize(image, (size, size), interpolation=cv2.INTER_AREA)


def tire_crop(image):
    # The Megascans photograph runs horizontally. Isolate its actual central
    # tread and turn it along the road coordinate (long axis = +Z / rows).
    h, w = image.shape[:2]
    return np.rot90(image[int(.32*h):int(.66*h), int(.29*w):int(.67*w)], 1).copy()


def packed_layers(color_size, data_size):
    color_layers, data_layers = [], []
    for filename, kind in LAYERS:
        tokens = {'ambient': ('_color', '_normalgl', '_roughness', '_displacement'),
                  'poly': ('_diff_', '_nor_gl_', '_rough_', '_disp_'),
                  'tire': ('_basecolor', '_normal', '_roughness', '_displacement'),
                  'decal': ('_color_', '_normal_opengl_', '_roughness_', '_height_')}[kind]
        with zipfile.ZipFile(SOURCE / filename) as archive:
            color, normal, rough, height = [read(archive, token, ch) for token, ch in zip(tokens, (3, 3, 1, 1))]
        if filename.startswith('snow_05'):
            # Keep one real tyre footprint, avoiding two parallel treads
            # compressed into each individual authored vehicle path.
            color, normal, rough, height = [im[:, int(im.shape[1]*.08):int(im.shape[1]*.35)] for im in (color,normal,rough,height)]
        if kind == 'tire':
            color, normal, rough, height = [tire_crop(im) for im in (color, normal, rough, height)]
            # A quarter turn of a tangent normal also turns the XY vector.
            normal = normal.copy(); xy = normal[:, :, :2].copy()
            normal[:, :, 0] = xy[:, :, 1]; normal[:, :, 1] = 255 - xy[:, :, 0]
        c = np.full((color_size, color_size, 4), 255, np.uint8)
        c[:, :, :3] = resize(color, color_size)
        d = np.empty((data_size, data_size, 4), np.uint8)
        d[:, :, :2] = resize(normal, data_size)[:, :, :2]
        d[:, :, 2] = resize(rough, data_size)
        d[:, :, 3] = resize(height, data_size)
        color_layers.append(c); data_layers.append(d)
        print('Material:', filename, flush=True)
    return np.stack(color_layers), np.stack(data_layers)


def write_gzip(name, data):
    path = OUT / name
    path.write_bytes(gzip.compress(data.tobytes(), compresslevel=5, mtime=0))
    print(name, round(path.stat().st_size/1048576, 2), 'MiB', flush=True)

# Prepare the desktop textures once, then downsample the same maps for mobile.
if '--masks-only' not in sys.argv:
    colors, data = packed_layers(1024, 512)
    write_gzip('color-1024.bin', colors)
    write_gzip('data-512.bin', data)
    write_gzip('color-512.bin', np.stack([resize(im, 512) for im in colors]))
    write_gzip('data-256.bin', np.stack([resize(im, 256) for im in data]))

# One strip across the road in route metres, with a one-row halo per page.
# Runtime and physics sample exactly the same bytes and bilinear coordinates.
WIDTH, ROWS, PAGES = 128, 512, 64
XMIN, XSPAN, ZMIN, STEP = -6., 12., -128., .25
DX = XSPAN / WIDTH
N = ROWS * PAGES
zs = ZMIN + (np.arange(N) + .5) * STEP
xs = XMIN + (np.arange(WIDTH) + .5) * DX
survey_bytes=gzip.decompress((ROOT/'assets/vale/survey.bin').read_bytes())
survey = np.frombuffer(survey_bytes, '<f4', count=15361*4).reshape(-1,4)
heights=np.frombuffer(survey_bytes,'<i2',offset=15361*16).reshape(114,6,65,65)
route_z = 4 + np.arange(len(survey)) * .5
widths = np.interp(zs, route_z, survey[:,2])
centres = np.interp(zs, route_z, survey[:,0])
elev = np.interp(zs, route_z, survey[:,1])
# Smoothed curvature supplies a common outside-apex-outside line; individual
# drivers vary their entry and exit, wheel track, errors and overtakes.
window = np.ones(73)/73
extended = np.pad(centres, (36,36), mode='edge')
line = np.convolve(extended, window, mode='valid')
curvature = np.gradient(np.arctan(np.gradient(line, STEP)), STEP)
ideal = np.tanh(curvature*34) * .78
rng = np.random.default_rng(81483)
wear_count = np.zeros((N, WIDTH), np.float32)
fresh = np.zeros_like(wear_count)
rows = np.arange(N)
with zipfile.ZipFile(SOURCE/'tire_tracks_on_mud_seymxkg_2k.zip') as archive:
    photo = tire_crop(read(archive, '_basecolor', 1)).astype(np.float32)/255
    opacity = tire_crop(read(archive, '_opacity', 1)).astype(np.float32)/255
    lo, hi = np.quantile(photo[opacity>.4], [.10,.85])
    photo_pattern = (.40+.60*np.clip((hi-photo)/max(hi-lo,.02),0,1))*opacity


def driver_wander(step, amp):
    knots = np.arange(ZMIN-100, zs[-1]+step*2, step)
    values = rng.uniform(-amp, amp, len(knots))
    indices = np.searchsorted(knots,zs,side='right')-1
    f = (zs-knots[indices])/step; f=f*f*(3-2*f)
    return values[indices]*(1-f)+values[indices+1]*f


for driver in range(100):
    bias = float(np.clip(rng.normal(0,.66),-1.6,1.6))
    wander = driver_wander(rng.uniform(14,42),rng.uniform(.75,1.30)) if driver>=78 else driver_wander(rng.uniform(24,78),rng.uniform(.32,.90))
    line_offset = bias + ideal*rng.uniform(.40,1.30) + wander
    # Different entry speeds and correction points produce paths that intersect.
    line_offset += .32*np.sin(zs/rng.uniform(35,110)+rng.uniform(0,6.28))
    half = rng.uniform(.72,.91)
    line_offset = np.clip(line_offset, -widths+half+.16, widths-half-.16)
    rear_cut = np.clip(curvature*rng.uniform(3.2,5.0),-.27,.27)
    wheel_width = rng.uniform(.18,.28)
    strength = rng.uniform(.65,1.0)
    phase = rng.uniform(0,1)
    # The last 22 cars leave recognisable individual marks over the accumulated
    # wear. Shape variation inside those marks is taken from the photograph.
    for lateral, rear in ((-half,0),(half,0),(-half,rear_cut),(half,rear_cut)):
        loc = line_offset + lateral - rear
        centre_index = np.floor((loc-XMIN)/DX).astype(np.int32)
        for k in range(-2,3):
            ix = np.clip(centre_index+k,0,WIDTH-1)
            rel = np.abs(xs[ix]-loc)/(wheel_width*.62)
            weight = np.clip(1.-rel,0,1); weight=weight*weight*(3-2*weight)
            wear_count[rows,ix] += weight*strength
            if driver>=78:
                longitudinal = ((zs/(1.55+driver%4*.19)+phase)%1*(photo_pattern.shape[0]-1)).astype(np.int32)
                cross = np.clip(((xs[ix]-loc)/wheel_width+.5)*(photo_pattern.shape[1]-1),0,photo_pattern.shape[1]-1).astype(np.int32)
                photographed = photo_pattern[longitudinal,cross]
                # Interrupted fresh marks expose the older traffic underneath.
                patch = .18+.82*np.clip((np.sin(zs*.17+phase*6.28)+.65)/1.5,0,1)**1.5
                fresh[rows,ix] = np.maximum(fresh[rows,ix],weight*photographed*patch*(.40+.60*(driver-78)/21))
wear = (1.-np.exp(-wear_count/9.0)).astype(np.float32)

# Extract individual, non-border-connected puddles from the real decal's alpha.
with zipfile.ZipFile(SOURCE/'decals_0006_2k_3VUpnY.zip') as archive:
    alpha = read(archive,'_opacity',1)
count, labels, stats, _ = cv2.connectedComponentsWithStats((alpha>105).astype(np.uint8),8)
shapes=[]
for i in range(1,count):
    x,y,w,h,area=stats[i]
    if area<700 or area>170000 or min(w,h)<23 or x<4 or y<4 or x+w>=alpha.shape[1]-4 or y+h>=alpha.shape[0]-4:
        continue
    x0=max(0,x-8);y0=max(0,y-8);x1=min(alpha.shape[1],x+w+8);y1=min(alpha.shape[0],y+h+8)
    component=(labels[y0:y1,x0:x1]==i).astype(np.uint8)
    component=cv2.dilate(component,np.ones((9,9),np.uint8))
    shapes.append((alpha[y0:y1,x0:x1]*component).astype(np.uint8))
if len(shapes)<4:
    raise RuntimeError('No usable photographic puddle components')


def stamp(mask, photograph, x,z,w,h,angle,depth):
    # Rotate/rescale the supplied crop with a physical aspect ratio before
    # compositing it into the road strip. No procedural puddle outlines.
    pixels_x=max(3,round(w/DX));pixels_z=max(3,round(h/STEP))
    photo=cv2.resize(photograph,(pixels_x,pixels_z),interpolation=cv2.INTER_AREA)
    if angle:
        # Rotate in square-metre space to preserve aspect on the anisotropic grid.
        side=max(3,round(max(w,h)*64)); square=cv2.resize(photograph,(max(3,round(w*64)),max(3,round(h*64))),interpolation=cv2.INTER_AREA)
        rotated=Image.fromarray(square).rotate(angle,Image.Resampling.BICUBIC,expand=True)
        photo=cv2.resize(np.asarray(rotated),(max(3,round(rotated.width/64/DX)),max(3,round(rotated.height/64/STEP))),interpolation=cv2.INTER_AREA)
    hpx,wpx=photo.shape
    x0=round((x-XMIN)/DX-wpx/2);z0=round((z-ZMIN)/STEP-hpx/2)
    a,b=max(0,x0),max(0,z0);c,d=min(WIDTH,x0+wpx),min(N,z0+hpx)
    if a>=c or b>=d:return
    crop=photo[b-z0:d-z0,a-x0:c-x0].astype(np.float32)/255*depth
    mask[b:d,a:c]=np.maximum(mask[b:d,a:c],crop)

puddles=np.zeros_like(wear);repairs=np.zeros_like(wear)
# Pools are biased to flatter dips, compressed wheel paths and the lower verge.
grade=np.gradient(np.convolve(np.pad(elev,(24,24),mode='edge'),np.ones(49)/49,mode='valid'),STEP)
centre_slope=np.gradient(centres,STEP)

def road_heights(row):
    # Survey height triangles are the same ones the physics heightfield uses.
    # Prefer lower tyre channels and downhill shoulders to randomly stamping
    # a large puddle on the road crown or across a steep climb.
    world_x=np.clip(centres[row]+xs*np.hypot(1,centre_slope[row]),-215.999,215.999)
    world_z=np.full_like(world_x,zs[row]);tx=np.floor(world_x/72).astype(int);tz=np.floor(world_z/72).astype(int)
    u=(world_x-tx*72)/1.125;v=(world_z-tz*72)/1.125;i=np.floor(u).astype(int);j=np.floor(v).astype(int);a=u-i;b=v-j
    tile_z=tz+3;tile_x=tx+3
    h00=heights[tile_z,tile_x,i,j];h10=heights[tile_z,tile_x,i+1,j];h01=heights[tile_z,tile_x,i,j+1];h11=heights[tile_z,tile_x,i+1,j+1]
    return np.where(a+b<=1,h00*(1-a-b)+h10*a+h01*b,h11*(a+b-1)+h10*(1-b)+h01*(1-a))/800

z=8.; pool_count=0
while z<7680:
    z+=rng.uniform(5,24)
    row=int((z-ZMIN)/STEP)
    slope=abs(grade[row])
    if rng.random()>.97-min(.82,slope*10):continue
    for _ in range(1+(rng.random()<.30)):
        size=rng.choice([rng.uniform(.35,.8),rng.uniform(.75,1.6),rng.uniform(1.6,3.8)],p=[.35,.41,.24])
        if slope>.045:size*=.55+.45*np.clip(1-slope*7,0,1)
        length=size*rng.uniform(1.2,3.8)*(1-.50*np.clip(slope*8,0,1))
        road_y=road_heights(row);valid=np.abs(xs)<widths[row]-.18
        low=np.min(road_y[valid]);weights=(wear[row]+.20)**2*valid*np.exp(-np.maximum(0,road_y-low)*15)
        weights/=weights.sum();x=float(rng.choice(xs,p=weights))
        x=float(np.clip(x,-widths[row]+size*.48,widths[row]-size*.48))
        stamp(puddles,shapes[int(rng.integers(len(shapes)))],x,z+rng.uniform(-2,2),size,length,rng.uniform(-32,32),rng.uniform(.58,1));pool_count+=1

with zipfile.ZipFile(SOURCE/'AsphaltDamageSet001_2K-PNG.zip') as archive:
    damage=read(archive,'_opacity',1)
# Use the four photographed repair bands. They are shown only on asphalt.
patches=np.array_split(damage,4,axis=0)
for z in np.arange(20,7684,17):
    if rng.random()>.63:continue
    stamp(repairs,patches[int(rng.integers(4))],rng.uniform(-1.7,1.7),z+rng.uniform(-6,6),rng.uniform(.6,3.8),rng.uniform(1.2,8.5),rng.uniform(-25,25),rng.uniform(.45,.95))

# Suppress any trace beyond the photographed road shoulder, not at tile seams.
edge=np.clip((widths[:,None]+.45-np.abs(xs)[None,:])/.45,0,1)
strip=np.stack([wear,fresh,puddles,repairs],axis=-1)*edge[:,:,None]
strip=np.clip(strip*255,0,255).round().astype(np.uint8)
pages=np.empty((PAGES,ROWS+2,WIDTH,4),np.uint8)
for i in range(PAGES):
    indices=np.clip(np.arange(i*ROWS-1,(i+1)*ROWS+1),0,N-1)
    pages[i]=strip[indices]
write_gzip('road-masks.bin',pages)
print(f'100 traversals, {pool_count} puddles placed from {len(shapes)} photographed decal shapes.',flush=True)
