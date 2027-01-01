#!/usr/bin/env python3
"""Pack the downloaded photographic HDRIs and cloud assets for the game."""
import gzip
import io
import math
import shutil
import subprocess
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'облака'
OUTPUT = ROOT / 'assets' / 'sky'
OUTPUT.mkdir(parents=True, exist_ok=True)

# Match the Pinevale sun azimuth. Exposure is calibrated once for both resolutions.
AZIMUTH = math.atan2(-34, 67) / (2 * math.pi) + .5
PANORAMAS = {
    'clear': ('kloofendal_43d_clear_puresky', .23),
    'partly': ('kloofendal_48d_partly_cloudy_puresky', .36),
    'overcast': ('overcast_soil_puresky', .39),
    'sunset': ('wasteland_clouds_puresky', .28),
    'night': ('kloppenheim_02_puresky', .009),
    'night-overcast': ('kloppenheim_07_puresky', .014),
}


def read_exr(path, width):
    raw = subprocess.check_output(['magick', str(path), '-define',
        'quantum:format=floating-point', '-depth', '32', '-endian', 'LSB', 'RGB:-'])
    return np.frombuffer(raw, dtype='<f4').reshape(width // 2, width, 3)


def pack_hdr(image, target):
    # RGBE preserves linear radiance with one shared exponent per pixel.
    # Store rows south-to-north for a DataTexture (v=0 at the south pole).
    image = np.clip(image[::-1], 0, 48)
    maximum = np.max(image, axis=2)
    _, exponent = np.frexp(maximum)
    scale = np.exp2(8 - exponent.astype(np.float32))
    packed = np.empty((*maximum.shape, 4), dtype=np.uint8)
    packed[:, :, :3] = np.clip(image * scale[:, :, None], 0, 255).astype(np.uint8)
    packed[:, :, 3] = np.where(maximum > 1e-12, exponent + 128, 0).astype(np.uint8)
    target.write_bytes(gzip.compress(packed.tobytes(), compresslevel=6, mtime=0))


for name, (stem, median) in PANORAMAS.items():
    small = read_exr(SOURCE / f'{stem}_2k.exr', 2048)
    luminance = small[:512] @ np.array([.2126, .7152, .0722])
    _, peak_x = np.unravel_index(np.argmax(luminance), luminance.shape)
    shift = AZIMUTH - peak_x / 2048
    factor = median / np.median(luminance)
    for width in (2048, 4096):
        image = small if width == 2048 else read_exr(SOURCE / f'{stem}_4k.exr', width)
        image = np.roll(image, round(shift * width), axis=1) * factor
        path = OUTPUT / f'{name}-{width // 1024}k.rgbe.gz'
        pack_hdr(image, path)
        print(path.name, round(path.stat().st_size / 1048576, 2), 'MiB')

for name in ('shape.bin', 'shape_detail.bin', 'local_weather.png', 'turbulence.png'):
    shutil.copyfile(SOURCE / name, OUTPUT / name)

# Prefilter the downloaded volume for wide ray footprints near the horizon.
shape = np.fromfile(SOURCE / 'shape.bin', dtype=np.uint8).reshape(128, 128, 128)
shape.reshape(32, 4, 32, 4, 32, 4).mean(axis=(1, 3, 5)).round().astype(np.uint8).tofile(OUTPUT / 'shape_far.bin')

# An atlas of real photographic alpha masks, with transparent margins for filtering.
# These are the wispy photographs selected from OlegVegan's CC0 archive.
with zipfile.ZipFile(SOURCE / 'realistic-transparent-clouds.zip') as archive:
    atlas = Image.new('RGBA', (1024, 1024))
    for i, number in enumerate((17, 18, 20, 24)):
        cloud = Image.open(io.BytesIO(archive.read(f'cloud_second_day ({number}).png'))).convert('RGBA')
        cloud = cloud.crop(cloud.getbbox())
        cloud.thumbnail((470, 300), Image.Resampling.LANCZOS)
        x = (i % 2) * 512 + (512 - cloud.width) // 2
        y = (i // 2) * 512 + (512 - cloud.height) // 2
        atlas.alpha_composite(cloud, (x, y))
    atlas.save(OUTPUT / 'cirrus.webp', lossless=True, method=6)
