import type { FakeTransport } from 'taskop-core/testing';
import { fileHashes, fileState, readFile } from 'taskop-shell';
import { matches } from 'taskop-shell/testing';

import { sha256 } from './file.utils.ts';

// Derived from the content, since the state has to match exactly what an operation is about to write.

const attributesOutput = (stat: string): string => {
	const [mode, owner, group] = stat.split(' ');

	return `mode=${mode}\nowner=${owner}\ngroup=${group}\n`;
};

// What `fileState` prints for a file with this content: the format of `file/state.existing`.
export const fileStateOutput = (content: string, stat = '644 root root'): string => `sha256=${sha256(content)}\n${attributesOutput(stat)}`;

// What `directoryState` prints for an existing directory: the format of `directory/state/directory`.
export const directoryStateOutput = (stat = '755 root root'): string => `type=directory\n${attributesOutput(stat)}`;

// An existing file: its state and its content, for every path.
export const answerFile = (transport: FakeTransport, content: string, stat = '644 root root'): FakeTransport => transport
	.on(matches(fileState), { stdout: fileStateOutput(content, stat) })
	.on(matches(readFile), { stdout: content });

export const manifestHashes = (files: Record<string, string>): Record<string, string> => (
	Object.fromEntries(Object.entries(files).map(([filePath, content]) => [filePath, sha256(content)]))
);

// The state `file.tree` reads: the hashes of the files on the host (`file/hashes.some-missing`) and the previous manifest.
export const answerTreeState = (
	transport: FakeTransport,
	manifestPath: string,
	remoteFiles: Record<string, string>,
	manifestFiles: Record<string, string> = {},
): FakeTransport => {
	const hashLines = Object.entries(remoteFiles).map(([filePath, content]) => `${sha256(content)}  ${filePath}\n`);
	const manifest = JSON.stringify({ files: manifestHashes(manifestFiles), directories: [] });

	return transport
		.on(matches(fileHashes), { stdout: hashLines.join('') })
		.on(matches(readFile, manifestPath), { stdout: manifest });
};
