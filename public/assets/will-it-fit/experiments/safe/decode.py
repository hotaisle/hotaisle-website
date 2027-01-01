"""Unpack only the reviewed decord2 runtime, without pip, imports or installation hooks."""

import hashlib
import json
import shutil
import stat
import sys
from pathlib import Path
from zipfile import ZipFile


def install(wheel, manifest, output, wheel_sha, installed_sha):
    with wheel.open('rb') as stream:
        if wheel.stat().st_size != 26627613 or hashlib.file_digest(stream, 'sha256').hexdigest() != wheel_sha:
            raise SystemExit('Unexpected decord2 wheel')
    files = json.loads(manifest.read_text())
    normalized = json.dumps(files, sort_keys=True, separators=(',', ':')).encode()
    if hashlib.sha256(normalized).hexdigest() != installed_sha:
        raise SystemExit('Unreviewed decord2 file list')
    with ZipFile(wheel) as archive:
        for name, sha in files.items():
            member = archive.getinfo(name)
            path = Path(name)
            if (member.orig_filename != name or not stat.S_ISREG(member.external_attr >> 16) or
                    path.parts[0] not in ('decord', 'decord2.libs') or '..' in path.parts):
                raise SystemExit(f'Unexpected decoder member: {name}')
            target = output / path
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(member) as source, target.open('xb') as dest:
                shutil.copyfileobj(source, dest)
            with target.open('rb') as stream:
                if hashlib.file_digest(stream, 'sha256').hexdigest() != sha:
                    raise SystemExit(f'Decoder member SHA-256 mismatch: {name}')
            target.chmod(0o444)


if __name__ == '__main__':
    install(Path('/safe/decoder.whl'), Path('/safe/decord2.json'), Path('/decoder'), *sys.argv[1:])
