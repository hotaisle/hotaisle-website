import { describe, expect, test } from 'bun:test';
import { GhosttyCore } from '@wterm/ghostty';
import { formatTerminalText } from '@/lib/terminal-output.ts';

const WASM_URL = new URL('../../public/assets/terminal/ghostty-vt.wasm', import.meta.url).href;
const COLUMNS = 118;
const LOGIN_CHALLENGE_LINES = [
	'Open the link in your email and approve this login in your browser.',
	'',
	'Request code: TEST-1234',
	'Only approve if your browser shows this code.',
	'',
	"Press Enter to continue after approving, or type 'resend' or 'cancel':",
];

const visibleRow = (core: GhosttyCore, row: number): string => {
	let text = '';
	for (let column = 0; column < COLUMNS; column += 1) {
		const { char } = core.getCell(row, column);
		text += char ? String.fromCodePoint(char) : ' ';
	}
	return text.trimEnd();
};

describe('SSH authentication text in the embedded terminal', () => {
	test.each([
		{
			name: 'multiline login challenge',
			lines: LOGIN_CHALLENGE_LINES,
			output: `${LOGIN_CHALLENGE_LINES.join('\n')} `,
		},
		{
			name: 'mixed line endings and an existing carriage return',
			lines: ['Ready', 'Retrying', 'email:'],
			output: 'Ready\r\nWaiting!\rRetrying\nemail: ',
		},
	])('starts each line at column one: $name', async ({ lines, output }) => {
		const core = await GhosttyCore.load({ wasmPath: WASM_URL });
		try {
			core.init(COLUMNS, lines.length + 2);
			core.writeString(formatTerminalText(output));
			for (const [row, line] of lines.entries()) {
				expect(visibleRow(core, row)).toBe(line);
			}
			expect(visibleRow(core, lines.length)).toBe('');
		} finally {
			core.dispose();
		}
	});
});
