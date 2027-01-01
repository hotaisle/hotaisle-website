const PAGE_BUTTON =
	'border-border hover:bg-muted min-h-11 cursor-pointer border px-3 text-sm font-medium disabled:cursor-default disabled:opacity-40';
const TAB =
	'text-muted-foreground hover:text-foreground aria-selected:text-hot-orange-contrast relative min-h-12 cursor-pointer px-4 font-semibold aria-selected:after:absolute aria-selected:after:inset-x-0 aria-selected:after:bottom-0 aria-selected:after:border-b-2';

export function RecipeTabs() {
	return (
		<div aria-label="Recipe details" className="mt-4 flex" hidden id="fit-tabs" role="tablist">
			<button
				aria-selected="true"
				className={TAB}
				id="fit-overview-tab"
				role="tab"
				type="button"
			>
				Overview
			</button>
			<button
				aria-selected="false"
				className={TAB}
				id="fit-history-tab"
				role="tab"
				tabIndex={-1}
				type="button"
			>
				History
			</button>
		</div>
	);
}

export function RecipeHistory() {
	return (
		<div
			aria-labelledby="fit-history-tab"
			className="bg-card border-border @container border p-5 text-sm wrap-anywhere sm:p-7"
			hidden
			id="fit-history"
			role="tabpanel"
		>
			<h2 className="font-display text-2xl font-semibold">Performance and recipe history</h2>
			<p className="mt-2 font-medium" id="fit-history-model" />
			<small
				className="text-muted-foreground mt-1 block text-sm empty:hidden"
				id="fit-history-revision"
			/>
			<p className="mt-4 empty:hidden" id="fit-history-status" role="status" />
			<button className={`${PAGE_BUTTON} mt-3`} hidden id="fit-history-retry" type="button">
				Retry loading history
			</button>
			<div className="mt-4">
				<div
					className="border-hot-orange mb-4 space-y-2 border-s-2 ps-4 leading-relaxed text-pretty empty:hidden"
					id="fit-history-recipe"
				/>
				<div className="text-pretty empty:hidden" id="fit-history-comparisons" />
				<details hidden id="fit-history-configurations">
					<summary>Launch settings by configuration</summary>
					<dl className="divide-border divide-y pb-3" />
				</details>
				<div
					className="my-4 flex flex-wrap items-center justify-between gap-3"
					hidden
					id="fit-history-controls"
				>
					<select
						aria-label="Filter recipe history"
						className="bg-background border-border min-h-11 max-w-full border px-2 dark:scheme-dark"
						id="fit-history-filter"
					/>
					<div className="flex flex-wrap items-center gap-2">
						<output className="me-1 tabular-nums" id="fit-history-range" />
						<button className={PAGE_BUTTON} id="fit-history-newer" type="button">
							Newer
						</button>
						<button className={PAGE_BUTTON} id="fit-history-older" type="button">
							Older
						</button>
					</div>
				</div>
				<section hidden id="fit-history-performance">
					<h3 className="border-border border-t pt-4 text-lg font-semibold">
						Performance by run
					</h3>
					<div className="mt-3 space-y-6 pb-4" id="fit-history-trends" />
				</section>
				<div
					className="peer border-border border-t pt-4 empty:hidden"
					id="fit-history-failures"
				/>
				<ol
					aria-label="Recipe changes and tests, newest first"
					className="border-border pb-2 peer-empty:border-t empty:hidden"
					id="fit-history-rows"
				/>
			</div>
			<details className="-mb-3" hidden id="fit-history-notes">
				<summary>How to read the measurements</summary>
				<p className="text-muted-foreground pb-3 leading-relaxed" id="fit-history-method" />
			</details>
		</div>
	);
}
