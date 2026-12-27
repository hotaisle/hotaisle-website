import { TEMPLATE_REVISION } from '@/lib/serving-recipes.ts';

interface Installer {
	append?: Record<string, string>;
	argument?: string;
	directory: string;
	files: string[];
	markers: string[];
	sha256: string;
}

// Only built-in recipes supply these values. Verify the ordered SHA256SUMS
// inside the disposable ROCm container, never in the Worker or on the VM host.
// The installers can exit successfully without applying patches; require their markers.
export function templateSetup({ directory, files, sha256, markers, argument, append }: Installer) {
	return String.raw`import hashlib, os, subprocess, sys, tempfile
from pathlib import Path
from urllib.request import urlopen

base = "https://raw.githubusercontent.com/hotaisle/cloud-init-templates/${TEMPLATE_REVISION}/${directory}/opt/"
extra = ${JSON.stringify(append ?? {})}
with tempfile.TemporaryDirectory() as folder:
    manifest = hashlib.sha256()
    for name in ${JSON.stringify(files)}:
        with urlopen(base + name, timeout=30) as response:
            data = response.read(65536) + extra.get(name, "").encode()
        manifest.update(f"{hashlib.sha256(data).hexdigest()}  {name}\n".encode())
        Path(folder, name).write_bytes(data)
    if manifest.hexdigest() != "${sha256}":
        sys.exit("Unexpected MI300X installer checksum")
    subprocess.run(["bash", folder + "/install.sh"${argument ? `, ${JSON.stringify(argument)}` : ''}], check=True)
    for marker in ${JSON.stringify(markers)}:
        if not Path(marker).is_file() or Path(marker + ".copying").exists():
            sys.exit("Missing MI300X patch: " + marker)
os.execvp(sys.argv[1], sys.argv[1:])`;
}
