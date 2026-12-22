import { ArrowRight, Cpu, LaptopMinimal, LockKeyhole } from 'lucide-react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { escapeHtml } from '@/lib/escape-html.ts';
import { FIT_MODELS } from '@/lib/fit-models.ts';
import { RECIPES } from '@/lib/inference-recipes.ts';
import { DEFAULT_FIT_SETTINGS, estimateFit, formatGB } from '@/lib/model-fit.ts';

const MEMORY_SEGMENTS = [
	['weights', 'Model weights', 'hot-orange-contrast'],
	['cache', 'KV cache', 'accent-foreground'],
	['reserve', 'Reserved', 'muted-foreground'],
	['remaining', 'Headroom', 'muted'],
] as const;

function memoryDiagram() {
	const [model] = FIT_MODELS;
	const name = RECIPES.find((recipe) => recipe.model === model.id)?.name ?? model.id;
	const estimate = estimateFit(model, DEFAULT_FIT_SETTINGS);
	const { capacity, remaining } = estimate;
	if (remaining < 0) {
		throw new Error('The default model exceeds the capacity of the social preview chart.');
	}
	const segments = MEMORY_SEGMENTS.map(([key, label, color]) => ({
		label,
		amount: estimate[key],
		style: `background:var(--${color})`,
	}));
	return `<figure class="memory">
		<figcaption>${escapeHtml(name)} · ${DEFAULT_FIT_SETTINGS.precision.toUpperCase()}
			<span>${formatGB(capacity - remaining)} of ${capacity} GB</span>
		</figcaption>
		<div class="bar">${segments.map(({ amount, style }) => `<span style="${style};flex:${amount}"></span>`).join('')}</div>
		<dl>${segments
			.map(
				({ label, amount, style }) => `<div>
					<dt><span style="${style}"></span>${label}</dt>
					<dd>${formatGB(amount)}</dd>
				</div>`
			)
			.join('')}</dl>
	</figure>`;
}

function icon(component: typeof Cpu) {
	return renderToStaticMarkup(createElement(component, { size: 58, strokeWidth: 1.6 }));
}

function isolationDiagram() {
	return `<figure class="network">
		<div class="terminal">${icon(LaptopMinimal)}Your terminal</div>
		<div class="connection">SSH${icon(ArrowRight)}</div>
		<div class="vm">
			<div class="machine">${icon(Cpu)}MI300X VM</div>
			<div class="container">${icon(LockKeyhole)}vLLM container<span>No external network</span></div>
		</div>
	</figure>`;
}

export const SOCIAL_DIAGRAMS = { memory: memoryDiagram, isolation: isolationDiagram };

export const DIAGRAM_STYLES = `
	.illustrated header { height: 72px; }
	.illustrated h1 { margin: 20px 0 10px; font-size: 72px; }
	.illustrated p { max-width: none; }
	figure { margin: auto 0; font: 600 30px/1.2 var(--font-display); }
	.illustrated footer { margin-top: 0; }
	figcaption, .bar, .network, .vm { display: flex; align-items: center; }
	figcaption { justify-content: space-between; }
	figcaption span, dd { font: 400 28px/1.25 var(--font-mono); }
	.bar { height: 50px; margin: 16px 0 20px; align-items: stretch; }
	.bar span:last-child, dl div:last-child dt span { box-shadow: inset 0 0 0 2px var(--border); }
	dl { margin: 0; display: grid; grid-template-columns: repeat(4, 1fr); }
	dt { font: 400 24px/1.3 var(--font-sans); }
	dt span { display: inline-block; width: 18px; height: 18px; margin-right: 12px; }
	dd { margin: 6px 0 0 30px; }
	.network { gap: 24px; text-align: center; }
	.network svg { margin: 0 auto 12px; display: block; }
	.terminal { width: 230px; }
	.connection { color: var(--hot-orange-contrast); font: 400 25px/1.2 var(--font-mono); }
	.connection svg { width: 90px; height: 48px; margin: 0 auto; transform: scaleX(1.6); }
	.vm { flex: 1; padding: 18px; background: var(--card); border: 2px solid var(--foreground); }
	.machine { flex: 1; }
	.container { width: 56%; padding: 18px; color: var(--accent-foreground); background: var(--accent);
		border: 2px solid currentColor; }
	.container svg { width: 44px; height: 44px; }
	.container span { display: block; margin-top: 5px; font: 400 24px/1.3 var(--font-sans); }
`;
