const CONTENTS_LINK_SELECTOR = '.policy-contents a';
const HEADING_SELECTOR = ':is(h2, h3)[id]';
const HEADING_LINK_CLASS = 'policy-heading-link';
const COPY_STATUS_HOLD_MS = 2500;
const COPY_STATUS_FADE_MS = 240;
const COPY_STATUS_REDUCED_FADE_MS = 120;

const headingHash = (heading: HTMLElement): string => `#${encodeURIComponent(heading.id)}`;

function addHeadingLinks(headings: readonly HTMLElement[], doc: Document): void {
	for (const heading of headings) {
		const link = doc.createElement('a');
		link.className = HEADING_LINK_CLASS;
		link.href = headingHash(heading);
		const marker = doc.createElement('span');
		marker.className = 'policy-heading-marker';
		marker.setAttribute('aria-hidden', 'true');
		marker.textContent = '#';
		link.title = 'Copy URL to clipboard';
		heading.tabIndex = -1;
		link.append(marker, ...heading.childNodes);
		heading.append(link);
	}
}

function enableHeadingLinkCopy(
	body: HTMLElement,
	status: HTMLElement,
	view: Window,
	signal: AbortSignal
): void {
	let fade: Animation | undefined;
	let previousMessage = '';
	body.addEventListener(
		'click',
		async (event) => {
			if (
				event.defaultPrevented ||
				event.metaKey ||
				event.ctrlKey ||
				event.shiftKey ||
				event.altKey
			) {
				return;
			}
			const link =
				event.target instanceof Element
					? event.target.closest<HTMLAnchorElement>(`a.${HEADING_LINK_CLASS}`)
					: null;
			if (!link) {
				return;
			}

			// Copy in place; keep modified clicks and the link's context menu native.
			event.preventDefault();
			let result: 'success' | 'error';
			try {
				await view.navigator.clipboard.writeText(link.href);
				result = 'success';
			} catch {
				result = 'error';
			}
			if (signal.aborted) {
				return;
			}
			fade?.cancel();
			status.dataset.copyStatus = result;
			const message =
				result === 'success'
					? 'Copied URL to clipboard'
					: 'Couldn’t copy. Use “Copy link” from the link menu.';
			// VoiceOver may skip identical consecutive announcements.
			const announcement = message === previousMessage ? `${message}\u00a0` : message;
			status.textContent = announcement;
			previousMessage = announcement;
			const animation = status.animate([{ opacity: 1 }, { opacity: 0 }], {
				delay: COPY_STATUS_HOLD_MS,
				duration: view.matchMedia('(prefers-reduced-motion: reduce)').matches
					? COPY_STATUS_REDUCED_FADE_MS
					: COPY_STATUS_FADE_MS,
				fill: 'forwards',
			});
			fade = animation;
			try {
				await animation.finished;
			} catch {
				// A subsequent copy or page teardown canceled this fade.
				return;
			}
			status.textContent = '';
			delete status.dataset.copyStatus;
			animation.cancel();
			fade = undefined;
		},
		{ signal }
	);
	signal.addEventListener('abort', () => fade?.cancel(), { once: true });
}

function revealCurrentLink(link: HTMLAnchorElement, scroller: HTMLElement): void {
	if (!scroller.clientHeight || scroller.contains(scroller.ownerDocument.activeElement)) {
		return;
	}
	const bounds = scroller.getBoundingClientRect();
	const active = link.getBoundingClientRect();
	if (active.top < bounds.top) {
		scroller.scrollTop += active.top - bounds.top;
	} else if (active.bottom > bounds.bottom) {
		scroller.scrollTop += active.bottom - bounds.bottom;
	}
}

