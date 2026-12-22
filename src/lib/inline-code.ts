// Only paired backticks in setup instructions mark code. All other text stays literal.
const INLINE_CODE = /`(?<command>[^`]+)`/gu;

export function inlineCode<T>(text: string, render: (command: string, index: number) => T) {
	return text.split(INLINE_CODE).map((part, index) => (index % 2 ? render(part, index) : part));
}

export function plainText(text: string) {
	return text.replace(INLINE_CODE, '$<command>');
}
