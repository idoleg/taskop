# Shell safety: writing commands that can't be injected

How to put values into commands so that they stay data: the two forms of a command, recipes for the usual cases, what
taskop guarantees, what it checks, and the forms that stay dangerous and are yours to avoid. It applies to `remote`
and `local` of the core and to `rawShell` of `taskop-shell`, which both are built on
([execution-and-transports.md](execution-and-transports.md#commands)).

The code: [`shell-template.ts`](../packages/taskop-shell/src/shell/shell-template.ts) (the two forms),
[`to-script.ts`](../packages/taskop-shell/src/shell/to-script.ts) (what runs),
[`shell-context.ts`](../packages/taskop-shell/src/shell/shell-context.ts) (the check of where a value lands),
[`shell-quote.ts`](../packages/taskop-shell/src/shell/shell-quote.ts) (quoting).

## The short version

- **The template text is code, every `${}` is data.** Put everything that varies — vars, facts, files, another
  command's output, what a person typed — in as `${}`, never by building a string yourself.
- **Many values and no shell syntax? Use the array form**: there is no shell syntax in it to get wrong.
- **Keep values plain arguments** of a command named in the template. Never put a string where the shell evaluates it:
  `$((…))`, `let`, a subscript, `eval`, the script of `sh -c`.
- **Compute in TypeScript**: numbers, conditions, paths. Pass the result.
- **Put `--` before values** where the program takes it, so a value like `-rf` isn't read as an option.
- **`raw()` only for code you wrote.** It is the one way around all of this.
- Prefer a catalog command (`invoke`) or an operation to a hand-written command.

## Two forms of a command

As `CMD` in a Dockerfile, a command can be written as shell code or as an array of its words. Both work the same in
`remote`, `local` and `rawShell`, take the same options, show the same in the log and return the same result:

```ts
// a template: shell code with values in it
await remote(ctx)`docker run -d --name ${name} -- ${image}`;
await local(ctx)`git -C ${directory} rev-parse HEAD`;

// an array: the program and its arguments, no shell code at all
await remote(ctx)(['docker', 'run', '-d', '--name', name, '--', image]);
await local(ctx)(['git', '-C', directory, 'rev-parse', 'HEAD']);

// options go in the same place
await remote(ctx, { readOnly: true })(['test', '-d', directory]);

// a command to pass on: to a `build` function, `unless`, another command
const run = rawShell(['docker', 'run', '-d', '--name', name, '--', image]);
```

| | Template `` `…` `` | Array `([…])` |
|---|---|---|
| Pipes, redirects, `&&`, `$HOME`, globs | work | don't: `'\|'`, `'$HOME'`, `'*.log'` are words like any other |
| A string value | one word, wherever you put it | one word |
| Where a value may go | [not everywhere](#where-a-value-may-go) | everywhere: every item is a word |
| Best for | shell syntax with a few values | one program with many values, or arguments built at run time |

An item of an array takes what `${}` takes: a string or a number is one word, a nested array several, a `RawShell` goes
in as it is. An empty array is an error (`shell.command.empty`): there is no program to run.

**For plain arguments both forms are equally safe**: in `` `docker run --name ${name} ${image}` `` and in
`['docker', 'run', '--name', name, image]` a value reaches docker as the same one word. What the array adds is that
there is no shell syntax around the values: no single quotes, heredoc, `$((…))` or `a[…]=` to put one into. It doesn't
make a dangerous command safe: `eval`, `sh -c`, and builtins that evaluate their arguments, like `let`, `test -v` or
`printf -v`, do the same with a value in both forms ([below](#what-stays-dangerous)).

**The two mix.** An array inside `${}` becomes several words, so shell syntax stays in the template and the arguments
in arrays:

```ts
await remote(ctx)`${['tar', '-czf', '-', '--', directory]} | gzip > ${archive}`;

const flags = ['--restart', 'unless-stopped', ...ports.flatMap((port) => ['-p', port])];
await remote(ctx)`docker run -d ${flags} -- ${image}`;
```

The array form protects from the shell, not from the program: `['sh', '-c', value]` and `['rm', value]` with `-rf` are
as dangerous as in a template ([below](#what-stays-dangerous)).

## Recipes

| You want | Write | Not |
|---|---|---|
| a path with spaces, any string | `` remote(ctx)`cp -- ${from} ${to}` `` | quotes around it are not needed; `'${from}'` is an error |
| a value inside a longer word | `` `--name=${name}` ``, `` `"${directory}/current"` ``, `` `${user}:${group}` `` | |
| a list of arguments | `` remote(ctx)`apt-get install -y -- ${packages}` `` | `packages.join(' ')`: one word with spaces in it |
| an optional argument | `` remote(ctx)`docker compose up -d ${force ? ['--force-recreate'] : []}` `` | `force ? '--force-recreate' : ''`: an empty argument |
| a variable of the host | `` remote(ctx)`cp ${file} "$HOME/.config/"` `` | `${'$HOME'}`: the text `$HOME` |
| the output of a host command | `` remote(ctx)`kill -- "$(cat ${pidFile})"` `` | |
| text into a file | `` remote(ctx, { input: text })`cat > ${path}` ``, or `file(ctx).content` | a heredoc with a value: an error |
| a secret | `` remote(ctx, { env: { TOKEN: token } })`curl -H "Authorization: Bearer $TOKEN" ${url}` ``, or `input` | `${token}`: an error, it would show in `ps` |
| arithmetic | compute it: `` remote(ctx)`head -c ${size * 2} ${path}` `` | `$(( ${size} * 2 ))` with a string: an error |
| to compare numbers | in TypeScript, or `` `[ ${count} -gt 5 ]` `` | `[[ ${count} -gt 5 ]]` with a string: an error |
| `~` of a user | `` `/home/${user}/app` `` | `~${user}`: a value is never expanded, `~` stays a character |
| a glob next to a value | `` remote(ctx)`ls -- ${directory}/*.log` `` | `${'*.log'}`: the text `*.log` |
| a range | a number, `` `{1..${3}}` ``, or an array built in TypeScript | `{1..${'3'}}` with a string: not expanded |
| a number before a redirect | a space: `` `echo ${2} > ${path}` `` | `${2}>`: the shell reads `2>`, a file descriptor |
| to match a word with a value glued to text | quotes: `` `case "app${suffix}" in app) …` `` | `case app${suffix} in`: bash doesn't match it when `suffix` is empty |
| code chosen from your own constants | `` rawShell`echo ${line} ${raw(append ? '>>' : '>')} ${path}` `` | `raw()` of anything from outside |
| a script for another shell | [`toScript`](#a-script-for-another-shell) | the script glued together from strings |

**Validate what must have a shape.** The shell layer keeps a value one word; it doesn't know that the word should be a
version, a port or a name. Check values from outside before you use them:

```ts
if (!/^v\d+\.\d+\.\d+$/.test(release)) {
	throw new Error(`Not a release: ${release}`);
}

await remote(ctx)`git -C /srv/app checkout ${release} --`;
```

## A script for another shell

`sh -c`, `su -c`, `docker exec app sh -c`, `ssh` take a script as one argument, and the other shell parses it as code.
Two safe ways:

```ts
// a constant script, the values as its arguments
await remote(ctx)(['docker', 'exec', 'app', 'sh', '-c', 'grep -q -- "$1" /etc/hosts', 'sh', name]);

// a command built with rawShell, passed with toScript: its values stay data in that shell too
const inner = rawShell`tar -czf - -C ${directory} . | wc -c`;
await remote(ctx)`su deploy -c ${toScript(inner)}`;
```

Never pass `inner.text`: that is the text for people ([below](#what-runs)). Never write the script with a value in it:
`` `sh -c 'ls ${path}'` `` is rejected (the value is inside single quotes), but `` `sh -c "ls ${path}"` `` is not — the
outer shell gets one exact word, and the inner one runs what is in it.

## What is guaranteed

**A string value is never parsed as shell code, wherever it stands in a template**: not as a command, not as a quote
that ends another, not as `$(…)`. It holds on bash and dash alike and doesn't depend on any check, because of how the
command runs.

### What runs

A `RawShell` keeps its code and its values apart (`parts`) and has two renderings:

- **`toScript(shell)`, what runs**: a prologue line that assigns every distinct value to a variable, then the code with
  each value as a reference to its variable. The shell parses the code before it expands anything, so by the time the
  value appears there is nothing left to parse:

  ```ts
  toScript(rawShell`cp ${'a b'} ${'/srv/app'}`);
  // __tq1='a b'; __tq2=/srv/app
  // cp ${__tq1+"$__tq1"} ${__tq2+"$__tq2"}
  ```

  `${__tq1+"$__tq1"}` is the exact value as one word both in plain code and inside double quotes. The prologue is a line
  of its own: bash quotes the line of a syntax error, and an error in the code must not show the values. A command
  without values is its text itself, unchanged and unchecked. The names `__tq<N>` are reserved. The one exception to
  "exact" is bash's own: an empty value glued to text in an unquoted `case` word or pattern doesn't match; quote it.

- **`text`, for people**: the command with every value quoted, as the console, the log, `--check`, errors and the fake
  transport see it. **Never run it**: inside double quotes, for example, it doesn't mean the same.

The transports run the script ([execution-and-transports.md](execution-and-transports.md#what-runs)). It has a line
break in it, which `csh` and `tcsh` don't accept in quotes: the login shell of the remote user must be a POSIX one.

## Where a value may go

In a template a value works as one exact word in plain code and in double quotes, at any depth of `$(…)`. In a few
places it can't work, or bash would evaluate it, so a template with a **string** there is rejected while it is built,
whatever the string is — a unit test of the command catches it. The error is `UnsafeInterpolationError`, its
`details.position` is the number of the `${}` from 1:

| The value is | Example | Code | Instead |
|---|---|---|---|
| in single quotes, `'…'` or `$'…'` | `` echo 'file: ${path}' `` | `shell.interpolation.single-quotes` | double quotes, or none |
| in a comment | `` true # ${note} `` | `shell.interpolation.comment` | |
| in a heredoc body, or its delimiter | `` cat <<EOF⏎${text}⏎EOF `` | `shell.interpolation.heredoc` | `input` |
| right after `\` or `$` | `` echo $${name} `` | `shell.interpolation.escaped` | `"$HOME"` in the template text |
| in `$((…))` or `((…))`, a `$(…)` in them too, or in a `[[ … ]]` with `-eq`, `-ne`, `-lt`, `-le`, `-gt`, `-ge` | `` echo $(( ${count} + 1 )) `` | `shell.interpolation.arithmetic` | a number, or `[ … -eq … ]` |

A number, `raw()` and a ready command without string values are allowed there: they are code already. A ready command
put into another one is checked again where it lands, and so is a command joined by `joinCommands`.

**This check finds mistakes; it is not what makes a value safe.** It is a small scanner, not a shell parser, and it
lets through what it doesn't recognize: in unusual code it may miss a value in single quotes, which then prints
`${__tq1…}` instead of the value, or a value in arithmetic. In rare code it may see arithmetic where there is none
(`((` that opens two subshells): write `( (`.

**Why arithmetic.** bash evaluates a string there as an expression, a subscript in it as well, and a subscript may hold
`$(…)`: with `v='a[$(id)]'`, `$(( v ))` and `[[ $v -eq 1 ]]` run `id`. Quoting doesn't help, since that happens after
the expansion. The output of a `$(…)` in arithmetic is evaluated too; take it out:
`` stamp=$(stat -c %Y ${path}); echo $(( $(date +%s) - stamp )) `` — and only when you trust that output.

## What stays dangerous

These are accepted, and each runs or misuses a hostile value. The value arrives as one exact word; what happens next is
the meaning of the command, which taskop doesn't know. Avoid them, or make sure the value can't come from outside.

**The value is run as code** by the command:

| Form | Do instead |
|---|---|
| `eval ${v}`, `source ${v}`, `trap ${v} EXIT` | constant code, data as arguments |
| `sh -c ${v}`, `bash -c`, `su -c`, `docker exec app sh -c`, `awk ${v}`, `ssh web1 ${v}` (ssh joins its arguments into one script) | [a constant script or `toScript`](#a-script-for-another-shell) |
| `sudo ${v}`, `env`, `timeout`, `xargs`, `find … -exec ${v}`, `${v} --version` (the value names the program) | name the program in the command |
| a script or a file that later uses the value unquoted | quote it there too |

**The value is evaluated by bash** as arithmetic or as the name of a variable, where a subscript runs. The check knows
only the forms of the table above, not these:

| Form | Do instead |
|---|---|
| `let x=${v}`, `$[${v}]`, `declare -i x=${v}` | compute in TypeScript, pass a number |
| `a[${v}]=1`, `unset "a[${v}]"`, `"${a[${v}]}"`, `${s:${v}}` | a number, or keep the array in TypeScript |
| `[ -v ${v} ]`, `[[ -v ${v} ]]`, `read ${v}`, `printf -v ${v}`, `declare ${v}=1`, `unset ${v}`, `${!name}` | constant names |

**The value is lost**, silently: it lives in a variable of the shell that runs the command, and another shell doesn't
have it.

| Form | Do instead |
|---|---|
| a function with a value in its body, passed to another shell: `` f() { ls ${v}; }; bash -c "$(declare -f f); f" ``, `export -f f` | pass the value as an argument, `ls "$1"` and `f ${v}`, or [`toScript`](#a-script-for-another-shell) |

**The value is an argument with another meaning:**

| Form | Do instead |
|---|---|
| an option: `rm ${v}` with `-rf`, `curl ${v}` with `--output=…`, `kill ${pid}` with `-1` | `--` before the values, or validate |
| a path: `../../etc/passwd` | validate in TypeScript |
| another language: SQL in `psql -c`, JSON, YAML, a config file | escape for that format, or pass it as a parameter |

## `raw()`

`raw(text)` puts code into a command without quoting. Constant code belongs in the template text; `raw` is for code
chosen at run time from your own constants:

```ts
const jobs = options.jobs ?? raw('"$(nproc)"');
rawShell`make -j${jobs}`; // make -j4, or make -j"$(nproc)"

rawShell`echo ${'started'} ${raw(append ? '>>' : '>')} ${'/var/log/app.log'}`; // echo started >> /var/log/app.log
```

A command line a person typed in full on purpose is run the same way: `` remote(ctx)`${raw(command)}` ``.

**Never outside input.** A var, a fact, another command's output or an answer put through `raw` is an injection, and
nothing here sees it. The command, and every command it is put into, is marked `unescaped`, and the mark goes into the
log file. `raw` doesn't bypass the secret check.

## What a value may be

| Value | In the command |
|---|---|
| a string | one word, the empty string too; with NUL (`\0`) it is an error, `shell.value.nul`: no argument can hold it |
| a finite number | as it is, as code: `2222`, `-1`, `1.5` |
| an array | each item by these rules, separated by spaces; `[]` is nothing |
| a `RawShell`: of `rawShell`, `raw()`, `joinCommands` | its code stays code, its values stay values |
| `undefined`, `null`, a `boolean`, an object, `NaN`, `Infinity`, an array in an array of `${}` | an error, `shell.value.type`: the types refuse them, the runtime check is for JavaScript and casts |

The error is `ShellArgumentError` with `details.position`: the number of the `${}`, or of the item in the array form.

In `text` and in the prologue a string of only `A-Z a-z 0-9 _ / . , : = @ % + -` stays bare and anything else goes into
single quotes, each `'` inside written as `'\''` (`quoteShellArgument`, also in the entry `taskop-shell/quote`). Inside
single quotes no character is special to any POSIX shell.

## Secrets

A `SecretValue` in `${}` or in the array form is a type error, and the core checks every value of `remote`, `local` and
`invoke` at run time: one that contains a registered secret throws `SecretArgumentError`
(`core.command.secret-argument`), since an argument shows in `ps` on the host. Pass a secret through `env` or `input`;
`unsafeSecretArg` is the only bypass. Masking and leaks: [secrets.md](secrets.md#masking).

## Examples

| Command | Text, or the error |
|---|---|
| `` rawShell`rm -f -- ${'/srv/my app/old.log'}` `` | `rm -f -- '/srv/my app/old.log'` |
| `` rawShell(['rm', '-f', '--', '/srv/my app/old.log']) `` | `rm -f -- '/srv/my app/old.log'` |
| `` rawShell`useradd -c ${`it's mine`} deploy` `` | `useradd -c 'it'\''s mine' deploy` |
| `` rawShell`echo ${'$(id); $HOME *'}` `` | `echo '$(id); $HOME *'`: prints exactly that |
| `` rawShell(['echo', 'a', '&&', 'reboot']) `` | `echo a '&&' reboot`: prints `a && reboot` |
| `` rawShell`apt-get install -y ${['nginx', 'curl']}` `` | `apt-get install -y nginx curl` |
| `` rawShell`docker run --name=${'my app'} ${'nginx'}:${'1.27'}` `` | `docker run --name='my app' nginx:1.27` |
| `` rawShell`echo "file: ${'a b'}"` `` | `echo "file: 'a b'"`: prints `file: a b`, `text` only shows the value quoted |
| `` rawShell`echo 'file: ${'a b'}'` `` | `shell.interpolation.single-quotes`, `{ position: 1 }` |
| `` rawShell`echo $(( ${'2'} + 1 ))` `` | `shell.interpolation.arithmetic`, `{ position: 1 }` |
| `` rawShell`echo $(( ${2} + 1 ))` `` | `echo $(( 2 + 1 ))` |
| `` rawShell`errors="$(${rawShell`grep -c ${'disk full'} app.log`} \|\| true)"` `` | `errors="$(grep -c 'disk full' app.log \|\| true)"` |
| `` joinCommands([rawShell`mkdir -p ${'a b'}`, rawShell(['chown', 'deploy', 'a b'])]) `` | `mkdir -p 'a b' && chown deploy 'a b'` |
| `` rawShell`rm ${'-rf'}` `` | `rm -rf`: accepted, an option is not checked; `rm -- ${…}` is the fix |
