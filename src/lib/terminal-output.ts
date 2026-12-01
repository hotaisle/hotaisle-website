const BARE_LINE_FEED_PATTERN = /(?<!\r)\n/gu;

// Text sent outside the SSH PTY needs an explicit carriage return before each line feed.
export const formatTerminalText = (text: string): string =>
	text.replaceAll(BARE_LINE_FEED_PATTERN, '\r\n');
