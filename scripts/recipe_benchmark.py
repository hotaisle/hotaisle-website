"""Single-server recipe sweep client. Copy this file alone to the benchmark host (Python 3.10+)."""

import argparse
import hashlib
import json
import math
import random
import re
import statistics
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timezone
from http.client import HTTPConnection, HTTPException
from itertools import pairwise
from pathlib import Path
from threading import Event

LOADS = (1, 16, 64)
INPUT = 512
OUTPUT = 128
MEASURED = 3
POLL_SECONDS = 0.1
GAUGES = {
    'vllm': ('vllm:num_requests_running', 'vllm:num_requests_waiting'),
    'sglang': ('sglang:num_running_reqs', 'sglang:num_queue_reqs'),
    'llama.cpp': ('llamacpp:requests_processing', 'llamacpp:requests_deferred'),
}
SAMPLE = re.compile(r'([^\s{]+)(?:\{(.*)\})?\s+(\S+)(?:\s+\d+)?')
LABEL = re.compile(r'(\w+)="((?:[^"\\]|\\.)*)"')


def validate_usage(usage):
    if not usage or usage.get('prompt_tokens') not in (INPUT, INPUT + 1) or usage.get('completion_tokens') != OUTPUT:
        raise ValueError('Missing or incorrect completion token counts')
    return usage['prompt_tokens']


def events(response, start):
    # HTTPResponse reads lines as they arrive, not in fixed-size blocks that can delay TTFT.
    data = []
    for line in response:
        if line.startswith(b'data:'):
            data.append(line[5:].strip())
        elif line in (b'\n', b'\r\n') and data:
            elapsed = (time.monotonic_ns() - start) / 1_000_000
            payload = b'\n'.join(data)
            data.clear()
            if payload == b'[DONE]':
                yield elapsed, None
                return
            event = json.loads(payload)
            if not isinstance(event, dict):
                raise ValueError('Expected a completion event')
            yield elapsed, event


def _llama_chunk(event, previous):
    total = event.get('tokens_predicted')
    stop = event.get('stop')
    if type(stop) is not bool or type(total) is not int or not previous <= total <= OUTPUT:
        raise ValueError('Invalid llama.cpp stream counter or stop flag')
    delta = total - previous
    ids = event.get('tokens', ())
    if 'tokens' in event and not isinstance(ids, list):
        raise ValueError('Invalid llama.cpp token IDs')
    if ids:
        for token in ids:
            if type(token) is not int or token < 0:
                raise ValueError('Invalid llama.cpp token IDs')
        if len(ids) == delta:
            return delta
        # llama.cpp process_token withholds incomplete UTF-8. The next partial
        # contains the joined text but only its last ID, not one ID per token.
        if not stop and len(ids) == 1 and delta > 1 and event.get('content'):
            return delta
        raise ValueError('Streamed llama.cpp IDs do not match token count')

    if not delta and not event.get('content'):
        return 0
    # At the prediction limit a final UTF-8 prefix (at most three bytes)
    # can remain unsent. send_final_response clears both payloads in stream
    # mode. Its generation count is evidence of work, NOT a token arrival.
    timings = event.get('timings')
    if (stop and 1 <= delta <= 3 and 'tokens' in event and event.get('content') == ''
            and event.get('stop_type') == 'limit' and event.get('truncated') is False
            and isinstance(timings, dict) and timings.get('predicted_n') == total):
        return 0
    raise ValueError(f'Unaccounted llama.cpp output: {previous} delivered, {total} predicted')


