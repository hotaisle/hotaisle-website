import type { FitEvent } from '@/lib/fit-analytics.ts';
import type { ContactPlacement, InvestorIntent } from '@/lib/inquiry.ts';
import type { ConsolePlacement } from '@/lib/navigation.ts';

const GA4_STREAM = 'G-WK50QJ22FB';

type AnalyticsWindow = Window & {
	dataLayer?: unknown[];
	gtag?: (command: 'event', name: SiteEvent['name'], metadata: Record<string, string>) => void;
};

type SiteEvent =
	| FitEvent
	| { name: 'contact_submit_click' | 'contact_inquiry_submit'; placement: ContactPlacement }
	| {
			name: 'investor_cta_click' | 'investor_email_click' | 'investor_inquiry_submit';
			placement: 'hero' | 'inquiry';
			investor_intent: InvestorIntent;
	  }
	| {
			name: 'quick_start_console_click';
			placement: ConsolePlacement;
			landing_variant: 'mi300x_rental' | 'general';
	  };

// Use the existing tag and consent settings. Only send the fixed categories above.
export function trackSiteEvent(site: AnalyticsWindow, { name, ...metadata }: SiteEvent) {
	const params = { send_to: GA4_STREAM, ...metadata };
	try {
		if (site.gtag) {
			site.gtag('event', name, params);
			return;
		}
		if (!site.dataLayer) {
			return;
		}
		function queueCommand(..._command: unknown[]) {
			// biome-ignore lint/complexity/noArguments: Google Tag Manager reads the Arguments object for gtag commands.
			site.dataLayer?.push(arguments);
		}
		queueCommand('event', name, params);
	} catch {
		// A disabled analytics tag must never interrupt navigation or a contact request.
	}
}
