#!/usr/bin/env python3
"""Guard against accidentally shipping the former localhost Android variant."""
from pathlib import Path
import sys
import zipfile

apk = Path(sys.argv[1])
origin = b'https://81-0-249-184.sslip.io:8443'
with zipfile.ZipFile(apk) as z:
    assert z.testzip() is None, 'Corrupt APK entry'
    assert 'AndroidManifest.xml' in z.namelist(), 'Missing manifest'
    dex = b''.join(z.read(n) for n in z.namelist() if n.startswith('classes') and n.endswith('.dex'))
    assert origin + b'/index.html?android=2' in dex, 'Expected HTTPS startup URL not in compiled code'
    assert b'127.0.0.1' not in dex and b'localhost' not in dex and b'AssetServer' not in dex, 'Former local server compiled into APK'
    assert not any(n.startswith('assets/web/') or n == 'assets/web-index.tsv' for n in z.namelist()), 'Offline web payload still present'
print(f'Online-only APK content verified: {apk}')
