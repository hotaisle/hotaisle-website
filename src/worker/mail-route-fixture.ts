import type { DnsResolver } from '@/worker/mail-route.ts';

export const MAIL_DNS = {
	'hotaisle.ai MX': [{ type: 15, data: '10 mail.hotaisle.ai.' }],
	'mail.hotaisle.ai A': [{ type: 1, data: '1.1.1.1' }],
};
export type Zone = Partial<Record<string, { type: number; data: string }[]>>;

export function mailResolver(zone: Zone = MAIL_DNS): DnsResolver {
	return {
		fetch({ searchParams }) {
			const query = `${searchParams.get('name')} ${searchParams.get('type')}`;
			const answer = zone[query] ?? [];
			return Promise.resolve(Response.json({ Status: 0, TC: false, Answer: answer }));
		},
	};
}
