import { createHash } from 'node:crypto';
import path from 'node:path';

import { createFakeTransport } from 'taskop-core/testing';
import type { FakeResponse, FakeTransport } from 'taskop-core/testing';
import { composeEnvFile } from 'taskop-operations';
import {
	curlHttpStatus,
	dockerComposeConfigHashes,
	dockerComposeContainers,
	dockerComposeDryRun,
	dockerComposeUp,
	dockerImageIds,
	dockerLoginCheck,
	fileState,
	readFile,
} from 'taskop-shell';
import { fixture, matches, readFixture } from 'taskop-shell/testing';

import { AppDirectory, Registry } from './app.constants.ts';
import { composeFile } from './compose-file.ts';

export interface AppHostState {
	// the tag of the running container
	readonly running: string;
	// the tag in compose.yml on the host
	readonly files: string;
	readonly loggedIn: boolean;
	// the new container passes its healthcheck; `false` fails `up --wait`
	readonly healthy: boolean;
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

export const imageOf = (tag: string): string => `${Registry}/app/web:${tag}`;

// What `fileState` prints for a file with this content.
const fileStateOutput = (content: string, mode: string): string =>
	`sha256=${sha256(content)}\nmode=${mode}\nowner=deploy\ngroup=deploy\n`;

const fixtureResponse = (name: string): FakeResponse => {
	const { exitCode, output } = readFixture(name);

	return { exitCode, stdout: output };
};

// A plan or an `up` that changes something names the containers of this project, so those outputs are typed; the
// rest are fixtures of real runs (the up-to-date ones name another project, which a plan of nothing never shows).
const plannedOutput = ({ running, files }: AppHostState): string => {
	if (running === files) {
		return fixture('docker-compose/dry-run.up-to-date');
	}

	return [
		` Image ${imageOf(files)} Pulling `,
		` Image ${imageOf(files)} Pulled `,
		' Container app-web-1 Recreate ',
		' Container app-web-1 Recreated ',
		' Container 3f2a9c41d07b_app-web-1 Starting ',
		' Container 3f2a9c41d07b_app-web-1 Started ',
		'',
	].join('\n');
};

const upResponse = ({ running, files, healthy }: AppHostState): { exitCode?: number; stderr: string } => {
	if (running === files) {
		return { stderr: fixture('docker-compose/up/unchanged') };
	}

	if (!healthy) {
		return { exitCode: 1, stderr: ' Container app-web-1 Recreated \n Container app-web-1 Error \ncontainer app-web-1 is unhealthy\n' };
	}

	return { stderr: ' Container app-web-1 Recreate \n Container app-web-1 Recreated \n Container app-web-1 Healthy \n' };
};

const containerLine = (tag: string): string => JSON.stringify({
	Name: '/app-web-1',
	Image: `sha256:${sha256(`image:${tag}`)}`,
	Reference: imageOf(tag),
	Service: 'web',
	ConfigHash: sha256(`config:${tag}`),
});

/**
 * A server with the app of `running`, compose.yml of `files` and the default .env. The compose scripts all begin with
 * `cd /srv/app`, so they are told apart by their arguments.
 */
export const appHost = (state: AppHostState): FakeTransport => {
	const { running, files, loggedIn, healthy } = state;
	const envPath = path.join(AppDirectory, '.env');
	const env = composeEnvFile({ APP_URL: 'https://app.example.com', LOG_LEVEL: 'info' });
	const composePath = path.join(AppDirectory, 'compose.yml');
	const compose = composeFile(imageOf(files));

	return createFakeTransport()
		.on(matches(dockerLoginCheck), loggedIn ? {} : fixtureResponse('docker/login-check.not-logged-in'))
		.on(matches(fileState, envPath), { stdout: fileStateOutput(env, '600') })
		.on(matches(readFile, envPath), { stdout: env })
		.on(matches(fileState, composePath), { stdout: fileStateOutput(compose, '644') })
		.on(matches(readFile, composePath), { stdout: compose })
		.on(matches(dockerComposeDryRun, { projectDirectory: AppDirectory, pull: 'missing' }), { stderr: plannedOutput(state) })
		.on(matches(dockerComposeUp, { projectDirectory: AppDirectory, pull: 'missing', waitSeconds: 120 }), upResponse(state))
		.on(matches(dockerComposeConfigHashes, { projectDirectory: AppDirectory }), { stdout: `web ${sha256(`config:${files}`)}\n` })
		.on(matches(dockerComposeContainers), { stdout: `${containerLine(running)}\n` })
		.on(matches(dockerImageIds), { stdout: `${imageOf(running)}\tsha256:${sha256(`image:${running}`)}\n` })
		.on(matches(curlHttpStatus), fixtureResponse(healthy ? 'curl/http-status.ok' : 'curl/http-status.no-listener'));
};
