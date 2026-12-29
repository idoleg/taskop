import path from 'node:path';

import { joinCommands, rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

export interface CurlDownloadOptions {
	readonly url: string;
	readonly path: string;
	// of the downloaded file, `0644` by default; its directory gets `0755`
	readonly mode?: string;
}

/**
 * Downloads a file over HTTPS into place. Into a temporary file first: a failed download never leaves an empty
 * or a cut file at the path. An HTTP error fails the command.
 */
export const curlDownload = defineCommand({
	name: 'curl download',
	readOnly: false,
	programs: ['curl'],
	signature: 'install -d',
	build: ({ url, path: target, mode = '0644' }: CurlDownloadOptions) => {
		const temporary = `${target}.download`;

		return joinCommands([
			rawShell`install -d -m 0755 -- ${path.posix.dirname(target)}`,
			rawShell`curl -fsSL -o ${temporary} -- ${url}`,
			rawShell`chmod -- ${mode} ${temporary}`,
			rawShell`mv -f -- ${temporary} ${target}`,
		]);
	},
});
