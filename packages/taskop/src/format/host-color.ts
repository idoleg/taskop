import type { ColorName } from './console-theme.types.ts';
import { HostColors } from './format.constants.ts';

const hashName = (name: string): number =>
	[...name].reduce((hash, character) => (hash * 31 + character.charCodeAt(0)) >>> 0, 0);

/**
 * Picks a host's color by its name, so that a host keeps it from run to run whatever the other hosts are.
 * A hash alone would often give two hosts of a run one color, so a taken color gives way to the next free one.
 * When all of them are taken hosts share colors.
 */
export const pickHostColor = (hostName: string, takenColors: ReadonlySet<ColorName>): ColorName => {
	const preferred = hashName(hostName) % HostColors.length;
	const candidates = HostColors.map((_, offset) => HostColors[(preferred + offset) % HostColors.length]);

	return candidates.find((color) => !takenColors.has(color)) ?? HostColors[preferred];
};
