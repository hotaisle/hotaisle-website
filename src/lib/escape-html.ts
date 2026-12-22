const HTML_ESCAPE_REGEX = /[&<>"']/gu;
const HTML_ENTITIES: Readonly<Record<string, string>> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;',
};

export function escapeHtml(text: string): string {
	return text.replace(HTML_ESCAPE_REGEX, (character) => HTML_ENTITIES[character] ?? character);
}
