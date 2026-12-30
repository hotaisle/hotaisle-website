import { BlockList, isIP } from 'node:net';
import { isRecord, readBoundedJson } from '@/worker/form-request.ts';

export interface DnsResolver {
	fetch: (url: URL, init: RequestInit) => Promise<Response>;
}

const DNS_TYPES = { MX: 15, A: 1, AAAA: 28 } as const;
const DNS_TIMEOUT_MS = 4000;
const MAX_DNS_BYTES = 65_536;
const MAX_EXCHANGES = 5;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/iu;
const NUMERIC_TLD = /\.\d+$/u;
const RESERVED =
	/(?:^|\.)(?:invalid|test|example|localhost|local|internal|onion|alt|arpa|example\.(?:com|net|org))$/iu;
const MX = /^(?<priority>\d{1,5}) (?<host>[a-z0-9.-]+?)\.?$/iu;

// Private, loopback, link-local, documentation and other special-use networks.
const nonPublic = new BlockList();
nonPublic.addSubnet('0.0.0.0', 8);
nonPublic.addSubnet('10.0.0.0', 8);
nonPublic.addSubnet('100.64.0.0', 10);
nonPublic.addSubnet('127.0.0.0', 8);
nonPublic.addSubnet('169.254.0.0', 16);
nonPublic.addSubnet('172.16.0.0', 12);
nonPublic.addSubnet('192.0.0.0', 24);
nonPublic.addSubnet('192.0.2.0', 24);
nonPublic.addSubnet('192.88.99.0', 24);
nonPublic.addSubnet('192.168.0.0', 16);
nonPublic.addSubnet('198.18.0.0', 15);
nonPublic.addSubnet('198.51.100.0', 24);
nonPublic.addSubnet('203.0.113.0', 24);
nonPublic.addSubnet('224.0.0.0', 3);
nonPublic.addSubnet('2001::', 23, 'ipv6');
nonPublic.addSubnet('2001:db8::', 32, 'ipv6');
nonPublic.addSubnet('2002::', 16, 'ipv6');
nonPublic.addSubnet('3fff::', 20, 'ipv6');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

function publicHost(host: string) {
	return (
		host.includes('.') &&
		!RESERVED.test(host) &&
		!NUMERIC_TLD.test(host) &&
		host.split('.').every((label) => LABEL.test(label))
	);
}

function publicAddress(address: string) {
	const family = isIP(address);
	if (family === 4) {
		return !nonPublic.check(address);
	}
	return family === 6 && globalV6.check(address, 'ipv6') && !nonPublic.check(address, 'ipv6');
}

async function records(
	name: string,
	type: keyof typeof DNS_TYPES,
	signal: AbortSignal,
	dns: DnsResolver
) {
	const url = new URL('https://cloudflare-dns.com/dns-query');
	url.searchParams.set('name', name);
	url.searchParams.set('type', type);
	const response = await dns.fetch(url, {
		headers: { Accept: 'application/dns-json' },
		redirect: 'manual',
		signal,
	});
	if (!response.ok) {
		return null;
	}
	const reply = await readBoundedJson(response, MAX_DNS_BYTES);
	if (!isRecord(reply) || reply.Status !== 0 || reply.TC !== false) {
		return null;
	}
	const { Answer = [] } = reply;
	if (!Array.isArray(Answer)) {
		return null;
	}
	const values: string[] = [];
	for (const record of Answer) {
		if (
			!isRecord(record) ||
			typeof record.type !== 'number' ||
			typeof record.data !== 'string'
		) {
			return null;
		}
		if (record.type === DNS_TYPES[type]) {
			values.push(record.data);
		}
	}
	return values;
}

function exchanges(domain: string, answers: string[]) {
	// RFC 5321: only a successful lookup with no MX permits implicit delivery to
	// the domain itself. A null MX ("0 .", RFC 7505) explicitly refuses mail.
	if (!answers.length) {
		return [domain];
	}
	const hosts: { host: string; priority: number }[] = [];
	for (const answer of answers) {
		const match = MX.exec(answer)?.groups;
		if (!match || match.host === '.') {
			return [];
		}
		const { priority, host } = match;
		if (publicHost(host)) {
			hosts.push({ host, priority: Number(priority) });
		}
	}
	return hosts
		.sort((a, b) => a.priority - b.priority)
		.slice(0, MAX_EXCHANGES)
		.map(({ host }) => host);
}

export async function hasMailRoute(email: string, dns: DnsResolver = globalThis): Promise<boolean> {
	const [local, domain] = email.split('@');
	if (
		local.length > 64 ||
		local.startsWith('.') ||
		local.endsWith('.') ||
		local.includes('..') ||
		!publicHost(domain)
	) {
		return false;
	}
	const signal = AbortSignal.timeout(DNS_TIMEOUT_MS);
	try {
		const mx = await records(domain, 'MX', signal, dns);
		if (!mx) {
			return false;
		}
		for (const host of exchanges(domain, mx)) {
			for (const type of ['A', 'AAAA'] as const) {
				// biome-ignore lint/performance/noAwaitInLoops: Stop at the first public address instead of querying every backup.
				const addresses = await records(host, type, signal, dns);
				if (addresses?.some(publicAddress)) {
					return true;
				}
			}
		}
	} catch {
		// A timeout or unreadable DNS response is not evidence of a mail route.
		return false;
	}
	return false;
}
