"""Prepare crossed-card grass from the user's Poly Haven source atlases."""
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
SIZE = 512

def atlas(name):
    with ZipFile(ROOT / 'почва' / f'{name}_2k.blend.zip') as archive:
        color = Image.open(BytesIO(archive.read(f'textures/{name}_diff_2k.jpg'))).convert('RGBA')
        alpha = Image.open(BytesIO(archive.read(f'textures/{name}_alpha_2k.png'))).convert('L')
        color.putalpha(alpha)
        return color

def place(canvas, source, box, x, height, width=None, angle=0, flip=False):
    crop = source.crop(box)
    crop = crop.crop(crop.getchannel('A').getbbox())
    if flip:
        crop = ImageOps.mirror(crop)
    w = width or round(crop.width * height / crop.height)
    crop = crop.resize((w, height), Image.Resampling.LANCZOS)
    if angle:
        crop = crop.rotate(angle, Image.Resampling.BICUBIC, expand=True)
        crop = crop.crop(crop.getchannel('A').getbbox())
    canvas.alpha_composite(crop, (round(x-crop.width/2), SIZE-8-crop.height))

bermuda = atlas('grass_bermuda_01')
meadow = atlas('grass_medium_01')
blades = atlas('grass_medium_02')
short = Image.new('RGBA', (SIZE,SIZE))
for box,x,h,w,flip in [((90,825,405,1120),120,250,230,False),((555,815,960,1118),265,325,315,True),((1080,730,1470,1130),370,290,260,False),((90,320,640,600),245,140,340,False)]:
    place(short,bermuda,box,x,h,w,flip=flip)
medium = Image.new('RGBA', (SIZE,SIZE))
place(medium,meadow,(416,1548,1022,1792),242,330,445)
place(medium,meadow,(1190,1540,1655,1785),315,300,345,flip=True)
place(medium,bermuda,(1080,730,1470,1130),116,385,230)
tall = Image.new('RGBA', (SIZE,SIZE))
for box,x,h,w,a in [((55,20,420,1960),187,445,94,-16),((285,320,625,1940),231,390,90,7),((710,450,850,1505),305,405,52,-13),((910,90,1250,1560),255,450,102,12),((1355,345,1598,1850),372,370,82,-24),((1785,35,2015,1950),133,430,67,15),((1160,900,1295,1650),340,250,52,20)]:
    place(tall,blades,box,x,h,w,a)
place(tall,bermuda,(555,815,960,1118),240,200,260)
output=ROOT/'assets/vale/pines'
for i,image in enumerate((short,medium,tall)):
    # Preserve alpha and the original natural colors; the game controls tint and lighting.
    image.save(output/f'grass-v2-{i}.webp',quality=92,method=6,alpha_quality=100)
