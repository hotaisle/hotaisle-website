export function element<T extends HTMLElement = HTMLElement>(doc: Document, id: string): T {
	const node = doc.querySelector<T>(`#fit-${id}`);
	if (!node) {
		throw new Error(`Missing model calculator element: ${id}`);
	}
	return node;
}
