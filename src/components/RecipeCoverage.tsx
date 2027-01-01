import type { coverage } from '../../scripts/recipe_history_site.ts';

const SERIES = [
	['standard', 'Passed multiple runs · Standard recipe', 'bg-[#62ade4]'],
	['experimental', 'Passed multiple runs · Experimental setup', 'bg-[#e391a7]'],
	['historical', 'Passed multiple runs · Earlier build', 'bg-[#e0b36b]'],
	['single', 'Passed one run', 'bg-[#a4bb69]'],
	['remaining', 'No successful run', 'bg-[#bb9bdd]'],
] as const;

const REASONS = [
	['access', 'Checkpoint access required'],
	['missing', 'Repository not found'],
	['multiNode', 'Requires multiple servers'],
	['unsupported', 'Unsupported by the selected engine'],
	['failed', 'Test failed'],
	['untested', 'Not yet tested'],
] as const;

const percent = new Intl.NumberFormat('en-US', { style: 'percent' });

export function RecipeCoverage({ counts }: { counts: typeof coverage }) {
	const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
	if (!total) {
		return null;
	}
	const reasons = REASONS.filter(([id]) => counts[id]);
	const remaining = reasons.reduce((sum, [id]) => sum + counts[id], 0);
	const groups = SERIES.flatMap(([id, label, color]) => {
		const count = id === 'remaining' ? remaining : counts[id];
		if (!count) {
			return [];
		}
		const share = count / total;
		return [{ id, label, color, count, share: share < 0.005 ? '<1%' : percent.format(share) }];
	});
	const passed = total - remaining;
	return (
		<figure className="bg-muted mt-6 rounded-lg px-5 py-5 font-sans sm:px-7 sm:py-6">
			<figcaption className="text-base font-semibold">
				<span className="text-hot-orange-contrast">{percent.format(passed / total)}</span>{' '}
				of {total} recipe configurations passed on MI300X
			</figcaption>
			<div aria-hidden="true" className="mt-4 flex h-9 gap-0.5 overflow-hidden rounded-md">
				{groups.map(({ id, color, count, share }) => (
					<div
						className={`@container grid min-w-0 place-items-center rounded-sm ${color}`}
						key={id}
						style={{ flex: count }}
					>
						<span className="hidden text-sm font-semibold text-zinc-950 @[3rem]:inline">
							{share}
						</span>
					</div>
				))}
			</div>
			<dl className="mt-4 grid gap-2 text-sm sm:text-base">
				{groups.map(({ id, label, color, count, share }) => (
					<div className="flex items-baseline justify-between gap-3" key={id}>
						<dt className="flex items-baseline gap-2.5">
							<span
								aria-hidden="true"
								className={`size-3 shrink-0 rounded-full ${color}`}
							/>
							{label}
						</dt>
						<dd className="text-muted-foreground shrink-0 tabular-nums">
							{count} · {share}
						</dd>
					</div>
				))}
			</dl>
			{remaining > 0 && (
				<dl className="text-muted-foreground mt-2 ml-5.5 grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
					{reasons.map(([id, label]) => (
						<div className="flex justify-between gap-3" key={id}>
							<dt>{label}</dt>
							<dd className="tabular-nums">{counts[id]}</dd>
						</div>
					))}
				</dl>
			)}
		</figure>
	);
}
