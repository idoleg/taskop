import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir, userInfo } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { afterEach, describe, expect, it } from 'vitest';

import { toScript } from '../../shell/index.ts';

import { fileReplace, fileWrite } from './file-change.ts';
import { filesCopy, filesMove } from './file-tree.ts';

const execFileAsync = promisify(execFile);

// as the core runs a script; rejects on a non-zero exit code
const runBash = async (script: string): Promise<string> => (
	(await execFileAsync('bash', ['-c', `set -euo pipefail; ${script}`])).stderr
);

describe('fileWrite and fileReplace', () => {
	it('write through stdin, mode and owner only when given', () => {
		expect(fileWrite.build({ path: '/etc/.app.taskop-1', mode: '0600', owner: 'root:root' }).text)
			.toBe('cat > /etc/.app.taskop-1 && chmod -- 0600 /etc/.app.taskop-1 && chown -- root:root /etc/.app.taskop-1');
		expect(fileWrite.build({ path: '/etc/.app.taskop-1' }).text).toBe('cat > /etc/.app.taskop-1');
	});

	it('backs up the original before the atomic mv', () => {
		expect(fileReplace.build({ source: '/etc/.app.taskop-1', target: '/etc/app', backup: '/etc/app.bak' }).text)
			.toBe('if [ -e /etc/app ]; then cp -a -- /etc/app /etc/app.bak; fi &&\nmv -f -- /etc/.app.taskop-1 /etc/app');
		expect(fileReplace.build({ source: '/etc/.app.taskop-1', target: '/etc/app' }).text).toBe('mv -f -- /etc/.app.taskop-1 /etc/app');
	});
});

describe('filesCopy', () => {
	// `cp --parents` is GNU: the hosts are Debian, so the script is not run on this machine
	it('recreates the copy, then copies the files with their directories', () => {
		expect(filesCopy.build({ from: '/srv/app', to: '/srv/.app.taskop-staging', paths: ['a b/c.yml'] }).text)
			.toBe([
				'rm -rf -- /srv/.app.taskop-staging && mkdir -p -- /srv/.app.taskop-staging',
				`cd -- /srv/app && cp -a --parents -- 'a b/c.yml' /srv/.app.taskop-staging/`,
			].join(' && '));
		expect(filesCopy.build({ from: '/srv/app', to: '/srv/.s', paths: [] }).text).toBe('rm -rf -- /srv/.s && mkdir -p -- /srv/.s');
	});
});

describe('filesMove through bash', () => {
	let root = '';

	afterEach(async () => {
		await rm(root, { recursive: true, force: true });
	});

	it('moves every file into place, creating directories, and removes the source directory', async () => {
		root = await mkdtemp(path.join(tmpdir(), 'taskop-tree-'));

		const target = path.join(root, 'tree with space');
		const staging = path.join(root, '.staging');

		await mkdir(target);
		await writeFile(path.join(target, 'data.json'), 'untouched');
		await mkdir(path.join(staging, 'nested dir'), { recursive: true });
		await writeFile(path.join(staging, 'nested dir', `it's.yml`), 'new');
		await writeFile(path.join(staging, 'top.yml'), 'top');

		const stderr = await runBash(toScript(filesMove.build({ from: staging, to: target, paths: [`nested dir/it's.yml`, 'top.yml'] })));

		expect(stderr).toBe('');
		expect(await readFile(path.join(target, 'nested dir', `it's.yml`), 'utf8')).toBe('new');
		expect(await readFile(path.join(target, 'data.json'), 'utf8')).toBe('untouched');
		expect((await readdir(root)).sort()).toEqual(['tree with space']);
	});

	it('with an owner: chowns the given directories, not recursively', async () => {
		root = await mkdtemp(path.join(tmpdir(), 'taskop-tree-'));

		const target = path.join(root, 'app');
		const staging = path.join(root, '.staging');
		const owner = userInfo().username;

		await mkdir(path.join(staging, 'beszel', 'conf'), { recursive: true });
		await writeFile(path.join(staging, 'beszel', 'conf', 'a.yml'), 'a');

		const command = filesMove.build({
			from: staging,
			to: target,
			paths: ['beszel/conf/a.yml'],
			owner,
			ownedDirectories: [target, `${target}/beszel`],
		});

		expect(command.text).toContain(`chown -- ${owner} ${target} ${target}/beszel\n`);
		// chown to the current user needs no root, so the whole script really runs
		await runBash(toScript(command));
		expect(await readFile(path.join(target, 'beszel', 'conf', 'a.yml'), 'utf8')).toBe('a');
	});
});
