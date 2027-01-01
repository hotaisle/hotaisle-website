import { FIT_ORIGIN } from '@/lib/fit-cloud-init.ts';
import { PENANCE_ALIAS, PENANCE_LAUNCHER, PENANCE_SHA256, penanceSnapshot } from '@/lib/penance.ts';
import { singleQuote } from '@/worker/recipe-commands.ts';

const HOST = new URL(FIT_ORIGIN).host;
const CHAT = JSON.stringify({
	model: PENANCE_ALIAS,
	messages: [{ role: 'user', content: 'What is 19 plus 23? Give just the number.' }],
	temperature: 0,
	max_tokens: 2048,
});
export const PENANCE_CHECK = `curl --fail --noproxy '*' http://127.0.0.1:8000/v1/chat/completions --json ${singleQuote(CHAT)}`;

export function penanceSetup(revision: string, baseRevision: string) {
	penanceSnapshot(revision, baseRevision);
	return `import hashlib, http.client, os, sys, tempfile
# Penance adapter ${revision}
conn = http.client.HTTPSConnection("${HOST}", timeout=30)
conn.request("GET", "${PENANCE_LAUNCHER}")
with conn.getresponse() as response:
    data = response.read(65537)
    if response.status != 200 or hashlib.sha256(data).hexdigest() != "${PENANCE_SHA256}":
        raise ValueError("Penance launcher verification failed")
conn.close()
with tempfile.NamedTemporaryFile(suffix=".py", delete=False) as script:
    script.write(data)
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
os.execv(sys.executable, [sys.executable, "-I", "-B", script.name, *sys.argv[1:]])`;
}
