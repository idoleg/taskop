import { chmod, lutimes, mkdir, mkdtemp, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { InteractionRequiredError } from 'taskop-core';
import { answerFacts, createFakeTransport, createTestContext, scriptedInteraction } from 'taskop-core/testing';
import type { FakeTransport, ScriptedAnswer } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { file } from '../file.operation.ts';

import type { FilePickOptions } from './pick.types.ts';

const record = (type: string, name: string, modifiedAt = 1_760_000_000): string => `${type} 10 ${modifiedAt}.0\0\0${name}\0`;

// `find -H '/srv/app' …` or `find -H /srv/app …`: the listing of exactly that directory
const listingOf = (directory: string) => (script: string): boolean =>
	script.startsWith(`find -H ${directory} `) || script.startsWith(`find -H '${directory}' `);

const select = (answer: string): ScriptedAnswer => ({ kind: 'select', answer });

// the line of the facts script with the user of the connection
// the facts of a host whose user of the connection is deploy
const withDeploy = (transport: FakeTransport): FakeTransport =>
	answerFacts(transport, { invokingUser: { stdout: 'deploy:x:1000:1000::/home/deploy:/bin/bash\n' } });

const PickOnHost: FilePickOptions = {
	where: 'host',
	root: '/srv',
	kind: 'any',
	message: 'What to download',
	nonInteractiveHint: 'Pass --var path',
};

describe('file.pick on a host', () => {
	it('goes into a folder and back, then chooses another folder; no `..` at root', async () => {
		const transport = createFakeTransport()
			.on(listingOf('/srv'), { stdout: record('d', 'app') + record('d', 'data') })
			.on(listingOf('/srv/app'), { stdout: record('f', 'compose.yml') });
		const interaction = scriptedInteraction([select('directory:app'), select('up'), select('directory:data'), select('here')]);
		const { ctx } = createTestContext({ transport, interaction, hostName: 'web1' });

		expect(await file(ctx).pick(PickOnHost)).toBe('/srv/data');

		const questions = interaction.requests.map(({ request }) => request);

		expect(questions.map(({ message }) => message)).toEqual([
			'What to download: /srv',
			'What to download: /srv/app',
			'What to download: /srv',
			'What to download: /srv/data',
		]);
		expect(questions[0]).toMatchObject({ options: [{ value: 'here' }, { value: 'directory:app' }, { value: 'directory:data' }] });
		expect(questions[1]).toMatchObject({ options: [{ value: 'up' }, { value: 'here' }, { value: 'file:compose.yml' }] });
		expect(transport.scripts()).toHaveLength(4);
	});

	it('start `~`: begins in the home of the user and still goes up to root; every step is transient, the answer is logged', async () => {
		const transport = withDeploy(createFakeTransport()
			.on(listingOf('/home/deploy'), { stdout: record('d', 'backups') })
			.on(listingOf('/home'), { stdout: record('d', 'deploy') })
			.on(listingOf('/'), { stdout: record('d', 'home') + record('d', 'etc') }));
		const interaction = scriptedInteraction([select('up'), select('up'), select('directory:etc'), select('here')]);
		const { ctx, events } = createTestContext({ transport, interaction, hostName: 'web1' });

		expect(await file(ctx).pick({ ...PickOnHost, root: '/', start: '~' })).toBe('/etc');

		const questions = interaction.requests.map(({ request }) => request);

		expect(questions.map(({ message }) => message)).toEqual([
			'What to download: /home/deploy',
			'What to download: /home',
			'What to download: /',
			'What to download: /etc',
		]);
		expect(questions.every((question) => 'transient' in question && question.transient)).toBe(true);
		expect(questions[2]).toMatchObject({ options: [{ value: 'here' }, { value: 'directory:etc' }, { value: 'directory:home' }] });
		expect(events.some((event) => event.type === 'log' && event.message === 'What to download: /etc')).toBe(true);
		// the home comes from the facts: no command of its own, only the 14 commands of the facts and the listings
		expect(transport.scripts().filter((script) => !script.startsWith('find -H '))).toHaveLength(14);
	});

	it.each([
		['outside root', '/opt/app', { stdout: 'deploy:x:1000:1000::/home/deploy:/bin/bash\n' }],
		['a home outside root', '~/backups', { stdout: 'deploy:x:1000:1000::/home/deploy:/bin/bash\n' }],
		['an unknown home', '~', { exitCode: 2 }],
		['a relative start', 'srv', { stdout: 'deploy:x:1000:1000::/home/deploy:/bin/bash\n' }],
	])('start: %s — begins at root', async (_, start, user) => {
		const transport = answerFacts(createFakeTransport().on(listingOf('/srv'), { stdout: record('d', 'data') }), { invokingUser: user });
		const interaction = scriptedInteraction([select('here')]);
		const { ctx } = createTestContext({ transport, interaction, hostName: 'web1' });

		expect(await file(ctx).pick({ ...PickOnHost, start })).toBe('/srv');
	});

	it('chooses a file; the filter hides other files, not folders', async () => {
		const transport = createFakeTransport().on(listingOf('/srv'), {
			stdout: record('d', 'old') + record('f', 'app.sql') + record('f', 'notes.txt'),
		});
		const interaction = scriptedInteraction([select('file:app.sql')]);
		const { ctx } = createTestContext({ transport, interaction, hostName: 'web1' });

		expect(await file(ctx).pick({ ...PickOnHost, kind: 'file', filter: ['.sql'] })).toBe('/srv/app.sql');
		expect(interaction.requests[0].request).toMatchObject({ options: [{ value: 'directory:old' }, { value: 'file:app.sql' }] });
	});

	it('cannot go above root: `..` is not offered there', async () => {
		const transport = createFakeTransport().on(listingOf('/srv'), { stdout: record('f', 'a') });
		const interaction = scriptedInteraction([select('up')]);
		const { ctx } = createTestContext({ transport, interaction, hostName: 'web1' });

		await expect(file(ctx).pick(PickOnHost)).rejects.toThrow('"up" is not an option');
	});

	it('an unreadable folder is a warning and the question goes back to its parent', async () => {
		const transport = createFakeTransport()
			.on(listingOf('/srv/secret'), { exitCode: 1, stderr: `find: '/srv/secret': Permission denied` })
			.on(listingOf('/srv'), { stdout: record('d', 'secret') });
		const interaction = scriptedInteraction([select('directory:secret'), select('here')]);
		const { ctx, events } = createTestContext({ transport, interaction, hostName: 'web1' });

		expect(await file(ctx).pick(PickOnHost)).toBe('/srv');
		expect(events).toContainEqual(expect.objectContaining({
			type: 'log',
			message: {
				code: 'operations.file.pick-unreadable',
				params: { directory: '/srv/secret', detail: expect.stringContaining('Permission denied') },
			},
		}));
	});

	it('an unreadable root fails', async () => {
		const transport = createFakeTransport().on(listingOf('/srv'), { exitCode: 1, stderr: `find: '/srv': No such file or directory` });
		const { ctx } = createTestContext({ transport, interaction: scriptedInteraction([]), hostName: 'web1' });

		await expect(file(ctx).pick(PickOnHost)).rejects.toMatchObject({
			code: 'operations.file.pick-unreadable-root',
			details: { root: '/srv', detail: `find: '/srv': No such file or directory` },
		});
	});

	it('without a terminal: InteractionRequiredError with the hint, nothing runs on the host', async () => {
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ transport, hostName: 'web1' });

		const error = await file(ctx).pick(PickOnHost).catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(InteractionRequiredError);
		expect(error).toMatchObject({ details: { hint: 'Pass --var path' } });
		expect(transport.calls).toEqual([]);
	});
});

