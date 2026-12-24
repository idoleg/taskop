export interface LineSplitter {
	write: (chunk: string) => void;
	flush: () => void;
}

// Buffers an incomplete line until its end, so lines of parallel hosts never interleave inside a line.
export const createLineSplitter = (onLine: (line: string) => void): LineSplitter => {
	let buffer = '';

	const write = (chunk: string): void => {
		const lines = (buffer + chunk).split('\n');

		buffer = lines.pop() ?? '';
		lines.forEach((line) => onLine(line.endsWith('\r') ? line.slice(0, -1) : line));
	};

	const flush = (): void => {
		if (buffer !== '') {
			onLine(buffer);
			buffer = '';
		}
	};

	return { write, flush };
};
