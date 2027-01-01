import '@/styles/model-directory.css';
import { FitBadges } from '@/components/FitBadges.tsx';
import { RecipeCoverage } from '@/components/RecipeCoverage.tsx';
import type { groupDirectory, ModelChoice, ModelDirectoryEntry } from '@/lib/fit-directory.ts';
import type { coverage as recipeCoverage } from '../../scripts/recipe_history_site.ts';

const MODEL_GRID = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,21rem),1fr))] gap-4';
const DIRECTORY_FIELD =
	'border-muted-foreground bg-background focus-visible:outline-hot-orange-contrast mt-2 min-h-12 w-full border px-3 font-sans text-base focus-visible:outline-2 focus-visible:outline-offset-2 dark:scheme-dark';
const RELEASE_DATE = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });

interface ModelLinksProps {
	entries: readonly ModelDirectoryEntry[];
	recent?: boolean;
}

function GuideChoice({ choice, href }: { choice: ModelChoice; href?: string }) {
	const { id, detail, repository, testedAt, testedVersion, tools } = choice;
	const content = (
		<>
			<span>
				{detail}
				<FitBadges tools={tools} />
			</span>
			<FitBadges testedAt={testedAt} testedVersion={testedVersion} />
		</>
	);
	return href ? (
		<a data-model-choice={id} data-repository={repository} href={href}>
			{content}
		</a>
	) : (
		<div data-model-choice={id} data-repository={repository}>
			{content}
		</div>
	);
}

function ModelLinks({ entries, recent = false }: ModelLinksProps) {
	return (
		<ul className={MODEL_GRID}>
			{entries.map(({ checkpoint, name, url, choices, released }) => (
				<li className="fit-guide" data-checkpoint={checkpoint} key={url}>
					<a data-guide={choices.length > 1 ? url : undefined} href={url}>
						<h4>{name}</h4>
						<small>
							<span>{checkpoint.slice(0, checkpoint.indexOf('/'))}</span>
							{recent && released ? (
								<time dateTime={released}>
									{RELEASE_DATE.format(new Date(released))}
								</time>
							) : null}
						</small>
						{choices.length === 1 && <GuideChoice choice={choices[0]} />}
					</a>
					{choices.length > 1 &&
						choices.map((choice, index) => (
							<GuideChoice
								choice={choice}
								href={index === 0 ? url : `${url}?model=${choice.id}`}
								key={choice.id}
							/>
						))}
				</li>
			))}
		</ul>
	);
}

export function ModelDirectory({
	entries,
	families,
	coverage,
}: ReturnType<typeof groupDirectory> & { coverage?: typeof recipeCoverage }) {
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
						Browse {entries.length} models and adapters.
					</p>
				</div>
				<search aria-labelledby="models" inert>
					<div className="flex flex-wrap items-end gap-4">
						<div className="min-w-0 flex-[1_1_18rem]">
							<label className="font-medium" htmlFor="model-directory-search">
								Search models, recipes and adapters
							</label>
							<input
								autoCapitalize="none"
								autoCorrect="off"
								className={DIRECTORY_FIELD}
								id="model-directory-search"
								placeholder="Try “tested” or “tool calling”"
								spellCheck={false}
								type="search"
							/>
						</div>
						<div className="grow">
							<label className="font-medium" htmlFor="model-directory-sort">
								Sort by
							</label>
							<select className={DIRECTORY_FIELD} id="model-directory-sort">
								<option value="family">Model family</option>
								<option value="tested">Tested first</option>
							</select>
						</div>
					</div>
				</search>
			</div>
			{coverage ? <RecipeCoverage counts={coverage} /> : null}
			{featured.length > 0 ? (
				<section className="mt-8" data-recent-models>
					<h3 className="mb-4 text-2xl font-semibold">Recent releases</h3>
					<ModelLinks entries={featured} recent />
				</section>
			) : null}
			<section aria-labelledby="model-families" className="mt-6">
				<div className="mb-2 flex min-h-12 flex-wrap items-center justify-between gap-x-4">
					<h3 className="text-2xl font-semibold" id="model-families">
						<output htmlFor="model-directory-search model-directory-sort">
							Browse by family
						</output>
					</h3>
					<button
						className="text-hot-orange-contrast hover:text-foreground min-h-12 font-medium underline underline-offset-4"
						hidden
						type="button"
					>
						Clear search
					</button>
				</div>
				<ul className={MODEL_GRID} data-sorted-models hidden />
				<div
					className="grid items-start gap-x-8 sm:grid-cols-2 lg:grid-cols-3"
					data-model-families
				>
					{families.map(([family, models]) => (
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
