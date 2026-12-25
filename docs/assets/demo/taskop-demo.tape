# The README's demo: `npx taskop run nginx --check --diff`, then `--diff`, replayed by replay.ts (no servers).
# Recorded by make-gif.ts (`pnpm demo:gif`), which turns the video into ../taskop-demo.gif.
# Twice the size GitHub shows it, so the text stays sharp on retina screens.

Output taskop-demo.mp4

Set Shell bash
Set FontSize 32
Set LineHeight 1.12
Set Width 2000
Set Height 2180
Set Padding 36
Set Margin 24
# turned transparent by make-gif.ts; a color neither the theme nor the window buttons use
Set MarginFill "#FF00FF"
Set WindowBar Colorful
Set WindowBarSize 60
Set BorderRadius 20
Set Theme "Catppuccin Mocha"
Set TypingSpeed 40ms
Set CursorBlink false
Env BASH_SILENCE_DEPRECATION_WARNING "1"

# vhs runs in this folder (make-gif.ts sets it), so `npx taskop` is the replay script
Hide
Type `export PS1='\[\e[32m\]~/web-servers\[\e[0m\] $ '; npx() { node replay.ts "${@:2}"; }; clear`
Enter
Show

Sleep 1s
Type "npx taskop run nginx --check --diff"
Sleep 400ms
Enter
Sleep 5500ms

Hide
Type "clear"
Enter
Show

Sleep 400ms
Type "npx taskop run nginx --diff"
Sleep 400ms
Enter
Sleep 10s
