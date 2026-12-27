import type { ModelDirectoryEntry } from '@/lib/fit-directory.ts';

const BY_NAME = new Intl.Collator('en', { numeric: true });
const RELEASE_DATE = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
const MODEL_PREFIX = /^(?:NVIDIA-|vllm-)/u;
const GENERATION = /^(?:Qwen|LFM|Hy|Ling-|Llama-|GLM-|Kimi-K|MiniMax-[HM]|DeepSeek-[RV])\d+/u;
const COMPOUND_NAME =
	/^(?:DeepSeek-OCR|Qwen-Image|K2-Horizon|gpt-oss|stable-diffusion|stable-audio)/u;
const NAME_SEPARATOR = /[.-]/u;
const FAMILY_LABELS: Record<string, string> = {
	FastPAN2: 'PAN2',
	gemma: 'Gemma',
	granite: 'Granite',
	HunyuanOCR: 'Hunyuan',
	jina: 'Jina',
	translategemma: 'TranslateGemma',
};

function modelFamily({ checkpoint }: ModelDirectoryEntry) {
	// Group by the model, not the publisher of a quantized checkpoint. A generation
	// includes minor releases and specializations like Qwen3.8 and Qwen3Guard.
	const [, model] = checkpoint.split('/');
	const name = model.replace(MODEL_PREFIX, '');
	const family =
		GENERATION.exec(name)?.[0] ??
		COMPOUND_NAME.exec(name)?.[0] ??
		name.split(NAME_SEPARATOR, 1)[0];
	return FAMILY_LABELS[family] ?? family;
}

function modelFamilies(entries: readonly ModelDirectoryEntry[]) {
	const groups = Map.groupBy(entries, modelFamily);
	for (const models of groups.values()) {
		models.sort(
			(a, b) => BY_NAME.compare(a.name, b.name) || BY_NAME.compare(a.checkpoint, b.checkpoint)
		);
	}
	return Array.from(groups).sort(([a], [b]) => BY_NAME.compare(a, b));
}

interface DirectoryProps {
	entries: readonly ModelDirectoryEntry[];
}

function ModelLinks({ entries, recent = false }: DirectoryProps & { recent?: boolean }) {
	return (
		<ul className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
			{entries.map(({ checkpoint, name, url, choices, released }) => (
				<li data-checkpoint={checkpoint} key={url}>
					<a
						className="text-hot-orange-contrast hover:text-foreground block min-h-12 py-2 font-medium wrap-anywhere"
						href={url}
					>
						<span className="underline underline-offset-4">{name}</span>
						<small className="text-muted-foreground block font-sans text-sm">
							{checkpoint.slice(0, checkpoint.indexOf('/'))}
							{choices.map(({ id, detail, tested }) => (
								<span className="ms-1 inline-block" data-model-choice={id} key={id}>
									· {detail}
									{!!tested && (
										<>
											{' '}
											<strong className="fit-tested">Tested</strong>
										</>
									)}
								</span>
							))}
							{recent && released ? (
								<>
									{' · '}
									<time dateTime={released}>
										{RELEASE_DATE.format(new Date(released))}
									</time>
								</>
							) : null}
						</small>
					</a>
				</li>
			))}
		</ul>
	);
}

export function ModelDirectory({ entries }: DirectoryProps) {
	const featured = entries.filter((entry) => entry.featured);
	return (
		<nav
			aria-labelledby="models"
			className="mx-auto max-w-7xl px-5 pb-12 lg:px-8 lg:pb-16"
			data-model-directory
		>
			<div className="border-border grid items-end gap-5 border-t pt-10 md:grid-cols-2 md:gap-8">
				<div>
					<h2 className="scroll-mt-24 text-3xl font-semibold sm:text-4xl" id="models">
						MI300X model guides
					</h2>
					<p className="text-muted-foreground mt-3 font-sans">
						Browse {entries.length} guides and recipes.
					</p>
				</div>
				<search aria-labelledby="models" hidden>
					<label className="font-medium" htmlFor="model-directory-search">
						Search guides and recipes
					</label>
					<input
						autoCapitalize="none"
						autoCorrect="off"
						className="border-muted-foreground bg-background focus-visible:outline-hot-orange-contrast mt-2 min-h-12 w-full border px-3 font-sans text-base focus-visible:outline-2 focus-visible:outline-offset-2 dark:scheme-dark"
						id="model-directory-search"
						placeholder="Model, publisher, engine or “tested”"
						spellCheck={false}
						type="search"
					/>
				</search>
			</div>
			{featured.length > 0 ? (
				<section className="mt-8" data-recent-models>
					<h3 className="mb-2 text-2xl font-semibold">Recent releases</h3>
					<ModelLinks entries={featured} recent />
				</section>
			) : null}
			<section aria-labelledby="model-families" className="mt-6">
				<div className="mb-2 flex min-h-12 flex-wrap items-center justify-between gap-x-4">
					<h3 className="text-2xl font-semibold" id="model-families">
						<output htmlFor="model-directory-search">Browse by family</output>
					</h3>
					<button
						className="text-hot-orange-contrast hover:text-foreground min-h-12 font-medium underline underline-offset-4"
						hidden
						type="button"
					>
						Clear search
					</button>
				</div>
				<div className="grid items-start gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
					{modelFamilies(entries).map(([family, models]) => (
						<details
							className="border-border border-t open:col-span-full open:pb-3"
							key={family}
						>
							<summary className="hover:text-hot-orange-contrast min-h-12 cursor-pointer py-3 font-medium">
								<span>{family}</span>{' '}
								<small className="text-muted-foreground text-sm tabular-nums">
									({models.length})
								</small>
							</summary>
							<ModelLinks entries={models} />
						</details>
					))}
				</div>
			</section>
		</nav>
	);
}
