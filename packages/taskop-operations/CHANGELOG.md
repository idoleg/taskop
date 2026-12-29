# taskop-operations

## 0.3.0

### Minor Changes

- 5b1526f: Commands are safer to put values into. A string value now reaches the shell as a variable and is never parsed as code, so
  values also work inside double quotes: `` remote(ctx)`echo "file: ${path}"` ``. A command can be written as an array of
  its words, `remote(ctx)(['docker', 'run', '--name', name, image])`, in `remote`, `local` and `rawShell`. A string right
  after `\` or `$`, or in `$((…))`, `((…))` and `[[ … -eq … ]]`, is now an error.
  
  Breaking: `transport.scripts()` of the fake transport is `texts()`, and its calls have `text` (the command as shown)
  next to `script` (what runs); `RemoteCommand` is now `TransportCommand` (`createTransportCommand`) and has both too, and
  `Transport.download` takes one. The `RawShell` constructor takes parts; run `toScript(shell)`, never `shell.text`. The
  code `shell.interpolation.double-quotes` is gone, `shell.interpolation.escaped`, `shell.interpolation.arithmetic` and
  `shell.command.empty` are new.
  
  Check your templates for two things. A value in the double quotes of a script for another shell, `sh -c "ls ${path}"`, was
  an error and is now accepted, and that shell runs what is in the value: use `toScript` or pass it as an argument. A
  function with a value in its body loses the value in another shell (`declare -f`, `export -f`): pass it as an argument.

### Patch Changes

- Updated dependencies [5b1526f]
  - taskop-core@0.3.0
  - taskop-shell@0.3.0

## 0.2.2

### Patch Changes

- taskop-core@0.2.2
  - taskop-shell@0.2.2

## 0.2.1

### Patch Changes

- taskop-core@0.2.1
  - taskop-shell@0.2.1

## 0.2.0

The first release: the built-in operations (`file`, `apt`, `systemd`, `sysctl`, `docker`, `ufw`, `timezone`,
`hostname`, `user`, `wait`, `probe`, `archive`) and the secret sources (`createEnvSecrets`, `createOnePassword`).
