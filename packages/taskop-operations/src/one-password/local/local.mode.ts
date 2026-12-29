import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import pLimit from 'p-limit';
import { defineOperation, local, maskSecret, runMemo } from 'taskop-core';
import type { AnyContext, CommandOptions, CommandTag, LocalSecretKey, RunContext, SecretValue } from 'taskop-core';
import { globSync } from 'tinyglobby';

import { OperationError } from '../../shared/index.ts';

import type { OnePasswordReadFailure } from '../../shared/index.ts';
import type { OnePasswordTemplate } from '../one-password.types.ts';
import { readTemplate, renderTemplate, toFilePath } from '../template-references.utils.ts';

import type {
	LocalKeyOptions,
	LocalLazyOptions,
	LocalOnePassword,
	LocalOnePasswordApi,
	LocalOnePasswordKey,
	LocalPlainKey,
	LocalTemplatesOptions,
	OnePasswordLocalOptions,
} from './local.types.ts';

const ReadConcurrency = 4;

// `SecretValue` for secret keys, a plain string for keys declared with `secret: false`
type LoadedValues = ReadonlyMap<string, string>;

const injectMarker = (index: number): string => `<<taskop-inject:${index}>>`;

const injectTemplate = (declared: readonly string[]): string => {
	const references = declared.map((reference, index) => `${injectMarker(index)}{{ ${reference} }}`).join('');

	return `${references}${injectMarker(declared.length)}`;
};

// The values between the markers; `undefined` when a marker is not in the output exactly once (a value contains it).
const cutInjected = (output: string, count: number): string[] | undefined => {
	const markers = Array.from({ length: count + 1 }, (_, index) => injectMarker(index));
	const unique = markers.every((text) => output.indexOf(text) !== -1 && output.indexOf(text) === output.lastIndexOf(text));

	if (!unique) {
		return undefined;
	}

	return markers
		.slice(0, count)
		.map((marker, index) => {
			const start = output.indexOf(marker) + marker.length;

			return output.slice(start, output.indexOf(markers[index + 1]));
		});
};

