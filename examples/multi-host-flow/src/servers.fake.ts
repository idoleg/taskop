import { createHash } from 'node:crypto';

import { answerFacts, createFakeTransport } from 'taskop-core/testing';
import type { FakeResponse, FakeTransport } from 'taskop-core/testing';
import { curlHttpStatus, df, fileState, readFile } from 'taskop-shell';
import { matches, readFixture } from 'taskop-shell/testing';

import { ReleaseEnvPath, SchemaVersionPath } from './app.constants.ts';

const DiskBytes = 50_000_000_000;

// What `df -B1 --output=size,used,avail` prints for a disk with this much free.
const dfOutput = (freePercent: number): string => {
	const available = Math.round(DiskBytes * freePercent / 100);

	return `  1B-blocks        Used       Avail\n${DiskBytes} ${DiskBytes - available} ${available}\n`;
};

const fixtureResponse = (name: string): FakeResponse => {
	const { exitCode, output } = readFixture(name);

	return { exitCode, stdout: output };
};

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

// Debian 12, as the facts of `answerFacts`, with `freePercent` of /srv free.
const server = (freePercent: number): FakeTransport =>
	answerFacts(createFakeTransport().on(matches(df), { stdout: dfOutput(freePercent) }));

/** A database server whose schema is at `schemaVersion`. */
export const dbServer = (schemaVersion: string, freePercent = 60): FakeTransport =>
	server(freePercent).on(matches(readFile, SchemaVersionPath), { stdout: `${schemaVersion}\n` });

export interface WebServerState {
	// the content of release.env
	readonly release: string;
	readonly healthy?: boolean;
	readonly freePercent?: number;
}

/** A web server with this release.env; an unhealthy one never answers on its health URL. */
export const webServer = ({ release, healthy = true, freePercent = 60 }: WebServerState): FakeTransport =>
	server(freePercent)
		.on(matches(fileState, ReleaseEnvPath), { stdout: `sha256=${sha256(release)}\nmode=640\nowner=root\ngroup=root\n` })
		.on(matches(readFile, ReleaseEnvPath), { stdout: release })
		.on(matches(curlHttpStatus), fixtureResponse(healthy ? 'curl/http-status.ok' : 'curl/http-status.no-listener'));
