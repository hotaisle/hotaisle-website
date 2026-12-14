import type { ReactNode } from 'react';
import type { ConsolePlacement } from '@/lib/navigation.ts';

interface ConsoleLinkProps {
	children: ReactNode;
	className: string;
	placement: ConsolePlacement;
}

export function ConsoleLink({ children, className, placement }: ConsoleLinkProps) {
	return (
		<a
			className={className}
			data-console-cta={placement}
			data-mobile-nav-close={placement === 'mobile_menu' || undefined}
			href="https://console.hotaisle.app"
			rel="noopener"
			target="_blank"
		>
			{children}
			<span className="sr-only"> (opens in a new tab)</span>
		</a>
	);
}
