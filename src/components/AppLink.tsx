import type * as React from 'react';
import { toCanonicalDocumentHref } from '@/lib/canonical-href.ts';

export const SECONDARY_LINK =
	'border-muted-foreground bg-secondary text-secondary-foreground hover:border-foreground hover:bg-foreground/10 focus-visible:outline-ring active:bg-foreground/15 inline-flex min-h-12 items-center border font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-4';

interface AppLinkProps extends Omit<React.ComponentProps<'a'>, 'href'> {
	children: React.ReactNode;
	href: string;
}

export function AppLink({ children, href, ...props }: AppLinkProps) {
	const canonicalHref = toCanonicalDocumentHref(href);

	return (
		<a data-astro-prefetch="" href={canonicalHref} {...props}>
			{children}
		</a>
	);
}
