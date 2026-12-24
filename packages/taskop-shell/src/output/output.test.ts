import { Type } from 'typebox';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { knownValue } from './known-value.ts';
import { OutputFormatError } from './output-format-error.ts';
import { outputLines } from './output-lines.ts';
import { parseJson } from './parse-json.ts';
import { parseKeyValue, parseKeyValueBlocks, parseKeyValueEntries } from './parse-key-value.ts';
import { parseRows } from './parse-rows.ts';

const toEntries = (values: Map<string, string>): [string, string][] => [...values];

const thrownBy = (run: () => unknown): unknown => {
	try {
		run();
	} catch (error) {
		return { ...error as object, message: (error as Error).message };
	}

	return undefined;
};

//// Lines

describe('outputLines', () => {
	it('drops blank lines and understands CRLF', () => {
		expect(outputLines('first\r\n\r\n  \nsecond\n')).toEqual(['first', 'second']);
	});
});

//// JSON

describe('parseJson', () => {
	const Unit = Type.Object({ name: Type.String(), load: Type.Optional(Type.Number()) });

	it('parses a document by the schema', () => {
		expect(parseJson('{"name":"docker"}\n', Unit)).toEqual({ name: 'docker' });
	});

	it('parses JSON Lines, skipping blank lines', () => {
		expect(parseJson('{"name":"a"}\n\r\n{"name":"b"}\n', Unit, { lines: true })).toEqual([{ name: 'a' }, { name: 'b' }]);
	});

	it('names the path of a mismatch and not the value', () => {
		const parse = (): unknown => parseJson('{"name":"very-secret","load":"very-secret"}', Unit);

		expect(parse).toThrow(OutputFormatError);
		expect(parse).toThrow(expect.objectContaining({
			code: 'shell.output.schema',
			details: { line: undefined, errors: '/load: must be number' },
		}));
		expect(JSON.stringify(thrownBy(parse))).not.toContain('very-secret');
	});

	it('names the root of a mismatch', () => {
		expect(() => parseJson('[]', Unit)).toThrow(expect.objectContaining({ details: { line: undefined, errors: '/: must be object' } }));
	});

	it('does not quote output that is not JSON', () => {
		const parse = (): unknown => parseJson('very-secret', Unit);

		expect(parse).toThrow(OutputFormatError);
		expect(parse).toThrow(expect.objectContaining({ code: 'shell.output.not-json' }));
		expect(JSON.stringify(thrownBy(parse))).not.toContain('very-secret');
	});

	it('names the line of JSON Lines', () => {
		expect(() => parseJson('{"name":"a"}\n{"name":1}', Unit, { lines: true }))
			.toThrow(expect.objectContaining({ code: 'shell.output.schema', details: expect.objectContaining({ line: 2 }) }));
		expect(() => parseJson('{"name":"a"}\n\nbroken', Unit, { lines: true }))
			.toThrow(expect.objectContaining({ code: 'shell.output.not-json', details: { line: 3 } }));
	});
});

//// Key and value

describe('parseKeyValue', () => {
	it('parses lines, skipping those without the separator', () => {
		expect(toEntries(parseKeyValue('ActiveState=active\nnoise\nSubState=running\n')))
			.toEqual([['ActiveState', 'active'], ['SubState', 'running']]);
	});

	it('takes only the first separator', () => {
		expect(parseKeyValue('ExecStart=/bin/sh a=b').get('ExecStart')).toBe('/bin/sh a=b');
	});

	it('removes double and single quotes', () => {
		expect(toEntries(parseKeyValue(`NAME="Debian GNU/Linux"\nID='debian'\nVERSION=12\nODD="a'`)))
			.toEqual([['NAME', 'Debian GNU/Linux'], ['ID', 'debian'], ['VERSION', '12'], ['ODD', `"a'`]]);
	});

	it('skips comments and understands CRLF', () => {
		expect(toEntries(parseKeyValue('# GRUB_TIMEOUT=5\r\n\r\nGRUB_TIMEOUT=1\r\n'))).toEqual([['GRUB_TIMEOUT', '1']]);
	});

	it('keeps an empty value', () => {
		expect(parseKeyValue('ID=\n').get('ID')).toBe('');
	});

	it('a repeated key keeps the last value', () => {
		expect(parseKeyValue('key=1\nkey=2').get('key')).toBe('2');
	});

	it('takes another separator', () => {
		expect(parseKeyValue('MemTotal:   1024 kB', { separator: ':' }).get('MemTotal')).toBe('1024 kB');
	});

	it('entries keep every repeat in order', () => {
		expect(parseKeyValueEntries('addr=1\nroute=2\naddr=3')).toEqual([['addr', '1'], ['route', '2'], ['addr', '3']]);
	});
});

describe('parseKeyValueBlocks', () => {
	it('splits on blank lines', () => {
		expect(parseKeyValueBlocks('Id=a\nActive=yes\n\nId=b\r\n\r\n\nId=c\n').map(toEntries))
			.toEqual([[['Id', 'a'], ['Active', 'yes']], [['Id', 'b']], [['Id', 'c']]]);
	});

	it('gives nothing for an empty output', () => {
		expect(parseKeyValueBlocks('\n\n')).toEqual([]);
	});
});

//// Rows

describe('parseRows', () => {
	it('splits by tabs by default and keeps empty fields', () => {
		expect(parseRows('api\t\tup\n', ['name', 'health', 'state'])).toEqual([{ name: 'api', health: '', state: 'up' }]);
	});

	it('the last column takes the rest of the row', () => {
		expect(parseRows('a\tb\tc\td', ['first', 'rest'])).toEqual([{ first: 'a', rest: 'b\tc\td' }]);
		expect(parseRows('  ssh.service   active  Open SSH  server  \n', ['unit', 'state', 'description'], { separator: 'whitespace' }))
			.toEqual([{ unit: 'ssh.service', state: 'active', description: 'Open SSH  server' }]);
	});

	it('skips the header and blank lines', () => {
		expect(parseRows('Name Size\n\r\nroot 10\r\n', ['name', 'size'], { separator: 'whitespace', skipHeader: true }))
			.toEqual([{ name: 'root', size: '10' }]);
	});

	it('records through NUL hold any characters', () => {
		expect(parseRows('644\ta\nb\x00755\tc d\x00', ['mode', 'path'], { separator: '\0' }))
			.toEqual([{ mode: '644', path: 'a\nb' }, { mode: '755', path: 'c d' }]);
	});

	it.each([
		['\t', 'a\tb\n\nc\n'],
		['whitespace', 'a b\n\nc\n'],
	] as const)('a short row with %j is an error with its number and not its text', (separator, stdout) => {
		const parse = (): unknown => parseRows(stdout, ['first', 'second'], { separator });

		expect(parse).toThrow(OutputFormatError);
		expect(parse).toThrow(expect.objectContaining({ code: 'shell.output.few-fields', details: { line: 3, columns: 2 } }));
	});

	it('gives nothing for an empty output', () => {
		expect(parseRows('', ['first'])).toEqual([]);
	});
});

//// Known values

describe('knownValue', () => {
	it('keeps a known value and turns a new one into `unknown`', () => {
		expect(knownValue('active', ['active', 'inactive'])).toBe('active');
		expect(knownValue('refreshing', ['active', 'inactive'])).toBe('unknown');
		expectTypeOf(knownValue('active', ['active', 'inactive'])).toEqualTypeOf<'active' | 'inactive' | 'unknown'>();
	});
});
