import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const runner = resolve(import.meta.dirname, '../public/assets/tinygrad/anvil2-a9129bd8.sh');
const schedule = `=== Modded-NanoGPT tinygrad on 8x AMD (gfx942) ===
Total steps=1200, total_tokens=330.6M, D=768
  s0_main   :  322 steps | gbs= 131072 (ga=1) | P=10240
  s1_main   :  360 steps | gbs= 262144 (ga=1) | P=10240
  s2_p14k   :  284 steps | gbs= 393216 (ga=1) | P=14336
  s2_p24k   :  146 steps | gbs= 393216 (ga=1) | P=24576
  s3_taper  :   68 steps | gbs= 327680 (ga=1) | P=    0
  s3_full   :   20 steps | gbs= 131072 (ga=1) | P=    0`;
const validation = '=== FINAL EVALUATION (10,485,760 FineWeb val tokens) ===';
const final = (loss: string) =>
	`FINAL RESULT | raw_val_loss=3.2793 | canon_val_loss=${loss} | train_time=57.40s (0.96m) | total_wall=300.47s`;

describe('tinygrad benchmark validation', () => {
	test('keeps only distinct gfx942 render nodes, regardless of property order', () => {
		const topology = [
			'gfx_target_version 90402\ndrm_render_minor 128',
			'drm_render_minor 136\ngfx_target_version 90402',
			'gfx_target_version 90402\ndrm_render_minor 128',
			'drm_render_minor 144\ngfx_target_version 120001',
			'gfx_target_version 90402',
			'drm_render_minor 152',
		];
		const result = spawnSync(
			'bash',
			[
				'-c',
				'source "$1"; render_nodes <(echo "$2") <(echo "$3") <(echo "$4") <(echo "$5") <(echo "$6") <(echo "$7")',
				'bash',
				runner,
				...topology,
			],
			{ encoding: 'utf8' }
		);
		expect(result.status, result.stderr).toBe(0);
		expect(result.stdout.trim().split('\n')).toEqual([
			'/dev/dri/renderD128',
			'/dev/dri/renderD136',
		]);
	});

	test.each([
		[[], '8'],
		[['1'], '1'],
		[['2'], '2'],
		[['4'], '4'],
		[['8'], '8'],
		[['3'], null],
		[[''], null],
		[['0'], null],
		[['1', '2'], null],
		[['1+1'], null],
	] as const)('GPU count %j', (args, expected) => {
		const result = spawnSync(
			'bash',
			['-c', 'source "$1"; shift; gpu_count "$@"', 'bash', runner, ...args],
			{ encoding: 'utf8' }
		);
		expect(result.status).toBe(expected ? 0 : 1);
		expect(result.stdout.trim()).toBe(expected ?? '');
	});

	test.each([1, 2, 4, 8])('isolates %d GPUs or rejects insufficient devices', (width) => {
		const nodes = ['renderD128', 'renderD136', 'renderD144', 'renderD152'];
		const result = spawnSync(
			'bash',
			[
				'-c',
				'source "$1"; shift; select_nodes "$@"',
				'bash',
				runner,
				String(width),
				...nodes,
			],
			{ encoding: 'utf8' }
		);
		expect(result.status).toBe(width > nodes.length ? 1 : 0);
		expect(result.stdout.trim()).toBe(
			width > nodes.length ? '' : nodes.slice(0, width).join('\n')
		);
	});

	test.each([1, 2, 4])('requires all six global batches on %d GPUs', (width) => {
		const ga = 8 / width;
		const stages = schedule.replace('8x', `${width}x`).replaceAll('ga=1', `ga=${ga}`);
		const check = (log: string) =>
			spawnSync(
				'bash',
				['-c', 'source "$1"; check_result - "$2"', 'bash', runner, String(width)],
				{
					input: [log, validation, final('3.2776')].join('\n'),
					encoding: 'utf8',
				}
			);
		const complete = check(stages);
		expect(complete.status, complete.stderr).toBe(0);
		const shortFinal = stages.replace(`131072 (ga=${ga}) | P=    0`, '131072 (ga=1) | P=    0');
		expect(check(shortFinal).status).toBe(1);
		expect(check(stages.replace('393216', String(393_216 / ga))).status).toBe(1);
	});

	test.each([
		['target', [schedule, validation, final('3.2800')], true],
		['wrong GPU count', [schedule.replace('8x', '4x'), validation, final('3.2776')], false],
		[
			'wrong last batch',
			[
				schedule.replace('131072 (ga=1) | P=    0', '65536 (ga=1) | P=    0'),
				validation,
				final('3.2776'),
			],
			false,
		],
		[
			'wrong accumulation',
			[schedule.replace('ga=1', 'ga=2'), validation, final('3.2776')],
			false,
		],
		[
			'wrong stage length',
			[schedule.replace('322 steps', '321 steps'), validation, final('3.2776')],
			false,
		],
		['below target', [schedule, validation, final('3.2776')], true],
		['malformed loss', [schedule, validation, final('3.27oops')], false],
		['nonfinite loss', [schedule, validation, final('NaN')], false],
		[
			'truncated result',
			[schedule, validation, final('3.2776').split(' | train_time')[0]],
			false,
		],
		['above target', [schedule, validation, final('3.2801')], false],
		['missing mask result', [schedule, validation, final('None')], false],
		['truncated evaluation', [schedule, validation], false],
		['short schedule', [validation, final('3.2776')], false],
		[
			'partial validation',
			[schedule, validation.replace('10,485,760', '1,024'), final('3.2776')],
			false,
		],
		['ambiguous results', [schedule, validation, final('3.2776'), final('3.2999')], false],
	] as const)('%s', (_, lines, success) => {
		const result = spawnSync('bash', ['-c', 'source "$1"; check_result -', 'bash', runner], {
			input: lines.join('\n'),
			encoding: 'utf8',
		});
		expect(result.status, result.stderr).toBe(success ? 0 : 1);
	});
});
