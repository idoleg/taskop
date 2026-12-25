// Checks the relative links and images of the repository's Markdown files (`pnpm check:links`): each target must be a
// file or folder of the repository, and an anchor a heading of the target Markdown file by GitHub's slug rules.
// External links aren't checked: no network in CI's check.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

type Link = {
	file: string;
	line: number;
	target: string;
};

type BrokenLink = Link & {
	reason: string;
};

type Fence = {
	marker: string;
	length: number;
};

type MarkdownLine = {
	number: number;
	text: string;
	// the text with inline code blanked out
	prose: string;
};

// a scheme (`https:`, `mailto:`) or a protocol-relative URL: not a path in the repository
const ExternalPattern = /^(?:[a-z][\d+.a-z-]*:|\/\/)/i;
const FenceOpenPattern = /^ {0,3}(`{3,}|~{3,})/;
const HeadingPattern = /^ {0,3}#{1,6}[\t ]+(.+?)(?:[\t ]+#+)?[\t ]*$/;
const CodeSpanPattern = /(`+)[\S\s]*?[^`]\1(?!`)|(`+)\2(?!`)/g;
const ReferenceDefinitionPattern = /^ {0,3}\[(?!\^)[^\]]+\]:[\t ]*(<[^>]*>|\S+)/;
const HtmlLinkPattern = /<(?:a|img)\s[^>]*?\b(?:href|src)="([^"]+)"/gi;
const HtmlAnchorPattern = /<a\s[^>]*?\b(?:id|name)="([^"]+)"/gi;
// what GitHub keeps of a heading's text in its anchor: letters, marks, digits, `_`, `-` and spaces
const SlugDroppedPattern = /[^\p{L}\p{M}\p{N}\p{Pc} -]/gu;
// `_` and `*` around words are emphasis, `_` inside a word (`snake_case`) is text
const EmphasisPattern = /\*+|(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu;
const ChangelogName = 'CHANGELOG.md';
const ChangesetDirectory = '.changeset/';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));

// -z: without it git quotes paths with non-ASCII characters
const gitFiles = (args: string[]): string[] => {
	const result = spawnSync(
		'git',
		['ls-files', '-z', ...args],
		{ cwd: repositoryRoot, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
	);

	if (result.status !== 0) {
		throw new Error(`git ls-files ${args.join(' ')} failed: ${result.stderr}`);
	}

	return result.stdout
		.split('\0')
		.filter((file) => file !== '' && existsSync(path.join(repositoryRoot, file)));
};

const readFile = (file: string): string => readFileSync(path.join(repositoryRoot, file), 'utf8');

//// Markdown

/** The lines outside fenced code blocks, and each also with inline code blanked out, where links aren't read. */
const readProseLines = (content: string): MarkdownLine[] => {
	const prose: MarkdownLine[] = [];
	let fence: Fence | undefined;

	content.split('\n').forEach((text, index) => {
		const fenceMatch = FenceOpenPattern.exec(text);

		if (fence !== undefined) {
			const closing = fenceMatch?.[1];

			if (closing?.startsWith(fence.marker) === true && closing.length >= fence.length && text.trim() === closing) {
				fence = undefined;
			}

			return;
		}

		if (fenceMatch?.[1] !== undefined) {
			fence = { marker: fenceMatch[1].charAt(0), length: fenceMatch[1].length };

			return;
		}

		prose.push({
			number: index + 1,
			text,
			prose: text.replaceAll(CodeSpanPattern, (span) => ' '.repeat(span.length)),
		});
	});

	return prose;
};

/** A link destination starting at `start` (right after `](`): `<…>`, or up to a space or the unbalanced `)`. */
const readDestination = (text: string, start: number): string => {
	if (text.charAt(start) === '<') {
		const end = text.indexOf('>', start);

		return end === -1 ? '' : text.slice(start + 1, end);
	}

	let depth = 0;
	let end = start;

	while (end < text.length) {
		const char = text.charAt(end);

		if (char === '\\') {
			end += 2;
			continue;
		}

		if (/\s/.test(char) || (char === ')' && depth === 0)) {
			break;
		}

		if (char === '(') {
			depth += 1;
		}

		if (char === ')') {
			depth -= 1;
		}

		end += 1;
	}

	return text.slice(start, end);
};

const findLinks = (file: string, lines: MarkdownLine[]): Link[] =>
	lines.flatMap(({ number, prose }) => {
		const inline = [...prose.matchAll(/\]\(/g)].map((match) => readDestination(prose, match.index + 2));
		const html = [...prose.matchAll(HtmlLinkPattern)].map((match) => match[1] ?? '');
		const definition = ReferenceDefinitionPattern.exec(prose)?.[1]?.replace(/^<(.*)>$/, '$1');
		const targets = [...inline, ...html, ...(definition === undefined ? [] : [definition])];

		return targets
			.filter((target) => target !== '' && !ExternalPattern.test(target))
			.map((target) => ({ file, line: number, target }));
	});

/** The text GitHub renders for a heading: links and images reduced to their text, no code ticks, tags or emphasis. */
const headingText = (heading: string): string =>
	heading
		.split(/(`+[^`]*`+)/)
		.map((part, index) => {
			if (index % 2 === 1) {
				return part.replaceAll('`', '');
			}

			return part
				.replaceAll(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
				.replaceAll(/<[^>]+>/g, '')
				.replaceAll(EmphasisPattern, '');
		})
		.join('')
		.trim();

