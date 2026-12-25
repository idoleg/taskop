import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { RunEvent, StepFinishedEvent } from 'taskop-core';
import { createFakeTransport, createTestContext } from 'taskop-core/testing';
import type { FakeCall, FakeTransport } from 'taskop-core/testing';
import { fileHashes, readFile } from 'taskop-shell';
import { matches } from 'taskop-shell/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { file } from '../file.operation.ts';
import { sha256 } from '../file.utils.ts';

import type { FileTreeOptions } from './tree.types.ts';

const Files: Record<string, string> = {
	'compose.yml': 'services:\n  vector: {}\n',
	'vector/vector.yaml': 'sources: new\n',
};

const RemoteDirectory = '/root/app/stacks/monitoring-agent';
const Staging = `${RemoteDirectory}.taskop-staging`;
const ManifestPath = '/root/app/.taskop/manifest.monitoring-agent.json';

let localDirectory = '';

const treeOptions = (overrides: Partial<FileTreeOptions> = {}): FileTreeOptions => ({
	localDirectory,
	remoteDirectory: RemoteDirectory,
	manifest: ManifestPath,
	...overrides,
});

// What the host answers to the state commands: current hashes and the previous manifest (already hashes).
const onTreeState = (
	transport: FakeTransport,
	remoteFiles: Record<string, string>,
	manifestFiles: Record<string, string> = {},
): FakeTransport => {
	const hashLines = Object.entries(remoteFiles).map(([filePath, content]) => `${sha256(content)}  ${filePath}\n`);
	const manifest = JSON.stringify({ files: manifestFiles, directories: [] });

	return transport
		.on(matches(fileHashes), { stdout: hashLines.join('') })
		.on(matches(readFile, ManifestPath), { stdout: manifest });
};

const manifestOf = (files: Record<string, string>): Record<string, string> => (
	Object.fromEntries(Object.entries(files).map(([filePath, content]) => [filePath, sha256(content)]))
);

const finishedSteps = (events: readonly RunEvent[]): StepFinishedEvent[] => (
	events.filter((event): event is StepFinishedEvent => event.type === 'step.finished')
);

const stepSummaries = (events: readonly RunEvent[]): string[] => finishedSteps(events).map((event) => `${event.name}: ${event.status}`);

const execCalls = (transport: FakeTransport): Extract<FakeCall, { kind: 'exec' }>[] => (
	transport.calls.filter((call): call is Extract<FakeCall, { kind: 'exec' }> => call.kind === 'exec')
);

