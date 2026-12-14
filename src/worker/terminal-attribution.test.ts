/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { parseClientMessage, terminalMilestones } from '@/worker/terminal.ts';

describe('embedded terminal attribution', () => {
	test('accepts only a bounded visit control frame, never terminal text as attribution', () => {
		const visit = 'a'.repeat(32);
		expect(parseClientMessage(JSON.stringify({ type: 'attribution', visit }))).toEqual({
			type: 'attribution',
			visit,
		});
		expect(
			parseClientMessage(JSON.stringify({ type: 'attribution', visit: 'invalid' }))
		).toBeNull();
		expect(parseClientMessage(JSON.stringify({ type: 'input', data: `ref=${visit}` }))).toEqual(
			{
				type: 'input',
				data: `ref=${visit}`,
			}
		);
	});

	test('reports terminal milestones once even when the reference arrives after SSH readiness', () => {
		const visit = 'a'.repeat(32);
		for (const late of [false, true]) {
			const events: string[] = [];
			const milestones = terminalMilestones((kind, value) => events.push(`${kind}:${value}`));
			if (late) {
				milestones.sshReady();
			}
			milestones.accept(visit);
			milestones.accept('b'.repeat(32));
			milestones.sshReady();
			milestones.sshReady();
			expect(events).toEqual([
				`web_terminal_opened:${visit}`,
				`web_terminal_ssh_ready:${visit}`,
			]);
		}
	});
});