// `op` from PATH, signed in through the desktop app: values are read on the client
export const createLocalOnePassword = ({ name, account }: OnePasswordLocalOptions): LocalOnePassword => {
	const cacheKey = Symbol(`one-password:${name}`);
	const lazyCacheKey = Symbol(`one-password:${name}:lazy`);
	const signedInKey = Symbol(`one-password:${name}:signed-in`);
	const references = new Set<string>();
	// read with the others, but never masked; a reference that is also declared secret or used in a template stays secret
	const plainReferences = new Set<string>();
	// what the preload reads: references of the keys and templates declared without `lazy`
	const eagerReferences = new Set<string>();
	const templateContents = new Map<OnePasswordTemplate, { readonly content: string; readonly lazy: boolean }>();
	const accountArguments = account === undefined ? [] : ['--account', account];

	const op = (ctx: AnyContext, options: CommandOptions = {}): CommandTag => (
		local(ctx, { readOnly: true, quiet: true, nothrow: true, ...options })
	);

	// Only the exit codes matter. stdout stays out of events and the log: `whoami` prints the email and the user id,
	// `signin` without the desktop app prints a session token.
	const ensureSignedIn = async (ctx: AnyContext): Promise<void> =>
		runMemo(ctx)
			.getOrSet(signedInKey, async () => {
				const whoami = await op(ctx, { secretStdout: true })`op ${['whoami', ...accountArguments]}`;

				if (whoami.exitCode === 0) {
					return;
				}

				// with the desktop app integration `op signin` asks for biometrics once per session
				const signin = await op(ctx, { secretStdout: true })`op ${['signin', ...accountArguments]}`;

				if (signin.exitCode !== 0) {
					const detail = (signin.stderr || whoami.stderr).trim();

					throw new OperationError('operations.one-password.not-signed-in', { name, detail });
				}
			});

	const templateReferences = (): string[] => [...templateContents.keys()].flatMap((template) => template.references);

	const isPlain = (reference: string): boolean => (
		plainReferences.has(reference) && !references.has(reference) && !templateReferences().includes(reference)
	);

	const toLoaded = (ctx: AnyContext, reference: string, value: string): [string, string] => (
		[reference, isPlain(reference) ? value : maskSecret(ctx, value)]
	);

	const readReference = async (ctx: AnyContext, reference: string): Promise<OnePasswordReadFailure | [string, string]> => {
		// `secretStdout`: the value must not reach events before `maskSecret` registers it
		const result = await op(ctx, { secretStdout: true })`op ${['read', '--no-newline', ...accountArguments, '--', reference]}`;

		if (result.exitCode !== 0) {
			return { code: 'operations.one-password.read-failed', params: { reference, detail: result.stderr.trim() } };
		}

		return toLoaded(ctx, reference, result.stdout);
	};

	// One `op inject` for every reference: each `op` call costs ~1.5 s with the desktop app, however small. Values may
	// hold new lines and quotes, so they are cut out between markers instead of being parsed. A marker that is not in
	// the output exactly once (a value contains it) would cut a value short without a word — the separate reads then.
	// `undefined` — inject failed (a missing key fails it whole): the separate reads say which keys are missing.
	const injectAll = async (ctx: AnyContext, declared: readonly string[]): Promise<LoadedValues | undefined> => {
		// A file, not stdin: `op inject` checks stdin as it starts and fails with «expected data on stdin but none found»
		// before the pipe is written. The template holds only references, no values.
		const directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-inject-'));
		const templatePath = path.join(directory, 'template');

		await writeFile(templatePath, injectTemplate(declared), { mode: 0o600 });

		// `secretStdout`: the values must not reach events before `maskSecret` registers them
		const result = await op(ctx, { secretStdout: true })`op ${['inject', ...accountArguments, '-i', templatePath]}`
			.finally(async () => rm(directory, { recursive: true, force: true }));

		if (result.exitCode !== 0) {
			return undefined;
		}

		const values = cutInjected(result.stdout, declared.length);

		if (values === undefined) {
			return undefined;
		}

		return new Map(declared.map((reference, index) => toLoaded(ctx, reference, values[index])));
	};

	// one `op read` per reference: slower, but the error names every missing key
	const readEach = async (ctx: AnyContext, wanted: readonly string[]): Promise<LoadedValues> => {
		const limit = pLimit(ReadConcurrency);
		// settled, not `Promise.all`: an abort or a broken transport must not leave the other reads running unawaited
		const settled = await Promise.allSettled(
			wanted
				.map(async (reference) =>
					limit(async () => readReference(ctx, reference))),
		);
		const rejected = settled.find((result) => result.status === 'rejected');

		// not a failure of `op`, but of the run itself: rethrown as it is, its class and an abort kept
		if (rejected) {
			throw rejected.reason;
		}

		const results = settled.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
		const failures = results.flatMap((result) => (Array.isArray(result) ? [] : [result]));

		if (failures.length > 0) {
			throw new OperationError('operations.one-password.load-failed', { name, failures });
		}

		return new Map(results.flatMap((result) => (Array.isArray(result) ? [result] : [])));
	};

	const loadReferences = async (ctx: AnyContext, wanted: readonly string[]): Promise<LoadedValues> => {
		await ensureSignedIn(ctx);

		const injected = await injectAll(ctx, wanted);

		if (injected) {
			return injected;
		}

		return readEach(ctx, wanted);
	};

	// Every key and template reference declared without `lazy` at once, the first time any of them is needed.
	const loadAll = async (ctx: AnyContext): Promise<LoadedValues> =>
		runMemo(ctx)
			.getOrSet(cacheKey, async () => loadReferences(ctx, [...eagerReferences]));

	// References of a lazy key or template: those not read yet in this run, in one call, kept to the end of the run.
	const loadLazy = async (ctx: AnyContext, wanted: readonly string[]): Promise<LoadedValues> => {
		const cache = runMemo(ctx).getOrSet(lazyCacheKey, () => new Map<string, Promise<string | undefined>>());
		const missing = [...new Set(wanted)].filter((reference) => !cache.has(reference));

		if (missing.length > 0) {
			const loading = loadReferences(ctx, missing);

			missing.forEach((reference) => {
				cache.set(reference, loading.then((values) => values.get(reference)));
			});
		}

		return new Map((await Promise.all(wanted.map(async (reference) => [reference, await cache.get(reference)] as const)))
			.flatMap(([reference, value]) => (value === undefined ? [] : [[reference, value] as const])));
	};

	const loadDeclared = async (ctx: AnyContext, wanted: readonly string[], lazy: boolean): Promise<LoadedValues> => (
		lazy ? loadLazy(ctx, wanted) : loadAll(ctx)
	);

	const readDeclared = async (ctx: AnyContext, reference: string, lazy: boolean): Promise<string> => {
		const value = (await loadDeclared(ctx, [reference], lazy)).get(reference);

		if (value === undefined) {
			throw new OperationError('operations.one-password.declared-late', { name, reference });
		}

		return value;
	};

	const declareKey = (reference: string, { secret = true, lazy = false }: LocalKeyOptions = {}): LocalPlainKey | LocalSecretKey => {
		const label = `${name}:${reference}`;

		if (!lazy) {
			eagerReferences.add(reference);
		}

		if (!secret) {
			plainReferences.add(reference);

			return { label, read: async (ctx) => readDeclared(ctx, reference, lazy) };
		}

		references.add(reference);

		// every value of a secret reference went through `maskSecret` in `readReference`
		return { label, read: async (ctx) => (await readDeclared(ctx, reference, lazy)) as SecretValue } satisfies LocalSecretKey;
	};

	const key = declareKey as LocalOnePasswordKey;

	const template = (filePath: string | URL, { lazy = false }: LocalLazyOptions = {}): OnePasswordTemplate => {
		const { template: declared, content } = readTemplate(filePath);

		templateContents.set(declared, { content, lazy });

		if (!lazy) {
			declared.references.forEach((reference) => eagerReferences.add(reference));
		}

		return declared;
	};

	const templates = (pattern: string, { cwd, lazy }: LocalTemplatesOptions = {}): OnePasswordTemplate[] =>
		globSync(pattern, { cwd: toFilePath(cwd ?? '.'), absolute: true })
			.sort()
			.map((filePath) => template(filePath, { lazy }));

	return defineOperation((ctx: AnyContext): LocalOnePasswordApi => ({
		render: async (declared, { transform } = {}): Promise<SecretValue> => {
			const entry = templateContents.get(declared);

			if (entry === undefined) {
				throw new OperationError('operations.one-password.undeclared-template', { name, path: declared.path });
			}

			const values = await loadDeclared(ctx, declared.references, entry.lazy);
			const text = transform ? transform(entry.content) : entry.content;

			// every value is already masked; the whole result is masked too, so the rendered file never shows up in the log
			return maskSecret(ctx, renderTemplate(text, values));
		},
	}), {
		name,
		key,
		template,
		templates,
		run: async (ctx: RunContext): Promise<void> => {
			await loadAll(ctx);
		},
	});
};