describe('file.tree', () => {
	beforeEach(async () => {
		localDirectory = await mkdtemp(path.join(tmpdir(), 'taskop-tree-local-'));
		await mkdir(path.join(localDirectory, 'vector'));
		await Promise.all(Object.entries(Files).map(async ([filePath, content]) => (
			writeFile(path.join(localDirectory, filePath), content)
		)));
	});

	afterEach(async () => {
		await rm(localDirectory, { recursive: true, force: true });
	});

	it('does nothing when every file is up to date: only ok, no staging, no manifest rewrite', async () => {
		const transport = onTreeState(createFakeTransport(), Files, manifestOf(Files));
		const { ctx } = createTestContext({ transport });

		const result = await file(ctx).tree(treeOptions());

		expect(result).toMatchObject({ status: 'ok', changed: false, changedPaths: [], removedPaths: [] });
		expect(result.files).toEqual([{ path: 'compose.yml', status: 'ok' }, { path: 'vector/vector.yaml', status: 'ok' }]);
		// the hashes and the manifest
		expect(transport.texts()).toHaveLength(2);
	});

	it('uploads only changed files into staging, validates the staging copy, then moves them into place', async () => {
		const transport = onTreeState(createFakeTransport(), { ...Files, 'vector/vector.yaml': 'sources: old\n' }, manifestOf(Files));
		const { ctx } = createTestContext({ transport });
		const validated: string[] = [];
		const stagedFile = `${Staging}/vector/vector.yaml`;

		const result = await file(ctx).tree(treeOptions({
			validate: async (stagingDirectory) => {
				validated.push(stagingDirectory);
			},
		}));

		expect(result).toMatchObject({ status: 'changed', changedPaths: ['vector/vector.yaml'] });
		expect(execCalls(transport).filter((call) => call.input !== undefined)).toEqual([expect.objectContaining({
			kind: 'exec',
			text: `mkdir -p -- "$(dirname -- ${stagedFile})"\ncat > ${stagedFile} && chmod -- 0644 ${stagedFile}`,
			input: 'sources: new\n',
		})]);
		expect(validated).toEqual([Staging]);
		expect(transport.texts()).toContainEqual(expect.stringContaining('for file in vector/vector.yaml; do'));
	});

	it('a failed validation removes staging and changes nothing: no mv, no deletions, old manifest', async () => {
		const transport = onTreeState(createFakeTransport(), {}, { 'gone.yml': 'x' });
		const { ctx } = createTestContext({ transport });

		await expect(file(ctx).tree(treeOptions({
			validate: async () => {
				throw new Error('compose config failed');
			},
		}))).rejects.toThrow('compose config failed');

		const scripts = transport.texts();

		expect(scripts.at(-1)).toBe(`rm -rf -- ${Staging}`);
		expect(scripts.some((script) => script.includes('for file in') || script.includes('gone.yml'))).toBe(false);
		expect(scripts.some((script) => script.includes('.manifest.monitoring-agent.json.taskop-'))).toBe(false);
	});

	it('removes only files from the previous manifest, never unmanaged ones', async () => {
		const transport = onTreeState(createFakeTransport(), Files, { ...manifestOf(Files), 'old/removed.yml': 'x' });
		const { ctx } = createTestContext({ transport });

		const result = await file(ctx).tree(treeOptions());
		const removals = transport.texts().filter((script) => script.startsWith(`rm -f -- ${RemoteDirectory}/`));

		expect(removals).toEqual([`rm -f -- ${RemoteDirectory}/old/removed.yml`]);
		expect(result.removedPaths).toEqual(['old/removed.yml']);
		expect(result.files).toContainEqual({ path: 'old/removed.yml', status: 'changed', removed: true });
	});

	it('writes a new manifest with the hashes of every file', async () => {
		const transport = onTreeState(createFakeTransport(), Files);
		const { ctx } = createTestContext({ transport });

		await file(ctx).tree(treeOptions());

		const manifestWrite = execCalls(transport).find((call) => call.text.includes('.manifest.monitoring-agent.json.taskop-'));

		expect(JSON.parse(manifestWrite?.input ?? '')).toMatchObject({ files: manifestOf(Files), directories: [] });
	});

	it('rsyncDirectories go through rsync and are not uploaded file by file', async () => {
		await mkdir(path.join(localDirectory, 'dashboards'));
		await writeFile(path.join(localDirectory, 'dashboards', 'host.json'), '{}');

		const transport = onTreeState(createFakeTransport(), Files, manifestOf(Files)).setSyncChanges(['<f+++++++++ host.json']);
		const { ctx } = createTestContext({ transport });

		const result = await file(ctx).tree(treeOptions({ rsyncDirectories: ['dashboards'] }));
		const syncTargets = transport.calls.flatMap((call) => (call.kind === 'sync' ? [call.remoteDirectory] : []));

		expect(syncTargets).toEqual([`${RemoteDirectory}/dashboards`, `${RemoteDirectory}/dashboards`]);
		expect(result.files).toContainEqual({ path: 'dashboards/', status: 'changed' });
		expect(result.changedPaths).toEqual([]);
	});

	it('--check: reports the plan with would-change and creates no staging', async () => {
		const transport = onTreeState(createFakeTransport(), { 'compose.yml': Files['compose.yml'] }, { 'gone.yml': 'x' });
		const { ctx, events } = createTestContext({ transport, mode: { check: true } });

		const result = await file(ctx).tree(treeOptions());

		// only read-only commands ran: the tree state and the checks of the manifest
		expect(transport.texts().some((script) => script.includes(Staging))).toBe(false);
		expect(transport.calls.filter((call) => call.kind !== 'exec' || call.input !== undefined)).toEqual([]);
		expect(events.filter((event) => event.type === 'command.started').every((event) => event.readOnly)).toBe(true);
		expect(result).toMatchObject({ status: 'would-change', changedPaths: ['vector/vector.yaml'], removedPaths: ['gone.yml'] });
		expect(stepSummaries(events)).toEqual(expect.arrayContaining([
			`new file ${RemoteDirectory}/vector/vector.yaml: would-change`,
			`removed ${RemoteDirectory}/gone.yml: would-change`,
		]));
	});

	it('generated files are staged, validated and tracked like local ones', async () => {
		const generated = { path: '.env', content: `APP_DIRECTORY='/root/app'\n` };
		const transport = onTreeState(createFakeTransport(), Files, manifestOf(Files));
		const { ctx } = createTestContext({ transport });
		const validated: string[] = [];

		const result = await file(ctx).tree(treeOptions({
			files: [generated],
			validate: async (stagingDirectory) => {
				validated.push(stagingDirectory);
			},
		}));
		const manifestWrite = execCalls(transport).find((call) => call.text.includes('.manifest.monitoring-agent.json.taskop-'));

		expect(result).toMatchObject({ status: 'changed', changedPaths: ['.env'] });
		expect(execCalls(transport)).toContainEqual(expect.objectContaining({
			kind: 'exec',
			text: `mkdir -p -- "$(dirname -- ${Staging}/.env)"\ncat > ${Staging}/.env && chmod -- 0644 ${Staging}/.env`,
			input: generated.content,
		}));
		expect(validated).toEqual([Staging]);
		expect(JSON.parse(manifestWrite?.input ?? '')).toMatchObject({ files: manifestOf({ ...Files, '.env': generated.content }) });
	});

	it('an unchanged generated file is ok', async () => {
		const generated = { path: '.env', content: 'A=1\n' };
		const files = { ...Files, '.env': generated.content };
		const transport = onTreeState(createFakeTransport(), files, manifestOf(files));
		const { ctx } = createTestContext({ transport });

		expect(await file(ctx).tree(treeOptions({ files: [generated] }))).toMatchObject({ status: 'ok', changedPaths: [] });
		expect(transport.texts()).toHaveLength(2);
	});

	it('a generated file outside the tree or over a local file fails before any command', async () => {
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ transport });

		await expect(file(ctx).tree(treeOptions({ files: [{ path: '../.env', content: '' }] })))
			.rejects.toMatchObject({ code: 'operations.file.tree-outside-paths', details: { paths: ['../.env'] } });
		await expect(file(ctx).tree(treeOptions({ files: [{ path: 'compose.yml', content: '' }] })))
			.rejects.toMatchObject({ code: 'operations.file.tree-duplicate-paths', details: { paths: ['compose.yml'] } });
		expect(transport.calls).toEqual([]);
	});

	it('owner: uploaded files, the directories they are moved into and the manifest get it', async () => {
		const transport = onTreeState(createFakeTransport(), { 'compose.yml': Files['compose.yml'] });
		const { ctx } = createTestContext({ transport });

		await file(ctx).tree(treeOptions({ owner: 'deploy' }));

		const scripts = transport.texts();

		expect(scripts).toContainEqual(expect.stringMatching(/cat > .*\/vector\/vector\.yaml && chmod -- 0644 .* && chown -- deploy /));
		expect(scripts.find((script) => script.includes('for file in')))
			.toContain(`chown -- deploy ${RemoteDirectory} ${RemoteDirectory}/vector\n`);
		expect(scripts.find((script) => script.includes('.manifest.monitoring-agent.json.taskop-'))).toContain('chown -- deploy');
	});

	it('--diff: a structured patch per changed file in the events', async () => {
		const transport = onTreeState(createFakeTransport(), { ...Files, 'vector/vector.yaml': 'sources: old\n' })
			.on(matches(readFile, `${RemoteDirectory}/vector/vector.yaml`), { stdout: 'sources: old\n' });
		const { ctx, events } = createTestContext({ transport, mode: { check: true, diff: true } });

		const result = await file(ctx).tree(treeOptions());
		const fileStep = finishedSteps(events).find((event) => event.name === `file ${RemoteDirectory}/vector/vector.yaml`);

		expect(fileStep?.diff?.hunks[0].lines).toEqual(['-sources: old', '+sources: new']);
		expect(result.files.find((entry) => entry.path === 'vector/vector.yaml')?.diff).toEqual(fileStep?.diff);
	});
});
