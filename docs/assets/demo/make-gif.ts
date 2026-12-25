// Records the README's demo GIF (`pnpm demo:gif`): VHS plays taskop-demo.tape, ffmpeg turns the magenta margin
// transparent (VHS has no transparent color) so the window's rounded corners sit on any page background, and gifsicle
// keeps only what changes between frames. Needs vhs, ffmpeg and gifsicle (`brew install vhs gifsicle`).

import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const demoDirectory = path.dirname(fileURLToPath(import.meta.url));
// written by the tape
const VideoFile = 'taskop-demo.mp4';
const RawGifFile = 'taskop-demo.raw.gif';
const GifPath = path.join(demoDirectory, '..', 'taskop-demo.gif');
// the tape's MarginFill
const KeyColor = '0xFF00FF';
// close to the key color only: a wider match eats the theme's pinks and the window buttons
const KeySimilarity = 0.1;
// 64 colors are plenty for a terminal theme and keep the file small
const GifFilter = [
	`[0:v]fps=10,colorkey=${KeyColor}:${String(KeySimilarity)}:0.0,split[frames][forPalette]`,
	'[forPalette]palettegen=reserve_transparent=1:stats_mode=full:max_colors=64[palette]',
	'[frames][palette]paletteuse=dither=none:alpha_threshold=128',
].join(';');

const run = (command: string, args: string[]): void => {
	const result = spawnSync(command, args, { cwd: demoDirectory, stdio: 'inherit' });

	if (result.error !== undefined) {
		throw result.error;
	}

	if (result.status !== 0) {
		throw new Error(`${command} exited with ${String(result.status)}`);
	}
};

try {
	run('vhs', ['taskop-demo.tape']);
	run('ffmpeg', ['-v', 'error', '-y', '-i', VideoFile, '-filter_complex', GifFilter, RawGifFile]);
	run('gifsicle', ['-O3', RawGifFile, '-o', GifPath]);
	console.log(`Written ${path.relative(process.cwd(), GifPath)}`);
} finally {
	rmSync(path.join(demoDirectory, VideoFile), { force: true });
	rmSync(path.join(demoDirectory, RawGifFile), { force: true });
}
