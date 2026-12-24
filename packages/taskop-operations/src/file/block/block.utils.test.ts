import { describe, expect, it } from 'vitest';

import { applyBlock } from './block.utils.ts';

const Hosts = '127.0.0.1 localhost\n';
const Block = '# BEGIN taskop: lan\n192.168.1.10 edge\n# END taskop: lan\n';

describe('applyBlock', () => {
	it('present: appends a missing block with markers', () => {
		expect(applyBlock(Hosts, { path: '/etc/hosts', name: 'lan', content: '192.168.1.10 edge\n' })).toBe(`${Hosts}${Block}`);
		expect(applyBlock('no-newline', { path: '/etc/hosts', name: 'lan', content: '192.168.1.10 edge' }))
			.toBe(`no-newline\n${Block}`);
		expect(applyBlock('', { path: '/etc/hosts', name: 'empty' })).toBe('# BEGIN taskop: empty\n# END taskop: empty\n');
	});

	it('present: keeps the same block, replaces the content between the markers', () => {
		const content = `${Hosts}${Block}::1 localhost\n`;

		expect(applyBlock(content, { path: '/etc/hosts', name: 'lan', content: '192.168.1.10 edge' })).toBe(content);
		expect(applyBlock(content, { path: '/etc/hosts', name: 'lan', content: '192.168.1.10 edge\n192.168.1.11 nas\n' }))
			.toBe(`${Hosts}# BEGIN taskop: lan\n192.168.1.10 edge\n192.168.1.11 nas\n# END taskop: lan\n::1 localhost\n`);
	});

	it('blocks with different names live side by side; custom comment prefix', () => {
		const withLan = applyBlock(Hosts, { path: '/etc/hosts', name: 'lan', content: 'a' });

		expect(applyBlock(withLan, { path: '/etc/hosts', name: 'vpn', content: 'b' }))
			.toBe(`${withLan}# BEGIN taskop: vpn\nb\n# END taskop: vpn\n`);
		expect(applyBlock('x = 1\n', { path: '/etc/app.ini', name: 'taskop', content: 'y = 2', comment: ';' }))
			.toBe('x = 1\n; BEGIN taskop: taskop\ny = 2\n; END taskop: taskop\n');
	});

	it('absent: removes the block with its markers, keeps the content without it', () => {
		expect(applyBlock(`${Hosts}${Block}::1 localhost\n`, { path: '/etc/hosts', name: 'lan', state: 'absent' }))
			.toBe(`${Hosts}::1 localhost\n`);
		expect(applyBlock(Hosts, { path: '/etc/hosts', name: 'lan', state: 'absent' })).toBe(Hosts);
	});

	it('fails on a broken block, a bad name and markers inside the content', () => {
		expect(() => applyBlock(`${Hosts}# BEGIN taskop: lan\nx\n`, { path: '/etc/hosts', name: 'lan', content: 'x' }))
			.toThrow(expect.objectContaining({
				code: 'operations.file.block-begin-without-end',
				details: { path: '/etc/hosts', begin: '# BEGIN taskop: lan', end: '# END taskop: lan' },
			}));
		expect(() => applyBlock('# END taskop: lan\n', { path: '/etc/hosts', name: 'lan', state: 'absent' }))
			.toThrow(expect.objectContaining({ code: 'operations.file.block-end-without-begin' }));
		expect(() => applyBlock(Hosts, { path: '/etc/hosts', name: 'a\nb' }))
			.toThrow(expect.objectContaining({ code: 'operations.file.block-invalid-name', details: { name: 'a\nb' } }));
		expect(() => applyBlock(Hosts, { path: '/etc/hosts', name: 'lan', content: '# END taskop: lan' }))
			.toThrow(expect.objectContaining({ code: 'operations.file.block-content-markers', details: { name: 'lan' } }));
	});
});
