import { escapeHtml } from '@/lib/escape-html.ts';
import {
	cloudInitStart,
	cloudInitUsage,
	FIT_ORIGIN,
	modelCloudInitPath,
	supportsCloudInit,
} from '@/lib/fit-cloud-init.ts';
import type { ParameterModel } from '@/lib/fit-models.ts';
import { demoLink } from '@/lib/inference-recipes.ts';
import { inlineCode, plainText } from '@/lib/inline-code.ts';
import type { FitSettings } from '@/lib/model-fit.ts';
import { estimateFit, formatGB } from '@/lib/model-fit.ts';
import type { InquiryMessage } from '@/worker/inquiry.ts';

const CONTACT = 'hello@hotaisle.ai';
const QUICK_START = `${FIT_ORIGIN}/quick-start`;
const CALCULATOR = `${FIT_ORIGIN}/will-it-fit`;
const HEADING_STYLE = 'margin:28px 0 8px;font-size:20px;line-height:1.3';
const CLOUD_INIT_HEADING = 'Or use cloud-init';
const CHECK_HEADING = 'Check the server';

export interface SetupMessage extends InquiryMessage {
	cc: string;
	html: string;
}

function link(url: string, label: string) {
	return `<a href="${escapeHtml(url)}" style="color:#92411d;text-decoration:underline">${escapeHtml(label)}</a>`;
}

function footer(calculator: string) {
	return `You received this one-time email because someone entered your address at ${calculator}. We won’t send follow-up emails or add you to any mailing lists. If it wasn’t you, ignore this email.`;
}

function instruction(text: string) {
	return inlineCode(
		escapeHtml(text),
		(command) =>
			`<code style="font-family:monospace;font-size:0.94em;font-weight:600;color:#191918;background:#efeee9;border:1px solid #d8d8d3;border-radius:4px;padding:1px 4px;overflow-wrap:anywhere">${command}</code>`
	).join('');
}

function commandBlock(command: string) {
	return `<pre style="margin:12px 0;padding:16px;background:#f5f5f1;border:1px solid #d8d8d3;white-space:pre-wrap;word-wrap:break-word;overflow-wrap:anywhere;font-size:14px;line-height:1.5"><code>${escapeHtml(command)}</code></pre>`;
}

export function setupMessage(
	to: string,
	model: ParameterModel,
	settings: FitSettings
): SetupMessage | null {
	const fit = estimateFit(model, settings);
	if (!fit.command) {
		return null;
	}
	const demo = demoLink(model.id);
	const demoUrl = `${FIT_ORIGIN}${demo.path}`;
	const sshHeading = `Run ${fit.engineName} over SSH`;
	const cloudInit = supportsCloudInit(fit.gpus)
		? {
				url: `${FIT_ORIGIN}${modelCloudInitPath(model, settings)}`,
				usage: cloudInitUsage(),
				start: cloudInitStart(model.gated),
			}
		: null;
	const configuration = `${settings.precision.toUpperCase()} weights · ${settings.context} tokens per request · ${settings.sequences} concurrent requests`;
	const machine = `${fit.gpus} × AMD Instinct MI300X · ${fit.rate}`;
	const memory = `${fit.capacity} GB total · ${formatGB(fit.weights)} weights · ${formatGB(fit.cache)} KV cache · ${formatGB(fit.reserve)} reserved · ${formatGB(fit.remaining)} headroom`;
	const instructions = [fit.instructions];
	if (model.gated) {
		instructions.push(
			'Request access on Hugging Face and sign in on the machine with `hf auth login`.'
		);
	}
	if (fit.launchNote) {
		instructions.push(fit.launchNote);
	}
	const start = 'Start the server on the machine’s loopback interface.';
	const check = `When ${fit.engineName} is ready, check the model from another shell on the same machine.`;
	const release = `Release the machine in the console to end billing. Stopping ${fit.engineName} alone leaves the rental active.`;
	const subject = `Your Hot Aisle MI300X configuration and ${fit.engineName} commands`;
	return {
		from: 'support@hotaisle.app',
		cc: CONTACT,
		replyTo: CONTACT,
		to,
		subject,
		text: [
			'Your inference setup from the Hot Aisle memory calculator',
			'',
			model.id,
			configuration,
			`${machine} · ${fit.terms}`,
			memory,
			fit.estimateNote,
			'',
			sshHeading,
			`Launch the machine at ${QUICK_START} and connect over SSH.`,
			...instructions.map(plainText),
			'',
			start,
			fit.command,
			'',
			...(cloudInit
				? [
						CLOUD_INIT_HEADING,
						`Cloud-init YAML for this configuration: ${cloudInit.url}`,
						cloudInit.usage,
						plainText(cloudInit.start),
						'',
					]
				: []),
			CHECK_HEADING,
			check,
			fit.checkCommand,
			'',
			release,
			`${demo.label} at ${demoUrl}`,
			'',
			footer(CALCULATOR),
		].join('\n'),
		html: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;background:#f8f8f6;color:#191918;font:16px/1.5 Arial,sans-serif">
<div style="max-width:620px;margin:0 auto;padding:24px;background:#fff;border-top:4px solid #ac5027;overflow-wrap:anywhere">
	<h1 style="margin:0 0 8px;font-size:26px;line-height:1.25">Your Hot Aisle MI300X setup</h1>
	<p style="margin:0 0 20px">${link(`https://huggingface.co/${model.id}`, model.id)}</p>
	<p style="margin:0"><strong>${escapeHtml(machine)}</strong><br>${escapeHtml(fit.terms)}<br>${escapeHtml(configuration)}</p>
	<h2 style="${HEADING_STYLE}">Memory estimate</h2>
	<p style="margin:0">${escapeHtml(memory)}</p>
	<p style="margin:8px 0;color:#575752">${escapeHtml(fit.estimateNote)}</p>
	<h2 style="${HEADING_STYLE}">${escapeHtml(sshHeading)}</h2>
	<p style="margin:0">${link(QUICK_START, 'Launch the machine')} and connect over SSH.</p>
	${instructions.map((note) => `<p style="margin:8px 0">${instruction(note)}</p>`).join('')}
	<p>${escapeHtml(start)}</p>
	${commandBlock(fit.command)}
	${
		cloudInit
			? `<h2 style="${HEADING_STYLE}">${CLOUD_INIT_HEADING}</h2>
	<p style="margin:0">${link(cloudInit.url, 'Download cloud-init YAML')}</p>
	<p style="margin:8px 0">${escapeHtml(cloudInit.usage)}</p>
	<p style="margin:8px 0">${instruction(cloudInit.start)}</p>`
			: ''
	}
	<h2 style="${HEADING_STYLE}">${CHECK_HEADING}</h2>
	<p style="margin:0">${escapeHtml(check)}</p>
	${commandBlock(fit.checkCommand)}
	<p>${escapeHtml(release)}</p>
	<p>${link(demoUrl, demo.label)}</p>
	<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #d8d8d3;color:#575752;font-size:14px">${footer(link(CALCULATOR, CALCULATOR))}</p>
</div>
</body>
</html>`,
	};
}