/** The anchors GitHub gives a Markdown file: a slug per heading (`-1`, `-2` for repeats) and explicit `<a id>`s. */
const collectAnchors = (content: string): Set<string> => {
	const anchors = new Set<string>();
	const repeats = new Map<string, number>();

	readProseLines(content).forEach(({ text, prose }) => {
		[...prose.matchAll(HtmlAnchorPattern)].forEach((match) => anchors.add(match[1] ?? ''));

		const heading = HeadingPattern.exec(text)?.[1];

		if (heading === undefined) {
			return;
		}

		const slug = headingText(heading)
			.toLowerCase()
			.replaceAll(SlugDroppedPattern, '')
			.replaceAll(' ', '-');
		// github-slugger: a repeat takes the next free `-N`, also skipping a heading that is literally `slug-N`
		let candidate = slug;

		while (repeats.has(candidate)) {
			const count = (repeats.get(slug) ?? 0) + 1;

			repeats.set(slug, count);
			candidate = `${slug}-${String(count)}`;
		}

		repeats.set(candidate, 0);
		anchors.add(candidate);
	});

	return anchors;
};

//// Checks

const decode = (value: string): string => {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
};

// tracked, or new and not ignored, and present: a deleted file is no target and has nothing to check
const listMarkdownFiles = (): string[] =>
	gitFiles(['--cached', '--others', '--exclude-standard', '*.md'])
		.filter((file) => path.posix.basename(file) !== ChangelogName && !file.startsWith(ChangesetDirectory));

/** Files of the repository (tracked, or new and not ignored) that exist, and every folder above them. */
const listRepositoryPaths = (): { files: Set<string>; directories: Set<string> } => {
	const files = new Set(gitFiles(['--cached', '--others', '--exclude-standard']));
	const directories = new Set([...files].flatMap((file) =>
		path.posix
			.dirname(file)
			.split('/')
			.map((_part, index, parts) => parts.slice(0, index + 1).join('/'))));

	return { files, directories };
};

const main = (): void => {
	const markdownFiles = listMarkdownFiles();
	const { files, directories } = listRepositoryPaths();
	const anchorsByFile = new Map<string, Set<string>>();

	const anchorsOf = (file: string): Set<string> => {
		let anchors = anchorsByFile.get(file);

		if (anchors === undefined) {
			anchors = collectAnchors(readFile(file));
			anchorsByFile.set(file, anchors);
		}

		return anchors;
	};

	const check = (link: Link): string | undefined => {
		const hashIndex = link.target.indexOf('#');
		const pathPart = decode(hashIndex === -1 ? link.target : link.target.slice(0, hashIndex));
		const anchor = hashIndex === -1 ? '' : decode(link.target.slice(hashIndex + 1));
		let resolved = link.file;

		if (pathPart.startsWith('/')) {
			resolved = path.posix.normalize(pathPart.slice(1));
		} else if (pathPart !== '') {
			resolved = path.posix.join(path.posix.dirname(link.file), pathPart);
		}

		resolved = resolved.replace(/\/$/, '');

		if (resolved === '..' || resolved.startsWith('../')) {
			return 'points outside the repository';
		}

		const isDirectory = resolved === '.' || directories.has(resolved);

		if (!files.has(resolved) && !isDirectory) {
			return 'no such file or folder in the repository';
		}

		if (anchor === '') {
			return undefined;
		}

		// GitHub shows a folder's README.md under its listing; other files' anchors (`#L10`) are GitHub's own
		const anchorFile = isDirectory ? path.posix.join(resolved, 'README.md') : resolved;

		if (!anchorFile.endsWith('.md') || !files.has(anchorFile)) {
			return undefined;
		}

		return anchorsOf(anchorFile).has(anchor) ? undefined : `no heading for #${anchor} in ${anchorFile}`;
	};

	const links = markdownFiles.flatMap((file) => findLinks(file, readProseLines(readFile(file))));
	const broken: BrokenLink[] = links.flatMap((link) => {
		const reason = check(link);

		return reason === undefined ? [] : [{ ...link, reason }];
	});

	broken.forEach(({ file, line, target, reason }) => {
		console.error(`${file}:${String(line)}: ${target} — ${reason}`);
	});

	if (broken.length > 0) {
		console.error(`\n${String(broken.length)} broken of ${String(links.length)} relative links`);
		process.exitCode = 1;

		return;
	}

	console.log(`${String(links.length)} relative links in ${String(markdownFiles.length)} Markdown files resolve`);
};

main();
