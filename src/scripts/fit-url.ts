export function sharedOption(params: URLSearchParams, key: string) {
	const values = params.getAll(key);
	return values.length === 1 ? values[0] : undefined;
}

export function setOption(params: URLSearchParams, key: string, value: string | number | false) {
	if (value) {
		params.set(key, String(value));
	} else if (params.has(key)) {
		params.delete(key);
	}
}

export function replaceLink(site: Window, url: URL) {
	if (url.href !== site.location.href) {
		site.history.replaceState(site.history.state, '', url.href);
	}
}

// Each section owns one key, including charts that mount only when scrolled into view.
export function rememberDisclosure(
	details: HTMLDetailsElement,
	key: string,
	signal?: AbortSignal,
	defaultOpen = false
) {
	const site = details.ownerDocument.defaultView;
	if (!site) {
		return;
	}
	const params = new URLSearchParams(site.location.search);
	let open = params.has('open', key) || (defaultOpen && !params.has('closed', key));
	details.open = open;
	details.addEventListener(
		'toggle',
		() => {
			if (details.open === open || !details.isConnected) {
				return;
			}
			({ open } = details);
			const url = new URL(site.location.href);
			const query = url.searchParams;
			query.delete('open', key);
			query.delete('closed', key);
			if (open) {
				query.append('open', key);
			} else if (defaultOpen || key === 'sizing' || key === 'playground') {
				// Shared workload and playground settings can expand these on reload.
				query.append('closed', key);
			}
			replaceLink(site, url);
		},
		{ signal }
	);
}