def stream_timing(stream, model, engine):
    arrivals = []
    sizes = []
    usage = None
    seen_model = False
    delivered = 0
    undelivered = 0
    for ms, event in stream:
        if event is None:
            if engine == 'llama.cpp':
                raise ValueError('Missing llama.cpp stop event')
            break
        if 'error' in event or event.get('model', model) != model:
            raise ValueError('Completion failed or returned a different model')
        if engine == 'llama.cpp':
            size = _llama_chunk(event, delivered)
            if size:
                arrivals.append(ms)
                sizes.append(size)
                delivered += size
            if event['stop']:
                seen_model = 'model' in event
                usage = {'prompt_tokens': event.get('tokens_evaluated'), 'completion_tokens': event['tokens_predicted']}
                undelivered = event['tokens_predicted'] - delivered
                break
            continue

        seen_model |= 'model' in event
        usage = event.get('usage') or usage
        if not event.get('choices'):
            continue
        (choice,) = event['choices']
        ids = choice.get('token_ids')
        if ids is not None and not isinstance(ids, list):
            raise ValueError('Invalid token IDs')
        if not ids and (ids is not None or not choice.get('text')):
            continue
        arrivals.append(ms)
        sizes.append(len(ids) if ids else None)
    else:
        raise ValueError('Truncated completion stream')

    prompt = validate_usage(usage)
    if not seen_model or not arrivals:
        raise ValueError('Missing model or streamed output')
    result = {
        'promptTokens': prompt, 'outputTokens': OUTPUT, 'endToEndMs': ms,
        'chunkTokens': sizes, 'interChunkMs': [b - a for a, b in pairwise(arrivals)],
    }
    if not any(sizes):
        return {**result, 'resolution': 'text', 'firstTextMs': arrivals[0]}
    if None in sizes or sum(sizes) + undelivered != OUTPUT:
        raise ValueError('Streamed output does not match final usage')
    if undelivered:
        # The first delivery and real chunk gaps are observable, but not the
        # last output time or a complete series of token intervals.
        return {**result, 'resolution': 'partial', 'undeliveredTokens': undelivered,
                'ttftMs': arrivals[0], 'tpotMs': None}
    # Stop the decode clock at the last output, not at the usage frame or [DONE].
    return {
        **result, 'resolution': 'token' if len(sizes) == OUTPUT else 'grouped',
        'ttftMs': arrivals[0],
        'tpotMs': (arrivals[-1] - arrivals[0]) / (OUTPUT - 1) if len(arrivals) > 1 else None,
    }


def complete(endpoint, model, engine, streaming, prompt):
    body = dict(model=model, prompt=prompt, temperature=0, max_tokens=OUTPUT, ignore_eos=True)
    path = '/v1/completions'
    if streaming:
        body['stream'] = True
        if engine == 'llama.cpp':
            path = '/completion'
            body['n_predict'] = body.pop('max_tokens')
            body['return_tokens'] = True
        else:
            body.update(return_token_ids=True, stream_options={'include_usage': True})
    payload = json.dumps(body)
    with closing(HTTPConnection(endpoint, timeout=900)) as client:
        start = time.monotonic_ns()
        client.request('POST', path, payload, {'Content-Type': 'application/json'})
        with client.getresponse() as response:
            if response.status != 200:
                raise ValueError(f'{path} returned HTTP {response.status}')
            if streaming:
                return stream_timing(events(response, start), model, engine)
            result = json.load(response)
            if result['model'] != model:
                raise ValueError('Unexpected model in completion')
            return validate_usage(result['usage'])


def scheduler_counts(lines, engine, model, *, scheduler_model=None):
    # A TP replica or a priority breakdown is not an additional batch. Only accept
    # an unambiguous pair of aggregate gauges for the same scheduler.
    running, queued = GAUGES[engine]
    values = {}
    for line in lines:
        if not line.startswith((running, queued)):
            continue
        match = SAMPLE.fullmatch(line.strip())
        if not match:
            continue
        name, series, raw = match.groups()
        if name not in (running, queued):
            continue
        labels = dict(LABEL.findall(series or ''))
        # An offline vLLM engine can label its gauges with the base snapshot
        # path, even when requests use a LoRA alias. Never guess from a suffix.
        if scheduler_model is not None:
            if labels.get('model_name') != scheduler_model:
                continue
        elif labels.get('model_name', model) != model:
            continue
        if labels.get('priority'):
            continue
        if any(labels.get(rank, '0') != '0' for rank in ('tp_rank', 'pp_rank', 'moe_ep_rank')):
            continue
        value = float(raw)
        if name in values or not value.is_integer() or value < 0:
            raise ValueError('Ambiguous scheduler gauges')
        values[name] = (labels, int(value))
    if len(values) != 2 or values[running][0] != values[queued][0]:
        raise ValueError('Missing or mismatched scheduler gauges')
    return {'running': values[running][1], 'queued': values[queued][1]}


