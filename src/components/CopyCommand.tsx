import { Check, Clipboard, X } from 'lucide-react';

export function InlineCopyTemplate() {
	return (
		<template id="inline-command-copy">
			<span className="relative -my-1 -me-1 inline-flex align-middle select-none">
				<button
					aria-label="Copy command"
					className="group peer text-muted-foreground hover:text-foreground focus-visible:outline-hot-orange-contrast data-[copy-status=success]:text-success data-[copy-status=error]:text-destructive inline-flex size-6 items-center justify-center rounded focus-visible:outline-2"
					data-copy-command-button
					type="button"
				>
					<Clipboard
						aria-hidden="true"
						className="size-3.5 group-data-copy-status:hidden"
					/>
					<Check
						aria-hidden="true"
						className="hidden size-4 group-data-[copy-status=success]:block"
					/>
					<X
						aria-hidden="true"
						className="hidden size-4 group-data-[copy-status=error]:block"
					/>
				</button>
				<span
					className="bg-foreground text-background pointer-events-none absolute right-0 bottom-full rounded px-2 py-1 font-sans text-xs whitespace-nowrap opacity-0 peer-data-copy-status:opacity-100"
					data-copy-feedback
					role="status"
				/>
			</span>
		</template>
	);
}

export default function CopyCommand({ command }: { command: string }) {
	return (
		<div className="flex flex-col items-center justify-between gap-4 rounded-lg border border-neutral-300 bg-white p-6 font-mono text-sm text-neutral-900 md:flex-row md:text-base dark:border-neutral-800 dark:bg-black dark:text-neutral-300">
			<code className="min-w-0 wrap-anywhere whitespace-pre-wrap text-emerald-700 dark:text-green-400">
				{command}
			</code>
			<button
				className="data-[copy-status=success]:bg-success data-[copy-status=success]:text-success-foreground shrink-0 cursor-pointer rounded bg-neutral-800 px-4 py-2 text-xs font-bold tracking-wider whitespace-nowrap text-white uppercase transition-colors hover:bg-neutral-700"
				data-copy-command-button
				data-copy-command-text={command}
				data-copy-default-label="Copy"
				type="button"
			>
				Copy
			</button>
		</div>
	);
}
