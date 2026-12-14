import { CONSOLE_PLACEMENTS } from '@/lib/navigation.ts';
import { trackSiteEvent } from '@/scripts/site-analytics.ts';

export function initializeConsoleLinks(doc: Document) {
	const site = doc.defaultView;
	if (!site) {
		return;
	}
	const landingVariant = doc.documentElement.hasAttribute('data-mi300x-rental')
		? 'mi300x_rental'
		: 'general';
	for (const link of doc.querySelectorAll<HTMLAnchorElement>('a[data-console-cta]')) {
		const placement = CONSOLE_PLACEMENTS.find((value) => value === link.dataset.consoleCta);
		if (!placement || link.dataset.ready) {
			continue;
		}
		const trackLaunch = () => {
			trackSiteEvent(site, {
				name: 'quick_start_console_click',
				placement,
				landing_variant: landingVariant,
			});
		};
		link.addEventListener('click', trackLaunch);
		link.addEventListener('auxclick', (event) => {
			if (event.button === 1) {
				trackLaunch();
			}
		});
		link.dataset.ready = 'true';
	}
}
