"""Keep the audited vLLM GLM-5.3 startup and MoE dispatch checks active while serving."""

import csv
import json
import re
import signal
import subprocess
import sys
from pathlib import Path


ANSI = re.compile(r'\x1b\[[0-9;]*m')
ROUTING_KEY = re.compile(
    r"\[fused_moe\] using 1stage (xbf16)? *\(kernelName1='([^']+)', kernelName2=nan\) "
    r"for \('gfx942', 304, (\d+), 6144, 256, 257, 9, <ActivationType.Silu: 0>, "
    r"'torch.bfloat16', 'torch.float8_e4m3fnuz', 'torch.float8_e4m3fnuz', 'QuantType.per_1x128', True, False\)"
)


def dispatch_table():
    # guard.py verifies this table's digest and the unique row for each token count.
    columns = ('gfx', 'cu_num', 'model_dim', 'inter_dim', 'expert', 'topk')
    with Path(__file__).with_name('flat.csv').open(newline='') as stream:
        return {
            row['token']: (row['xbf16'] == '1', row['kernelName1'])
            for row in csv.DictReader(stream)
            if tuple(row[k] for k in columns) == ('gfx942', '304', '6144', '256', '257', '9')
        }


def audit(lines, pins):
    pending = set(pins['required']) | {pins['kv']}
    forbidden = re.compile(pins['forbid'], re.I)
    shards = re.compile(pins['shards'])
    kernels = dispatch_table()
    loaded = False
    ready = False
    for raw in lines:
        line = ANSI.sub('', raw)
        if '[fused_moe] using ' in line:
            dispatch = ROUTING_KEY.search(line)
            if not dispatch or kernels.get(dispatch[3]) != (bool(dispatch[1]), dispatch[2]):
                raise SystemExit('Unexpected GLM-5.3 MoE routing or kernel')
        if not ready or '[fused_moe]' in line:
            if forbidden.search(line):
                raise SystemExit('Unsafe fallback or error in GLM-5.3 engine output')
        if not ready:
            pending = {marker for marker in pending if marker not in line}
            loaded = loaded or bool(shards.search(line))
            if 'OpenAI server is ready to accept requests' in line:
                if pending or not loaded:
                    raise SystemExit('Missing GLM-5.3 frontend, checkpoint or kernel evidence')
                ready = True
        yield raw
    if not ready:
        raise SystemExit('GLM-5.3 stopped before verified startup')


def monitor(argv):
    pins = json.loads(Path(__file__).with_name('dispatch.json').read_text())
    server = subprocess.Popen(argv, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace')
    try:
        for sig in (signal.SIGTERM, signal.SIGINT):
            signal.signal(sig, lambda signum, frame: server.send_signal(signum))
        for line in audit(server.stdout, pins):
            print(line, end='', flush=True)
        return server.wait()
    finally:
        if server.poll() is None:
            server.kill()
            server.wait()


if __name__ == '__main__':
    sys.exit(monitor(sys.argv[1:]))