def sample_scheduler(endpoint, engine, model, start, stop, *, scheduler_model=None):
    samples = []
    failures = 0
    while not stop.wait(POLL_SECONDS):
        try:
            with closing(HTTPConnection(endpoint, timeout=2)) as client:
                client.request('GET', '/metrics')
                with client.getresponse() as response:
                    if response.status != 200:
                        return {'samples': samples, 'unavailable': f'HTTP {response.status}'}
                    counts = scheduler_counts((line.decode() for line in response), engine, model,
                                              scheduler_model=scheduler_model)
            at = time.monotonic_ns()
            if not stop.is_set():
                samples.append({'atMs': (at - start) / 1_000_000, **counts})
        except (HTTPException, OSError, ValueError):
            failures += 1
    return {'samples': samples, 'failedScrapes': failures}


def distribution(values):
    ordered = sorted(values)
    count = len(ordered)
    if not count:
        return None
    # Nearest rank: never extrapolate beyond observations, even with three requests.
    return {'count': count, **{f'p{p}': ordered[math.ceil(count * p / 100) - 1] for p in (50, 95, 99)}}


def scheduler_summary(measured, slots):
    monitors = [row['scheduler'] for row in measured]
    samples = [s for monitor in monitors for s in monitor['samples']]
    busy = [s for s in samples if s['running'] or s['queued']]
    active = [s['running'] for s in busy]
    status = 'sampled'
    if not samples:
        status = 'unavailable'
    elif not any(active):
        status = 'no active requests observed'
    elif any(m.get('failedScrapes') or m.get('unavailable') or
             not any(s['running'] for s in m['samples']) for m in monitors):
        status = 'partial'

    # Only a verified runtime slot count is a capacity denominator. The offered
    # load and the scheduler's observed demand are not capacity estimates.
    utilization = None
    if slots and active and max(active) <= slots:
        utilization = distribution(100 * n / slots for n in active)
    return {
        'status': status, 'scrapes': len(samples), 'schedulerSlots': slots,
        'running': distribution(active), 'peakRunning': max(active, default=None),
        'queued': distribution(s['queued'] for s in busy),
        'peakQueued': max((s['queued'] for s in busy), default=None),
        'activeSharePct': distribution(100 * s['running'] / (s['running'] + s['queued']) for s in busy),
        'batchSlotUtilizationPct': utilization,
    }


def summarize(rows, slots):
    measured = [row for row in rows if row['burst'] > 0]
    requests = [request for row in measured for request in row['requests']]
    # Speculative decoding can deliver multiple tokens at once. Do not invent
    # zero-length token intervals or call a gap between chunks a token gap.
    resolved = [r for r in requests if r['resolution'] == 'token']
    timed = [r for r in requests if r['resolution'] != 'text']
    return {
        'concurrency': rows[0]['concurrency'],
        'ttftMs': distribution(r['ttftMs'] for r in timed),
        'firstTextMs': distribution(r['firstTextMs'] for r in requests if r['resolution'] == 'text'),
        'endToEndMs': distribution(r['endToEndMs'] for r in requests),
        'tpotMs': distribution(r['tpotMs'] for r in timed if r['tpotMs'] is not None),
        'interTokenMs': distribution(gap for r in resolved for gap in r['interChunkMs']),
        'interChunkMs': distribution(gap for r in requests for gap in r['interChunkMs']),
        'tokenResolvedRequests': len(resolved),
        'scheduler': scheduler_summary(measured, slots),
    }


def burst(pool, call, prompts, index, sampler, record_lengths=False):
    row = {'concurrency': len(prompts), 'burst': index}
    if not sampler:
        start = time.monotonic_ns()
        lengths = list(pool.map(call, prompts))
        seconds = (time.monotonic_ns() - start) / 1_000_000_000
        if record_lengths:
            row['promptLengths'] = sorted(set(lengths))
        total = len(lengths) * OUTPUT
        return {**row, 'seconds': seconds, 'output': total, 'rate': total / seconds}

    stop = Event()
    start = time.monotonic_ns()
    monitor = pool.submit(sampler, start, stop)
    try:
        requests = list(pool.map(call, prompts))
        seconds = (time.monotonic_ns() - start) / 1_000_000_000
    finally:
        stop.set()
    return {**row, 'seconds': seconds, 'requests': requests, 'scheduler': monitor.result()}


