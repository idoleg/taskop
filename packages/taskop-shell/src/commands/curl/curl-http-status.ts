import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

// every failure of curl (no connection, a timeout, a TLS error) is an answer here: «not ready yet»
const CurlExitCodes = Array.from({ length: 100 }, (_, code) => code);

/** HTTP status of a URL, requested from the host; `null` — no answer within 5 s. A redirect is not followed. */
export const curlHttpStatus = defineCommand({
	name: 'curl http status',
	readOnly: true,
	programs: ['curl'],
	signature: 'curl -s',
	exitCodes: CurlExitCodes,
	build: (url: string) => rawShell`curl -s -o /dev/null -w '%{http_code}' --max-time 5 -- ${url}`,
	// `000` when nothing answered
	parse: ({ stdout }): number | null => {
		const status = Number(stdout.trim());

		return Number.isInteger(status) && status > 0 ? status : null;
	},
});
