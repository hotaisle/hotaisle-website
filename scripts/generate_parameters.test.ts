import { describe, expect, test } from 'bun:test';
import { parseReference } from './generate_parameters.ts';

const VLLM_FLAGS = `<h4 id="-enable-example-example-disable-example"><code>--enable-example</code>, <code>-example</code>, <code>--disable-example</code></h4>
<dl><dd>Possible choices: a, b</dd><dd><p>Return <code>X-Header</code> for A &amp; B.</p>
<p>Deprecated with model runner V2, which handles this automatically.</p></dd><dd>Default: False</dd></dl>`;
const TABLE_HEADER = '<table><tr><th>Argument</th><th>Description</th></tr>';

describe('Serving parameter reference refresh', () => {
	test('separates aliases, inverse flags and conditional deprecation from vLLM defaults', async () => {
		const { index, help, anchors } = await parseReference('vLLM', VLLM_FLAGS);
		expect(anchors).toEqual({ '--enable-example': '-enable-example-example-disable-example' });
		expect(index.aliases).toEqual({ '-example': '--enable-example' });
		expect(index.opposites).toEqual({ '--disable-example': '--enable-example' });
		expect(index.deprecated).toEqual({ '--enable-example': 'Deprecated with model runner V2' });
		expect(help['--enable-example']).toStartWith('Return X-Header for A & B.');
		expect(help['--enable-example']).not.toContain('Default:');
	});

	test('only collects SGLang CLI arguments and does not retire flags for deprecated values', async () => {
		const { index, seen, anchors } = await parseReference(
			'SGLang',
			`<pre>sglang serve --backend example</pre><h2 id="runtime">Runtime</h2>${TABLE_HEADER}
			<tr><td><code>--backend</code><br><code>--kernel</code></td><td>One value is deprecated.</td></tr>
			<tr><td><code>--old</code></td><td>Deprecated. Has no effect.</td></tr>
			<tr><td><code>--trace</code>, <code>--no-trace</code></td><td>May be deprecated later.</td></tr>
			<tr><td><code>internal</code><br>Server args field; no CLI flag</td><td>Internal only.</td></tr>
		</table><table><tr><th>Value</th></tr><tr><td>--not-a-flag</td></tr></table>`
		);
		expect(anchors['--backend']).toBe('runtime:~:text=One%20value%20is%20deprecated.');
		expect(anchors['--trace']).toBe('runtime:~:text=--trace');
		expect(index.aliases).toEqual({ '--kernel': '--backend' });
		expect(index.opposites).toEqual({ '--no-trace': '--trace' });
		expect(index.deprecated).toEqual({ '--old': 'Deprecated' });
		expect(seen).not.toContain('internal');
		expect(seen).not.toContain('--not-a-flag');
	});

	test('stops if SGLang no longer publishes section anchors', async () => {
		const html = `${TABLE_HEADER}<tr><td><code>--test</code></td><td>Example.</td></tr></table>`;
		await expect(parseReference('SGLang', html)).rejects.toThrow('Missing SGLang section');
	});

	for (const { name, html, error } of [
		{ name: 'a layout change', html: '<h1>Server help</h1>', error: 'No vLLM options' },
		{
			name: 'a missing heading ID',
			html: '<h4><code>--example</code></h4><dl><dd>Example option.</dd></dl>',
			error: 'Missing vLLM anchor for --example',
		},
		{
			name: 'an alias collision',
			html: `${VLLM_FLAGS}<h4 id="-disable-example"><code>--disable-example</code></h4><dl><dd>Different meaning.</dd></dl>`,
			error: 'duplicate',
		},
		{
			name: 'a newly suppressed argument',
			html: '<h4 id="-private"><code>--private</code></h4><dl><dd>==SUPPRESS==</dd></dl>',
			error: 'Missing vLLM help for --private',
		},
	]) {
		test(`stops for review on ${name}`, async () => {
			await expect(parseReference('vLLM', html)).rejects.toThrow(error);
		});
	}
});
