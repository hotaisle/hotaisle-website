import { FIT_ORIGIN } from '@/lib/fit-cloud-init.ts';
import { OPEN_QWEN4_MODEL } from '@/lib/serving-recipes.ts';

// The manifest pins the 43 data files and the two reviewed tokenizer modules.
// A new Hub revision needs its own code review, allowlist and checksum.
export function qwen4Setup(revision: string) {
	if (revision !== '4bca3b992a93299a11376a709667af8681d673f7') {
		throw new Error(`Unreviewed tokenizer revision for ${OPEN_QWEN4_MODEL}`);
	}
	return `import hashlib, os, sys
from pathlib import Path
from urllib.request import urlopen

home = Path(os.environ["HF_HOME"])
home.mkdir(mode=0o700, exist_ok=True)
if home.is_symlink() or any(home.iterdir()):
    sys.exit("Expected an empty private model cache")
with urlopen("${FIT_ORIGIN}/assets/will-it-fit/qwen4-35b-a3b-uncensored-4bca3b99.sha256", timeout=30) as response:
    manifest = response.read(8192)
if hashlib.sha256(manifest).hexdigest() != "ab2674e1990d86c1298a91d522cf155cfcdb80f097c5f987e29fe91009cdcc4c":
    sys.exit("Unexpected Qwen4 file list checksum")

revision = "${revision}"
repo = home / "hub/models--${OPEN_QWEN4_MODEL.replace('/', '--')}"
snapshot = repo / "snapshots" / revision
snapshot.mkdir(parents=True)
for line in manifest.decode("ascii").splitlines():
    expected, name = line.split()
    url = f"https://huggingface.co/${OPEN_QWEN4_MODEL}/resolve/{revision}/{name}"
    digest = hashlib.sha256()
    with urlopen(url, timeout=120) as response, (snapshot / name).open("xb") as out:
        while chunk := response.read(1024 * 1024):
            out.write(chunk)
            digest.update(chunk)
    if digest.hexdigest() != expected:
        sys.exit("Checksum mismatch: " + name)
    (snapshot / name).chmod(0o444)
(repo / "refs").mkdir()
(repo / "refs/main").write_text(revision)
os.environ.update({
    "HF_HUB_CACHE": str(home / "hub"), "HF_MODULES_CACHE": str(home / "modules"),
    "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1", "HF_HUB_DISABLE_IMPLICIT_TOKEN": "1",
    "HF_HUB_DISABLE_TELEMETRY": "1", "PYTHONDONTWRITEBYTECODE": "1", "TIKTOKEN_CACHE_DIR": ""
})
os.execvp(sys.argv[1], sys.argv[1:])`;
}