describe('file.pick on this machine', () => {
	it('reads the folders with node:fs, no command runs; symlinks are not followed, odd names are kept', async () => {
		const directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-pick-'));
		const localTransport = createFakeTransport();
		const interaction = scriptedInteraction([select('directory:dumps'), select('file:app.dump')]);
		const { ctx } = createTestContext({ localTransport, interaction });

		try {
			await mkdir(path.join(directory, 'dumps'));
			await writeFile(path.join(directory, 'dumps', 'app.dump'), 'dump');
			await writeFile(path.join(directory, 'dumps', 'line\nbreak'), '');
			await symlink('/etc/hosts', path.join(directory, 'dumps', 'hosts-link'));
			// created within one millisecond: the times are set, so that «the newest first» is not left to chance
			await lutimes(path.join(directory, 'dumps', 'hosts-link'), 1_760_000_000, 1_760_000_000);
			await utimes(path.join(directory, 'dumps', 'app.dump'), 1_750_000_000, 1_750_000_000);
			await utimes(path.join(directory, 'dumps', 'line\nbreak'), 1_700_000_000, 1_700_000_000);

			expect(await file(ctx).pick({ ...PickOnHost, where: 'local', root: directory, kind: 'file' }))
				.toBe(path.join(directory, 'dumps', 'app.dump'));
			expect(interaction.requests[1].request).toMatchObject({
				options: [
					{ value: 'up' },
					{ value: 'file:hosts-link', label: 'hosts-link → /etc/hosts' },
					{ value: 'file:app.dump', label: 'app.dump', hint: expect.stringMatching(/^4 B · /) },
					{ value: 'file:line\nbreak' },
				],
			});
			expect(localTransport.calls).toEqual([]);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it('`~` is the home of this user', async () => {
		const interaction = scriptedInteraction([select('here')]);
		const { ctx } = createTestContext({ localTransport: createFakeTransport(), interaction });

		expect(await file(ctx).pick({ ...PickOnHost, where: 'local', root: path.dirname(os.homedir()), start: '~' }))
			.toBe(os.homedir());
	});

	it('an unreadable folder is a warning and the question goes back to its parent', async () => {
		const directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-pick-'));
		const interaction = scriptedInteraction([select('directory:locked'), select('here')]);
		const { ctx, events } = createTestContext({ localTransport: createFakeTransport(), interaction });

		try {
			await mkdir(path.join(directory, 'locked'), { mode: 0o000 });

			expect(await file(ctx).pick({ ...PickOnHost, where: 'local', root: directory })).toBe(directory);
			expect(events).toContainEqual(expect.objectContaining({
				type: 'log',
				message: {
					code: 'operations.file.pick-unreadable',
					params: expect.objectContaining({ detail: expect.stringContaining('EACCES') }),
				},
			}));
		} finally {
			await chmod(path.join(directory, 'locked'), 0o700);
			await rm(directory, { recursive: true, force: true });
		}
	});
});
