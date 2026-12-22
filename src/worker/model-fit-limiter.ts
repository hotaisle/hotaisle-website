import { MODEL_EMAIL_PATH } from '@/lib/fit-models.ts';

const WINDOW_MS = 60_000;
const LIMITS = { email: 3, lookup: 20 } as const;

interface LimitStorage {
	deleteAll: () => Promise<void>;
	getAlarm: () => Promise<number | null>;
	kv: {
		get: (key: string) => number[] | undefined;
		put: (key: string, value: number[]) => void;
	};
	setAlarm: (time: number) => Promise<void>;
}

// One SQLite-backed Durable Object per hashed IP or recipient, shared by all regions.
export class ModelFitLimiter {
	private readonly storage: LimitStorage;

	constructor({ storage }: { storage: LimitStorage }) {
		this.storage = storage;
	}

	async fetch(request: Request): Promise<Response> {
		const action = new URL(request.url).pathname === MODEL_EMAIL_PATH ? 'email' : 'lookup';
		const now = Date.now();
		// Synchronous KV keeps the read, admission check and write in one turn.
		const attempts =
			this.storage.kv.get(action)?.filter((time) => time > now - WINDOW_MS) ?? [];
		if (attempts.length >= LIMITS[action]) {
			return new Response(null, { status: 429 });
		}
		attempts.push(now);
		this.storage.kv.put(action, attempts);
		await this.storage.setAlarm(now + WINDOW_MS);
		return new Response(null, { status: 204 });
	}

	async alarm(): Promise<void> {
		// A newer request may have rescheduled cleanup before an alarm retry.
		if ((await this.storage.getAlarm()) === null) {
			await this.storage.deleteAll();
		}
	}
}
