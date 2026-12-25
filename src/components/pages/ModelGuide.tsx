import { ArrowLeft, ArrowRight } from 'lucide-react';
import { AppLink, SECONDARY_LINK } from '@/components/AppLink.tsx';
import { InlineCopyTemplate } from '@/components/CopyCommand.tsx';
import { CommandBlock, RecipeGuidance, RouterSetup } from '@/components/ModelFit.tsx';
import type { ModelPage } from '@/lib/fit-catalog.ts';
import type { FitEstimate } from '@/lib/model-fit.ts';
import { DEFAULT_FIT_SETTINGS, formatGB } from '@/lib/model-fit.ts';
import { nodeLabel } from '@/lib/serving-recipes.ts';

const SECTION =
	'border-border mt-10 grid items-start gap-6 border-t pt-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.25fr)] lg:gap-14';
const HEADING = 'text-2xl font-semibold sm:text-3xl';
const LINK =
	'text-hot-orange-contrast font-medium underline underline-offset-4 hover:text-foreground';

function CalculatorLink({ selection }: { selection: string }) {
	return (
		<AppLink
			className={`${SECONDARY_LINK} mt-5 gap-2 px-5 py-3`}
			href={`/will-it-fit#${new URLSearchParams({ model: selection })}`}
		>
			Open in Will it fit? <ArrowRight aria-hidden="true" size={18} />
		</AppLink>
	);
}

function MemoryEstimate({ checkpoint, fit }: { checkpoint: string; fit: FitEstimate }) {
	const { context, sequences } = DEFAULT_FIT_SETTINGS;
	const breakdown = [
		['Model weights', fit.weights],
		['KV cache', fit.cache],
		['Reserved', fit.reserve],
		[fit.remaining < 0 ? 'Shortfall' : 'Headroom', fit.remaining],
	] as const;
	return (
		<section className={SECTION}>
			<div>
				<h2 className={HEADING}>GPU memory</h2>
				<p className="mt-4">
					With BF16 weights and {sequences} concurrent requests of up to{' '}
					{context.toLocaleString('en-US')} tokens each, vLLM needs an estimated{' '}
					{formatGB(fit.weights + fit.cache + fit.reserve)} including reserve.
				</p>
				<p className="mt-3">{fit.estimateNote}</p>
				<p className="mt-3">
					Change the context, request count, precision or engine in the calculator to size
					your workload.
				</p>
				<CalculatorLink selection={checkpoint} />
			</div>
			<div className="border-border bg-card border p-5 sm:p-7">
				<h3 className={HEADING}>
					{fit.title.gpus ? `${fit.title.gpus} × MI300X` : fit.title.label}
				</h3>
				<dl className="mt-5 grid gap-3">
					{breakdown.map(([label, value]) => (
						<div className="flex justify-between gap-3" key={label}>
							<dt>{label}</dt>
							<dd className="font-mono">{formatGB(value)}</dd>
						</div>
					))}
				</dl>
			</div>
		</section>
	);
}

function RecipeGuide({ recipe, selection }: ModelPage['recipes'][number]) {
	const { commands, engine, gpus, routerCommand } = recipe;
	const cluster = commands.length > 1;
	return (
		<section className={SECTION}>
			<div>
				<h2 className={HEADING}>
					{engine}
					{gpus ? ` · ${gpus} × MI300X` : null}
				</h2>
				<RecipeGuidance recipe={recipe} />
				<CalculatorLink selection={selection} />
			</div>
			<div className="border-border bg-card min-w-0 border px-4 pt-1 pb-4 sm:px-6 sm:pt-3 sm:pb-6">
				{commands.map((command, index) => (
					<CommandBlock
						command={command}
						id={`${engine}-start-${index}`}
						key={command}
						label={
							cluster ? `${nodeLabel(index)} · Start ${engine}` : `Start ${engine}`
						}
					/>
				))}
				{routerCommand ? <RouterSetup command={routerCommand} /> : null}
				<CommandBlock
					command={recipe.checkCommand}
					id={`${engine}-check`}
					label={cluster ? 'Check from the head node' : 'Check from another SSH session'}
				/>
			</div>
		</section>
	);
}

export default function ModelGuide({ model, modelUrl }: { model: ModelPage; modelUrl: string }) {
	const { name, checkpoint, estimate, recipes } = model;
	return (
		<article className="mx-auto max-w-7xl px-5 py-12 lg:px-8 lg:py-16">
			<InlineCopyTemplate />
			<AppLink
				className={`${LINK} inline-flex items-center gap-2`}
				href="/will-it-fit#models"
			>
				<ArrowLeft aria-hidden="true" size={18} /> All MI300X models
			</AppLink>
			<h1 className="mt-6 text-4xl font-semibold text-balance wrap-anywhere sm:text-5xl lg:text-6xl">
				{name} on <span className="text-hot-orange-contrast">AMD MI300X</span>
			</h1>
			<p className="mt-4 wrap-anywhere">
				Hugging Face:{' '}
				<a className={LINK} href={modelUrl}>
					{checkpoint}
				</a>
			</p>
			{estimate ? <MemoryEstimate checkpoint={checkpoint} fit={estimate} /> : null}
			{recipes.map(({ recipe, selection }) => (
				<RecipeGuide key={recipe.source} recipe={recipe} selection={selection} />
			))}
			<p className="border-border mt-10 border-t pt-6">
				<AppLink className={LINK} href="/quick-start">
					Open Quick Start to provision compute
				</AppLink>
				. Confirm the price before renting and release the machine to stop billing.
			</p>
		</article>
	);
}