function initializePolicyContents(doc: Document): void {
	const body = doc.querySelector<HTMLElement>('.policy-document');
	const sidebar = doc.querySelector<HTMLElement>('.policy-sidebar');
	const view = doc.defaultView;
	if (!(body && sidebar && view)) {
		return;
	}

	const headings = Array.from(body.querySelectorAll<HTMLElement>(HEADING_SELECTOR));
	const [firstHeading] = headings;
	const lastHeading = headings.at(-1);
	if (!firstHeading) {
		return;
	}
	addHeadingLinks(headings, doc);

	const links = sidebar.querySelectorAll<HTMLAnchorElement>(CONTENTS_LINK_SELECTOR);
	const scroller = sidebar.querySelector<HTMLElement>('[data-policy-contents-scroll]');
	let canReplaceHash = doc.readyState === 'complete';
	let currentHeading: HTMLElement | undefined;

	const syncCurrent = (heading: HTMLElement | undefined, hash: string): void => {
		if (heading === currentHeading) {
			return;
		}
		currentHeading?.removeAttribute('data-policy-heading-current');
		heading?.setAttribute('data-policy-heading-current', '');
		currentHeading = heading;
		for (const link of links) {
			const current = link.getAttribute('href') === hash;
			if (current) {
				link.setAttribute('aria-current', 'location');
				if (scroller?.contains(link)) {
					revealCurrentLink(link, scroller);
				}
			} else {
				link.removeAttribute('aria-current');
			}
		}
	};

	const reached = new Set<Element>();
	let readingLine = 0;
	let articleEndScroll = 0;
	let documentEndScroll = 0;
	let atArticleEnd = false;
	const isAtArticleEnd = (): boolean =>
		articleEndScroll > 1 && view.scrollY >= articleEndScroll - 1;
	const syncPosition = (): void => {
		atArticleEnd = isAtArticleEnd();
		let heading = headings.findLast((item) => reached.has(item));
		if (atArticleEnd) {
			// Prefer the final section at the end of the policy, not the end of the footer.
			// A native fragment jump can still select an earlier heading here.
			const target = body.querySelector<HTMLElement>(`${HEADING_SELECTOR}:target`);
			const targetTop = target?.getBoundingClientRect().top ?? Number.NEGATIVE_INFINITY;
			const atFragmentOffset =
				targetTop >= readingLine - 2 &&
				(targetTop <= readingLine + 1 || view.scrollY >= documentEndScroll - 1);
			heading =
				target && atFragmentOffset && headingHash(target) === view.location.hash
					? target
					: lastHeading;
		}

		const hash = heading ? headingHash(heading) : '';
		syncCurrent(heading, hash);
		if (canReplaceHash && hash !== view.location.hash) {
			const url = new URL(view.location.href);
			url.hash = hash;
			view.history.replaceState(view.history.state, '', url);
		}
	};

	let observer: IntersectionObserver | undefined;
	const syncLayout = (): void => {
		const { clientHeight: viewportHeight, scrollHeight } = doc.documentElement;
		documentEndScroll = scrollHeight - viewportHeight;
		articleEndScroll = view.scrollY + body.getBoundingClientRect().bottom - viewportHeight;
		// Include every heading above the reading line, even after a jump across multiple sections.
		readingLine = Math.min(
			viewportHeight,
			Number.parseFloat(view.getComputedStyle(firstHeading).scrollMarginBlockStart) + 1
		);
		observer?.disconnect();
		observer = new view.IntersectionObserver(
			(entries, source) => {
				if (source !== observer) {
					return;
				}
				for (const { target, isIntersecting } of entries) {
					if (isIntersecting) {
						reached.add(target);
					} else {
						reached.delete(target);
					}
				}
				syncPosition();
			},
			{
				rootMargin: `${scrollHeight}px 0px ${readingLine - viewportHeight}px 0px`,
			}
		);
		for (const heading of headings) {
			observer.observe(heading);
		}
	};

	const controller = new AbortController();
	const { signal } = controller;
	const linkStatus = doc.querySelector<HTMLElement>('[data-policy-link-status]');
	if (linkStatus) {
		enableHeadingLinkCopy(body, linkStatus, view, signal);
	}
	const resizeObserver = new view.ResizeObserver(syncLayout);
	resizeObserver.observe(doc.body);
	view.addEventListener('resize', syncLayout, { signal });
	view.addEventListener(
		'scroll',
		() => {
			if (
				atArticleEnd !== isAtArticleEnd() ||
				(atArticleEnd && currentHeading !== lastHeading)
			) {
				syncPosition();
			}
		},
		{ passive: true, signal }
	);
	view.addEventListener(
		'hashchange',
		() => {
			if (isAtArticleEnd()) {
				syncPosition();
			}
		},
		{ signal }
	);
	view.addEventListener(
		'pageshow',
		() => {
			// Let the browser restore its scroll position before replacing a fragment.
			canReplaceHash = true;
			syncLayout();
		},
		{ signal }
	);
	view.addEventListener(
		'pagehide',
		(event) => {
			canReplaceHash = false;
			if (!event.persisted) {
				controller.abort();
				resizeObserver.disconnect();
				observer?.disconnect();
			}
		},
		{ signal }
	);
	sidebar.setAttribute('data-policy-contents-ready', '');
	syncLayout();
}

initializePolicyContents(document);
