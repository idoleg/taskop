import { createFakeTransport, createTestContext } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { pathExists } from 'taskop-shell';
import { matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { pointSymlink, readSymlink } from './symlink-commands.ts';
import { symlink } from './symlink.ts';

const CurrentPath = '/srv/app/current';

// `readlink` and `test -e` exit with 1 when nothing is at the path
const hostWithoutLink = (): FakeTransport =>
	createFakeTransport()
		.on(matches(readSymlink), { exitCode: 1 })
		.on(matches(pathExists), { exitCode: 1 });

// a real directory: not a symlink, but something is there
const hostWithDirectory = (): FakeTransport =>
	createFakeTransport()
		.on(matches(readSymlink), { exitCode: 1 })
		.on(matches(pathExists), { exitCode: 0 });

const hostWithLink = (target: string): FakeTransport =>
	createFakeTransport().on(matches(readSymlink), { stdout: `${target}\n` });

describe('readSymlink', () => {
	it('gives the target as written in the link, or null', () => {
		expect(readSymlink.parse({ stdout: 'releases/1.0.0\n', stderr: '', exitCode: 0 }, CurrentPath)).toBe('releases/1.0.0');
		expect(readSymlink.parse({ stdout: '', stderr: '', exitCode: 1 }, CurrentPath)).toBeNull();
	});

	it('puts the path after `--`, so a path starting with `-` is not an option', () => {
		expect(readSymlink.build('-current').text).toMatch(/^readlink -- \S*-current/);
	});
});

describe('symlink(ctx).points', () => {
	it('creates a missing link', async () => {
		const transport = hostWithoutLink();
		const { ctx } = createTestContext({ transport });

		const result = await symlink(ctx).points({ path: CurrentPath, target: 'releases/1.0.0' });

		expect(result.status).toBe('changed');
		expect(transport.scripts().filter(matches(pointSymlink))).toEqual([`ln -sfn -- releases/1.0.0 ${CurrentPath}`]);
	});

	it('leaves a link that already points at the target: ok, nothing changed', async () => {
		const transport = hostWithLink('releases/1.0.0');
		const { ctx } = createTestContext({ transport });

		const result = await symlink(ctx).points({ path: CurrentPath, target: 'releases/1.0.0' });

		expect(result.status).toBe('ok');
		expect(transport.scripts().some(matches(pointSymlink))).toBe(false);
	});

	it('refuses a directory in the way instead of linking inside it', async () => {
		const transport = hostWithDirectory();
		const { ctx } = createTestContext({ transport });

		await expect(symlink(ctx).points({ path: CurrentPath, target: 'releases/1.0.0' })).rejects.toThrow('is not a symlink');
		expect(transport.scripts().some(matches(pointSymlink))).toBe(false);
	});

	it('check mode with diff: would-change, the old target against the new one, nothing changed', async () => {
		const transport = hostWithLink('releases/1.0.0');
		const { ctx } = createTestContext({ transport, mode: { check: true, diff: true } });

		const result = await symlink(ctx).points({ path: CurrentPath, target: 'releases/1.1.0' });

		expect(result.status).toBe('would-change');
		expect(result.diff?.hunks[0]?.lines).toEqual(['-releases/1.0.0', '+releases/1.1.0']);
		expect(transport.scripts().some(matches(pointSymlink))).toBe(false);
	});
});