def measure_pass(endpoint, model, engine, log, streaming, slots=None, *, scheduler_model=None):
    # Keep the archived random-512-in-128-out-v1 prompt sequence intact. The
    # second pass must not replay prompts already in the server's prefix cache.
    seed = 48 if streaming else 47
    rng = random.Random(seed)
    digest = hashlib.sha256()
    points = []

    def call(prompt):
        return complete(endpoint, model, engine, streaming, prompt)

    def sample(start, stop):
        return sample_scheduler(endpoint, engine, model, start, stop, scheduler_model=scheduler_model)

    for n in LOADS:
        rows = []
        with ThreadPoolExecutor(n + int(streaming)) as pool:
            for i in range(MEASURED + 1):
                prompts = [[rng.randrange(1000, 30000) for _ in range(INPUT)] for _ in range(n)]
                digest.update(json.dumps(prompts, separators=(',', ':')).encode() + b'\n')
                row = burst(pool, call, prompts, i, sample if streaming else None, engine == 'llama.cpp')
                print(json.dumps(row, allow_nan=False), file=log, flush=True)
                rows.append(row)
        if streaming:
            point = summarize(rows, slots)
            status = point['scheduler']['status']
            if status != 'sampled':
                print(f'Scheduler at concurrency {n}: {status}; check /metrics', file=sys.stderr)
        else:
            rates = [row['rate'] for row in rows[1:]]
            point = {'name': 'outputThroughput', 'unit': 'tokens/s', 'concurrency': n,
                     'statistic': 'median', 'samples': rates, 'value': round(statistics.median(rates), 2)}
        points.append(point)
    return {'seed': seed, 'inputSha256': digest.hexdigest(), 'points': points}


def benchmark(endpoint: str, model: str, folder: Path, *, engine: str, bare_metal: bool,
              scheduler_slots: int | None = None, scheduler_model: str | None = None):
    """Run against one already-verified server. Never launch, stop or reconfigure it."""
    if engine not in GAUGES or not model or (scheduler_slots is not None and scheduler_slots < 1):
        raise ValueError('Expected a supported engine, served model and positive scheduler capacity')
    if scheduler_model is not None and not scheduler_model.strip():
        raise ValueError('Expected a nonempty scheduler model label')
    folder.mkdir(parents=True)
    with (folder / 'rates.jsonl').open('x') as log:
        throughput = measure_pass(endpoint, model, engine, log, False)
    rates = {str(p['concurrency']): p['value'] for p in throughput['points']}
    result = {'bareMetal': bare_metal, 'outputTokensPerSecond': rates}
    # Persist completed throughput independently, even if streaming later fails.
    with (folder / 'measure.json').open('x') as out:
        json.dump({'testedAt': datetime.now(timezone.utc).strftime('%FT%TZ'), 'benchmark': result,
                   'workload': 'random-512-in-128-out-v1', 'model': model, 'engine': engine,
                   **throughput}, out, indent=2, allow_nan=False)
    with (folder / 'latency.jsonl').open('x') as log:
        latency = measure_pass(endpoint, model, engine, log, True, scheduler_slots, scheduler_model=scheduler_model)
    if scheduler_model is not None:
        latency['schedulerModel'] = scheduler_model
    with (folder / 'latency.json').open('x') as out:
        json.dump({'testedAt': datetime.now(timezone.utc).strftime('%FT%TZ'),
                   'workload': 'streaming-512-in-128-out-v1', 'model': model, 'engine': engine,
                   'inputTokens': INPUT, 'outputTokens': OUTPUT, 'warmupBatches': 1,
                   'measuredBatches': MEASURED, 'percentiles': 'nearest-rank',
                   'schedulerPollMs': POLL_SECONDS * 1000, **latency}, out, indent=2, allow_nan=False)
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, required=True, help='Port of an idle, ready loopback server')
    parser.add_argument('--model', required=True, help='Exact served model ID')
    parser.add_argument('--engine', required=True, choices=GAUGES)
    parser.add_argument('--out', required=True, type=Path, help='Fresh run directory')
    parser.add_argument('--bare-metal', action='store_true')
    parser.add_argument('--scheduler-slots', type=int, help='Verified effective maximum running requests')
    parser.add_argument('--scheduler-model', help='Exact verified model_name on scheduler gauges, if different from --model')
    args = parser.parse_args()
    benchmark(f'127.0.0.1:{args.port}', args.model, args.out, engine=args.engine,
              bare_metal=args.bare_metal, scheduler_slots=args.scheduler_slots, scheduler_model=args.scheduler_model)
