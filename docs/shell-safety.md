# Shell safety: values passed as variables

How a command template keeps the values put into it as data: what runs on the host, which values are accepted, where
in a template a value may go, what `raw()` and `scriptArgument()` are for and what this doesn't protect against. It
applies to `rawShell` of `taskop-shell` and to `remote` and `local` of the core, which are tagged templates over it
([execution-and-transports.md](execution-and-transports.md#commands)). The code:
[`shell-template.ts`](../packages/taskop-shell/src/shell/shell-template.ts) (the template),
[`shell-check.ts`](../packages/taskop-shell/src/shell/shell-check.ts) (the check of where every value lands),
[`shell-context.ts`](../packages/taskop-shell/src/shell/shell-context.ts) (the lexer it reads the code with),
[`to-script.ts`](../packages/taskop-shell/src/shell/to-script.ts) (what runs),
[`script-argument.ts`](../packages/taskop-shell/src/shell/script-argument.ts) (a command as one argument),
[`shell-quote.ts`](../packages/taskop-shell/src/shell/shell-quote.ts) (quoting).

## The contract

**The template text is code; every `${}` value is data and stays exactly one word** — never code, never two words,
never an expansion. `raw()` is the only way to put code in through `${}`.

- Write code in the template; pass everything that varies — vars, facts, files, another command's output, what a
  person typed — as `${}` values.
- Never build a command string yourself and put it in with `raw`.
- A value reaches the program the template calls as one argument, and only that: what the program does with it is not
  checked ([below](#known-gaps-what-to-avoid-in-templates)).

Every check runs while the command is built, before anything runs, so a unit test of a `build` function catches it.

## Known gaps: what to avoid in templates

The guarantee covers quoting only: a value is never parsed as code by the shell that runs the template. bash still
evaluates the text of a word in some places — as arithmetic or a variable name, where a subscript like `a[$(id)]`
runs a command — and some programs run their arguments as code. The check catches the common forms of the first by
syntax, as a best-effort net (**caught** below: the template is rejected; **best-effort**: caught when written the
usual way); the rest is the template author's job. Every form below is dangerous with a hostile value.

**Code: the value runs as a command.** Not caught: the check can't know what a program does with its arguments.

| Form | Do instead |
|---|---|
| `eval ${v}`, `source ${v}`, `trap ${v} EXIT` (the handler runs on exit) | keep the code constant; pass data as arguments |
| `sh -c ${v}`, `bash -c`, `su -c`, `docker exec app sh -c`, `awk ${v}`, `ssh web1 ${v}` (ssh joins its arguments into one string for the remote shell) | `scriptArgument(rawShell…)`, or a constant script with the value as a positional argument: `` rawShell`sh -c ${'grep -q "$1" /etc/hosts'} sh ${name}` `` |
| `sudo`, `env`, `timeout`, `xargs`, `find … -exec` (run their arguments as a command; `xargs` also splits its input) | a constant command; the value only as its argument |
| `${v} --version`, `$cmd` after `cmd=${v}`, `for cmd in ${items}; do $cmd; done` (a value as the command name; it is never an assignment there, `${'PATH=/tmp/x'} ls` runs a command named `PATH=/tmp/x`) | name the command in the template |
| a command named by an expansion: `$cmd x=${v}` with `cmd=let`, `$(echo let)`, `${x:-let}` | name the command in the template |
| a script that later uses the value as unquoted `$1`, a file that is `source`d later | quote it there too |

**Arithmetic: the value is evaluated as a number.** A JS number is inlined as code and is safe; otherwise validate the
value in TypeScript (`Number.isInteger`) and pass the number, or keep the value out of the expression:
`` stamp=$(stat -c %Y ${path}); echo $(( $(date +%s) - stamp )) ``.

| Form | Check |
|---|---|
| `$((…))`, `((…))`, `$[…]`, `for((`, `let x=${v}` (up to the end of the command) | caught; `let` best-effort, see below |
| `[[ ${v} -eq 1 ]]` and `-ne`, `-lt`, `-le`, `-gt`, `-ge` anywhere in the test | caught |
| `[ ${v} -eq 1 ]`, `test ${v} -lt 1` | safe and accepted: no target shell evaluates their operands |
| `${s:${v}}` and any value inside `${…}` | caught |
| `a[${v}]=1`, `unset a[${v}]`, `([${v}]=x)`: an unquoted subscript at the start of a word | caught |
| `unset "a[${v}]"`, `declare "a[${v}]=1"`: a subscript in quotes | **not caught** |
| `declare -i x=${v}`, `typeset -i`, `local -i`, and a later `x=${v}` to such a variable | **not caught** |

**Names: the value is read as a variable name**, where a subscript is evaluated too. Keep the name in the template;
pass the value elsewhere.

| Form | Check |
|---|---|
| `[[ -v ${v} ]]`, `[[ -R ${v} ]]`; `[ -v ${v} ]`, `test -v ${v}` (bash 4.2+), also after `builtin` or `command` | caught |
| `read ${v}`, `printf -v ${v}`, `declare ${v}=1`, `declare -n`/`local -n` (a name reference), `unset ${v}`, `unset -v`, `wait -n -p ${v}` (bash 5.3) | **not caught** |
| `${!name}` after `name=${v}` (indirect expansion) | **not caught** |

**Template code written unusually.** The check reads ordinary code; write commands plainly.

| Form | Check |
|---|---|
| `let` quoted or escaped: `"let"`, `\let`, `l$'e't`; a `$'…'` with escapes or a brace expansion that may give `let`: `$'l\x65t'`, `{let,}`, `l{e,}t` | caught: such a word counts as a possible `let` |
| `let` after `;`, `\|`, a newline, `then`, `do`, `!`, `{`, `time -p`, `builtin`, `command`, an assignment (`IFS=$'\n' let …` too) or a redirect | caught |
| `-v` of `[` or `test` spelled with `$'…'` escapes: `[ $'\x2dv' ${v} ]` | caught: such a word counts as a possible `-v`, so `[ ${v} = $'\t' ]` is rejected too (a known false alarm; compare with a variable: `tab=$'\t'; [ ${v} = "$tab" ]`). In `[[ … ]]` a quoted word is never an operator: `[[ ${v} != $'\n' ]]` passes |
| a redirect or `(` among the words of `let`, a `)` in a `[[ … ]]` outside a group, `<<` inside a test or arithmetic | caught: every later value is rejected as `unknown` |
| a glob that expands to a builtin name: `le? x=${v}` with a file named `let` | **not caught** |
| `declare` or another builtin spelled with quotes: `d$'e'clare -i x=${v}` | **not caught** (as `declare -i` itself) |

**Meaning: the value is one intact word, but a wrong one.** Not caught.

| Form | Do instead |
|---|---|
| option injection: `rm ${v}` with `-rf`, `curl ${v}` with `--output=/etc/passwd`, `kill -9 ${pid}` with `-1` (signals every process the user may signal) | `--` before values where the program takes it (`` rm -f -- ${path} ``, a rule of the command catalog), or validate |
| path traversal: `../../etc/passwd` | check paths from outside in TypeScript |
| other languages: a value written into SQL (`psql -c`), JSON, YAML, a config or a unit file | escape it for that format |

**Shells.** Checked on bash 3.2, 4.4, 5.0, 5.2, 5.3, dash and busybox ash ([below](#what-runs), `pnpm test:shells`).
Other shells, such as ksh or zsh run as `sh`, are not targets.

**`text` is for display only.** `RawShell.text` quotes values for people; never run it or pass it to another shell:
the shell runs `toScript(shell)` ([what runs](#what-runs)), a nested shell gets `scriptArgument`.

**Rules of thumb**

- Keep values plain arguments of a command named in the template.
- Compute numbers and validate strings in TypeScript; pass the result.
- Never put a value where the shell evaluates it: arithmetic, subscripts, names, `eval`, `trap`, `sh -c`.
- Put `--` before value arguments.
- Use `scriptArgument` for nested shells.
- Prefer catalog commands (`invoke`) to hand-written templates.

## What runs

A `RawShell` keeps its code and its values apart (`parts`: code as written, string values as they are, commands passed
as one argument). It has two renderings:

- **`text`, for people**: every value quoted as [below](#how-a-value-is-quoted). The console, the log file,
  `--check`, errors, masking and the rules of the fake transport see it. It is never run.
- **`toScript(shell)`, what runs**: a prologue line that assigns every distinct value to a variable, then the code
  with each value as a reference to its variable. The shell parses the code before it expands anything, so a value
  is never parsed as code, whatever it holds:

  ```ts
  toScript(rawShell`cp ${'a b'} ${'/srv/app'}`);
  // __tq1='a b'; __tq2=/srv/app
  // cp ${__tq1+"$__tq1"} ${__tq2+"$__tq2"}
  ```

  Values are numbered by their first appearance, an equal value shares its variable, the values of nested commands
  join the one prologue; a command without values is its `text` itself. The prologue is a line of its own: bash quotes
  the line of a syntax error, and an error in the code must not show the values. The transports run this script
  ([execution-and-transports.md](execution-and-transports.md#what-runs)).

There are two references, chosen by the check for the place of the value:

| Reference | Where | Why |
|---|---|---|
| `${__tqN+"$__tqN"}` | plain code and inside double quotes: arguments, assignments, redirect targets, `case` words and patterns, brace words, `$(…)` at any depth | the quoted expansion inside an unquoted `${…+…}` gives the exact value as one word in both places, in bash and dash alike |
| `${__tqN}` | the body of an unquoted heredoc (`<<EOF`) | nothing is split or globbed there, and the quotes of the other form would stay in the text |

Both forms are checked with hostile values on bash 3.2, 4.4, 5.0, 5.2, 5.3, dash and busybox ash: the tests run the
installed bash and dash, `pnpm test:shells` the other versions in Docker ([CONTRIBUTING.md](../CONTRIBUTING.md)).

The names `__tq<N>` are reserved: code of a command must not assign them. Pass a `RawShell` on, or `toScript` of it to
a shell; never the `text`.

## How a value is quoted

How a value is written in `text` and in the prologue of `toScript`. `quoteShellArgument`, also in the entry
`taskop-shell/quote`. A string of only `A-Z a-z 0-9 _ / . , : = @ % + -` stays bare, so commands read well in logs;
the empty string becomes `''`; anything else goes into POSIX single quotes with each `'` inside written as `'\''`.
Inside single quotes no character is special to bash, dash or any POSIX shell: not `$`, backticks, `\`, `;`, `&`,
`#`, `*`, `~`, spaces or newlines. bash's `$'…'` is not used: the outer `bash -c '…'` is parsed by the login shell of
the remote user, which may be dash.

| Value | In `text` and in the prologue |
|---|---|
| `'/srv/app/current'` | `/srv/app/current` |
| `'/srv/my app'` | `'/srv/my app'` |
| `` `it's` `` | `'it'\''s'` |
| `'a; rm -rf /'` | `'a; rm -rf /'` |
| `'$(id)'`, `` '`id`' ``, `'$HOME'` | `'$(id)'`, `` '`id`' ``, `'$HOME'`: the text itself, nothing runs or expands |
| `'*.log'`, `'~/app'` | `'*.log'`, `'~/app'`: no globbing, no `~` |
| `'line1\nline2'` | `'line1⏎line2'`: one argument with a newline in it |
| `''` | `''`: an empty argument, not a missing one |

A value glued to template text or to another value joins that one word: `` rawShell`docker run --name=${'my app'} ${'nginx'}:${'1.27'}` ``
→ `docker run --name='my app' nginx:1.27`.

## What a value may be

| Value | In the command | Rejected |
|---|---|---|
| a string | a variable of the prologue, quoted in `text` | with NUL (`\0`), which no program argument can hold: `shell.value.nul` |
| a finite number | as it is, as code: `2222`, `-1`, `1.5`, `1e+21` | `NaN`, `Infinity`: `shell.value.type`, `type: 'non-finite-number'` |
| an array | each item by these rules, separated by spaces: several arguments; `[]` is nothing, the spaces around it in the template stay | an array inside an array: `shell.value.type`, `type: 'nested-array'` |
| a `RawShell`: of `rawShell`, `raw()`, `joinCommands` | its parts as they are: its code stays code, its values stay values, its marks carry over | — |
| `scriptArgument(shell)` | one value: `toScript(shell)` in the prologue, `shell.text` quoted in `text` ([below](#a-command-as-one-argument)) | — |
| anything else | — | `undefined`, `null`, a `boolean`, an object, a `bigint`, a symbol, a function: `shell.value.type`, `type` its `typeof` or `null` |

The types of `rawShell` already refuse these; the runtime check is for JavaScript and casts. The error is
`ShellArgumentError` (a `TaskopError`, not a `TypeError`); `details.position` is the number of the `${}` in the
template, from 1. The constructor of `RawShell` rejects NUL in any value part, so a hand-built one is checked too:

```ts
rawShell`echo ${'ok'} ${null}`; // ShellArgumentError: shell.value.type, { position: 2, type: 'null' }
rawShell`echo ${Number.NaN}`; // ShellArgumentError: shell.value.type, { position: 1, type: 'non-finite-number' }
rawShell`echo ${'a\0b'}`; // ShellArgumentError: shell.value.nul, { position: 1 }
```

## Where a value may go

A reference stays one exact word only where the shell reads words. Inside single quotes it is not expanded at all; in
a comment it is not there; arithmetic, `${…}` and a few commands read the text of a word again as a number or a
variable name, where a subscript like `a[$(id)]` runs; a `\` or `$` glued before the reference changes what it is;
backticks read their body twice. So `rawShell` reads the built command with a small lexer and finds the context of
every value in it, the values of a ready command put inside included.

**It accepts only what it models exactly, and fails closed.** The lexer models what bash and dash read alike; a value
is accepted only where it knows the value is in plain code, in double quotes or in an unquoted heredoc body. At the
first construct it doesn't model exactly, every later value is rejected (`shell.interpolation.unknown`), never assumed
safe: simpler code that rejects more over clever code that tracks more.

**What is guaranteed, and what is a safety net.** The guarantee is that a value never becomes code through quoting:
it stays one exact word, or the template is rejected. Finding arithmetic and variable names — where bash evaluates
the text of a word even when it is quoted right — is a best-effort net for template code written the usual way:
`$((…))`, `((…))`, `let`, subscripts and `[[ … -eq … ]]` as people write them are caught, while code that spells them
unusually, or a command that reads a name by its meaning, may slip past it (the known forms are listed in
[known gaps](#known-gaps-what-to-avoid-in-templates)). Keeping values out of arithmetic and names is the template
author's responsibility.

| The value is | Example | Error code |
|---|---|---|
| inside `'…'` or `$'…'` | `` echo 'file: ${path}' `` | `shell.interpolation.single-quotes` |
| after a `#` that starts a word, up to the end of the line | `` true # ${note} `` | `shell.interpolation.comment` |
| in a quoted heredoc body (`<<'EOF'`, `<<"EOF"`), up to the delimiter line, or as the delimiter | `` cat <<'EOF'⏎${text}⏎EOF `` | `shell.interpolation.heredoc` |
| inside backticks, in double quotes or a heredoc too | `` x=`cat ${path}` `` | `shell.interpolation.backticks` |
| right after an unescaped `\`, in double quotes and heredoc bodies too | `` echo \\${value} `` | `shell.interpolation.escaped` |
| right after `$`, in double quotes and heredoc bodies too | `` echo $${name} `` | `shell.interpolation.dollar` |
| right after `~` | `` ls ~${user} `` | `shell.interpolation.tilde` |
| inside arithmetic: `$((…))`, `((…))` (glued to a keyword too: `for((`, `while((`, `if((`), `$[…]`, the words of a command `let` (after `;`, `|`, a newline, `then`, `do`, `!`, `time`, `builtin`, an assignment or a redirect; quoted like `"let"` or `\let` too; a `$'…'` with escapes or a brace expansion in the command word counts as a possible `let`) up to the end of the command, an unquoted array subscript at the start of a word (`a[…]=`, `unset a[…]`, `([…]=…)`), a `[[ … ]]` test (`[[(…)]]` too) with `-eq`, `-ne`, `-lt`, `-le`, `-gt`, `-ge`, `-v` or `-R` as a word of the test itself, before or after the value, in its groups `(…)` and `!(…)` too; a command `[ … ]` or `test` with `-v` as one of its words, up to `]` or the end of the command; and anything nested in them — double quotes, `$(…)` — whose text or output is evaluated again | `` echo $(( $(stat -c %Y ${path}) + 1 )) `` | `shell.interpolation.arithmetic` |
| inside `${…}`, and anything nested in it | `` echo \${APP_DIR:-${path}} `` | `shell.interpolation.parameter-expansion` |
| after the word `case` inside `$(…)` or other parentheses, up to the end of the template | `` kind="$(case "$1" in web) echo ${value};; esac)" `` | `shell.interpolation.case` |
| after a construct the lexer doesn't model exactly, up to the end of the template: a line continuation glued to a word (`a\⏎b`), a heredoc delimiter that isn't a plain word (`[A-Za-z0-9_]+`, optionally quoted as a whole), a line continuation in an unquoted heredoc body, `$(…)` or backticks over several lines of a heredoc body, a heredoc whose body would start outside the `$(…)` that opened it, a heredoc line that starts with the delimiter but has more on it (`EOF)`: bash ends the body there inside `$(…)`, dash doesn't), a quote inside `"${…}"`, `<<` inside `((…))`, `$[…]`, `${…}`, a `[[ … ]]` test or an extglob pattern (`@(…)`, `!(…)`), a `[[` without its `]]`, a `)` in a test outside a group, an unescaped `(` in the words of `[` or `test`, a redirect or `(` among the words of `let`, a comment or `;`, `&`, `\|`, a newline inside a word-start `[…]` (a glob like `[x #]` that only looks like a subscript); and anywhere in a template that ends inside quotes, `$(…)`, a test or a heredoc body — so a heredoc fragment passed to `joinCommands` needs a newline after its delimiter line, or the next command lands on that line | `` echo "\${msg:-don't}" ${value} `` | `shell.interpolation.unknown` |
| in code or in double quotes: outside quotes, inside `"…"`, inside `$(…)` (in double quotes too), after backticks, after `<<<`, on the `<<EOF` line, after the delimiter line, glued to text or another value, in an assignment (`X=${value}`), before a redirect or as its target, in a brace word, in a `case` word or pattern outside parentheses, in a `{ …; }` group, next to `{}` of `find` | `` echo "file: ${path}" `` | allowed: `${__tqN+"$__tqN"}` |
| in an unquoted heredoc body (`<<EOF`, `<<-EOF`) | `` cat <<EOF⏎user=${name}⏎EOF `` | allowed: `${__tqN}` |

**Line continuations.** A `\` at the end of a line joins it with the next one before the shell reads words, so
multi-line commands work when the `\` follows a space or a tab, as usual:
`` rawShell`docker run -d \⏎  --name ${name} \⏎  ${image}` ``. Glued to a word (`a\⏎b`, `<\⏎<`) it could join two
characters into a token the lexer didn't see, so every later value is rejected.

**Why `case` inside parentheses.** The `)` of a pattern (`web)`) looks like the end of `$(…)`, and bash 3.2 (macOS)
misreads it too: `` x="$(case x in x) echo a;; esac)" `` is a syntax error there. A `case` at the top level is read
normally, so the fix is to write it there — `` case "$(uname -m)" in x86_64) arch=amd64;; esac; curl -o ${dest} … `` —
or to compute the value in TypeScript.

**Why arithmetic, and `$(…)` inside it.** bash evaluates an array subscript inside an arithmetic expression, and a
subscript may hold `$(…)`: with `v='a[$(id)]'`, `$(( v ))`, `let x=$v` and `[[ $v -eq 1 ]]` run `id`. A reference
doesn't help there, since the value is evaluated after the expansion. The output of a `$(…)` nested in `$((…))` is
evaluated too, so a value even inside a command there is rejected; move it out of the arithmetic instead:
`` stamp=$(stat -c %Y ${path}); echo $(( $(date +%s) - stamp )) ``. A `[` at the start of a word is taken for a
subscript, so a value in a glob that starts a word, like `[${value}]*`, is rejected too (the check fails closed);
`*[${value}]` passes. The operator of a `[[ … ]]` test may come after the value, so a test is judged as a whole at
its `]]`: `[[ ${value} == x ]]` passes, `[[ ${value} == x || 1 -eq 1 ]]` doesn't — split it into two tests. A `]]`
inside a group of the test, as in a `=~` regex, doesn't end it.

The error is `UnsafeInterpolationError` with `details.position` (and `context` on the error). It is thrown whatever
the value is: the template is wrong, not the value. Where a string can't go, only what holds no string value may: a
number (digits are code that can't run anything), `raw()`, an empty array, a ready command without string values. A
ready command put into another one is checked where it lands: each of its values by the rules above.
`details.position` is then the number of the `${}` that holds the ready command. The constructor of `RawShell` runs
the same check, so a `RawShell` built by hand from parts is checked like a template.

## Passes / doesn't pass

Every command text and error below comes from running `rawShell`.

| Template | Result | Why |
|---|---|---|
| `` rawShell`rm -f ${'/srv/my app/current'}` `` | `rm -f '/srv/my app/current'` | a path with spaces is one argument |
| `` rawShell`useradd -c ${`it's mine`} deploy` `` | `useradd -c 'it'\''s mine' deploy` | a `'` inside is written as `'\''` |
| `` rawShell`apt-get install -y ${['nginx', 'curl']}` `` | `apt-get install -y nginx curl` | an array is several arguments |
| `` rawShell`echo "message: ${message}"` `` | `echo "message: 'deploy done'"` | inside double quotes the reference is the exact value; `text` only shows it quoted |
| `` rawShell`echo 'message: ${message}'` `` | `shell.interpolation.single-quotes`, `{ position: 1 }` | nothing is expanded inside single quotes |
| `` rawShell`systemctl restart app # ${message}` `` | `shell.interpolation.comment`, `{ position: 1 }` | the shell never sees a value in a comment |
| `` rawShell`cat > /etc/motd <<EOF⏎${content}⏎EOF` `` | `cat > /etc/motd <<EOF⏎'Welcome to web1'⏎EOF` | the body gets `${__tq1}`: a line `EOF` in the value doesn't end it |
| `` rawShell`cat > /etc/motd <<'EOF'⏎${content}⏎EOF` `` | `shell.interpolation.heredoc`, `{ position: 1 }` | a quoted body expands nothing; use `<<EOF`, or `input` |
| `` remote(ctx, { input: content })`cat > ${'/etc/motd'}` `` | `cat > /etc/motd`, the text on stdin | data for a file goes through `input` |
| `` rawShell`echo \\${value}` `` | `shell.interpolation.escaped`, `{ position: 1 }` | the `\` would escape the `$` of the reference |
| `` rawShell`echo $${'HOME'}` `` | `shell.interpolation.dollar`, `{ position: 1 }` | write `` rawShell`echo "$HOME"` `` for the host's variable |
| `` rawShell`echo $(( ${value} + 1 ))` `` | `shell.interpolation.arithmetic`, `{ position: 1 }` | arithmetic evaluates subscripts in the value as code; compute in TypeScript or pass a number |
| `` rawShell`echo $(( ${2} + 1 ))` `` | `echo $(( 2 + 1 ))` | a number is fine there |
| `` rawShell`let total=${count}+1` `` | `shell.interpolation.arithmetic`, `{ position: 1 }` | `let` evaluates its words like `$((…))` |
| `` rawShell`echo ${count}>/tmp/count` `` | `echo 2>/tmp/count` in `text` | runs `echo ${__tq1+"$__tq1"}>/tmp/count`: an expansion is never a file descriptor |
| `` rawShell`errors="$(${countErrors} || true)"` `` | `errors="$(grep -c 'error: disk' /var/log/app.log \|\| true)"` | a ready command is put in as it is, inside `$(…)` it is code again |
| `` joinCommands([rawShell`mkdir -p ${path}`, rawShell`chown deploy ${path}`]) `` | `mkdir -p '/srv/my app/current' && chown deploy '/srv/my app/current'` | joins ready commands with `&&`, one prologue for both |
| `` rawShell`x=\`cat ${path}\`` `` | `shell.interpolation.backticks`, `{ position: 1 }` | backticks read their body twice |
| `` rawShell`x="$(cat ${path})"` `` | `x="$(cat '/srv/my app/current')"` | the fix: `$(…)` |
| `` rawShell`curl -fsSL \⏎  -o ${path} \⏎  ${url}` `` | `curl -fsSL \⏎  -o '/srv/my app/current' \⏎  https://app.example.com/app.tar.gz` | line continuations after a space are fine |
| `` rawShell`x="$(case "$(uname -m)" in x86_64) echo amd64;; esac)"; curl -o ${path} ${url}` `` | `shell.interpolation.case`, `{ position: 1 }` | where the `$(…)` ends can't be told reliably |
| `` rawShell`case "$(uname -m)" in x86_64) arch=amd64;; esac; curl -o ${path} ${url}` `` | `case "$(uname -m)" in x86_64) arch=amd64;; esac; curl -o '/srv/my app/current' https://app.example.com/app.tar.gz` | the fix: the `case` at the top level |
| `` rawShell`sh -c ${'echo hi; id'}` `` | `sh -c 'echo hi; id'` | builds, but `sh` runs the value as code: never pass outside data this way |
| `` rawShell`su deploy -c ${scriptArgument(rawShell`ls ${path}`)}` `` | `su deploy -c 'ls '\''/srv/my app/current'\'''` | the inner command runs with its own prologue: its values stay data in that shell too |
| `` rawShell`rm -f ${'-rf'}` `` | `rm -f -rf` | builds: option injection is not checked |
| `` rawShell`rm -f -- ${'-rf'}` `` | `rm -f -- -rf` | the fix: `--` before values |

Here `message` is `'deploy done'`, `content` `'Welcome to web1'`, `value` any string, `count` the string `'2'`, `path`
`'/srv/my app/current'`, `url` `'https://app.example.com/app.tar.gz'`, `countErrors` is
`` rawShell`grep -c ${'error: disk'} /var/log/app.log` ``; `⏎` is a newline.

## A command as one argument

Some programs take a whole script as one argument: `sh -c`, `su -c`, `docker exec app sh -c`. `scriptArgument(inner)`
passes a `RawShell` that way: the program gets `toScript(inner)`, a script with its own prologue, so the values of
`inner` stay data in that shell too. `text` shows `inner.text` quoted. The inner command was checked when it was built,
and the argument is checked where it lands like any value:

```ts
const inner = rawShell`tar -czf - -C ${directory} .`;

rawShell`docker exec app sh -c ${scriptArgument(inner)}`;
```

Never put `inner.text` in instead: that is the text for people, and the other shell would parse its values as code.

## Why `raw()` exists

`raw(text)` inserts code without quoting. Constant code belongs in the template text; `raw` is for code chosen at run
time from your own constants:

```ts
// an expansion meant for the host, or a number of your own
const jobs = options.jobs ?? raw('"$(nproc)"');
rawShell`make -j${jobs}`; // make -j4, or make -j"$(nproc)"

// a ready fragment you control
rawShell`${debug ? [raw('set -x;')] : []} ls ${'/srv/my app'}`; // set -x; ls '/srv/my app'

// a glob that must expand on the host
rawShell`rm -f -- ${directory}/${raw('*.log')}`; // with directory '/srv/my app': rm -f -- '/srv/my app'/*.log

// an operator from a fixed set
rawShell`echo ${'started'} ${raw(append ? '>>' : '>')} ${'/var/log/app.log'}`; // echo started >> /var/log/app.log
```

A command line a person typed in full on purpose is run the same way: `` remote(ctx)`${raw(command)}` ``.

**Never outside input.** A config value, a var, a fact, another command's output or a person's answer put through
`raw` is an injection, and no check here sees it: `raw` is exactly the way around them. The command, and every command
it is put into later, is marked `unescaped`; the core carries the mark into its `command.started` event, and so into
the log file. `raw` doesn't bypass the secret check ([below](#secrets)).

Reach for these first:

- a value: a plain `${}`, even for a path or a list (an array), in double quotes or a heredoc too;
- a variable of the host (`$HOME`, `$PATH`): write it in the template text, `` rawShell`cp ${file} "$HOME/.config/"` ``;
- the output of a host command: `$(…)` in the template text, or a ready `rawShell` inside it:
  `` rawShell`echo "today: $(${rawShell`date +%F`})"` `` → `echo "today: $(date +%F)"`;
- data for a file: `input`, or an unquoted heredoc;
- a script run by `sh -c`: `scriptArgument`, or a constant script and the values as positional arguments.

## Secrets

The shell layer knows only the `NotAnArgument` brand: a branded value — the core's `SecretValue`, a union with one, an
array that may hold one — is a type error in `${}`. At run time the core checks every value of `remote` and `local` and
the command of `invoke`: a string, or a `RawShell` (`raw()` and script arguments included) whose code and values joined
together contain a registered secret, throws `SecretArgumentError` (`core.command.secret-argument`). Values are checked
as they are, not quoted, so a secret with a `'` or one split across code and a value is found too; `unsafeSecretArg`
is the only bypass. A secret goes through `env` or `input`, otherwise it shows in `ps` on the host:
`` remote(ctx, { env: { TOKEN: token } })`curl -H "Authorization: Bearer $TOKEN" ${url}` ``. Masking and leaks:
[secrets.md](secrets.md#masking).
