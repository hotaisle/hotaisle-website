const TEMPLATES = [
	[
		'examples/tool_chat_template_gemma4.jinja',
		'afdbb2abe3667ccde95cc2f86919f05370339399bab5f750950a4390523b8927',
	],
	[
		'examples/tool_chat_template_deepseekr1.jinja',
		'fe055ac311d9124c659636da3104f3dd39a19f36b8c2cc11b9bc0affb4e052f5',
	],
	[
		'examples/tool_chat_template_deepseekv3.jinja',
		'76233095fd644a6238e4dfff3192e4ac4494be9f184f2ea8e9526f46a2c5b44b',
	],
	[
		'examples/tool_chat_template_deepseekv31.jinja',
		'8b99b81c2f0d3ab06c63a6e615429167869ca2713bd5c05d8a001176d4d262be',
	],
] as const;

const CHAT_TEMPLATE = /^--chat[-_]template(?:=|$)/u;

// Reviewed recipes only. Never turn an arbitrary argument into a URL or a write path.
export function vllmSetup(args: string[], soundfile: boolean): string | undefined {
	const index = args.findLastIndex((arg) => CHAT_TEMPLATE.test(arg));
	const steps: string[] = [];
	if (index >= 0) {
		const equals = args[index].indexOf('=');
		const value = equals < 0 ? args[index + 1] : args[index].slice(equals + 1);
		const template = TEMPLATES.find(([path]) => path === value);
		if (template) {
			const [path, sha256] = template;
			steps.push(`from pathlib import Path
path = Path("${path}")
path.parent.mkdir(exist_ok=True)
path.write_bytes(download("https://raw.githubusercontent.com/vllm-project/vllm/v0.36.0/${path}", "${sha256}"))`);
		}
	}
	if (soundfile) {
		// The pure-Python wheel is importable as a zip. Use the image's CFFI, NumPy and libsndfile.
		steps.push(`import tempfile
with tempfile.NamedTemporaryFile(suffix=".whl", delete=False) as wheel:
    wheel.write(download("https://files.pythonhosted.org/packages/64/28/e2a36573ccbcf3d57c00626a21fe51989380636e821b341d36ccca0c1c3a/soundfile-0.13.1-py2.py3-none-any.whl", "a23c717560da2cf4c7b5ae1142514e0fd82d6bbd9dfc93a50423447142f2c445"))
os.environ["PYTHONPATH"] = os.pathsep.join(filter(None, [wheel.name, os.getenv("PYTHONPATH")]))`);
	}
	if (!steps.length) {
		return undefined;
	}
	return `import hashlib, os, sys
from urllib.request import urlopen

def download(url, sha256):
    with urlopen(url, timeout=30) as response:
        data = response.read(65536)
    if hashlib.sha256(data).hexdigest() != sha256:
        sys.exit("Unexpected checksum for " + url)
    return data

${steps.join('\n')}
os.execvp(sys.argv[1], sys.argv[1:])`;
}
