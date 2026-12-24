import type { StepResult } from 'taskop-core';

export interface FileRsyncOptions {
	readonly delete?: boolean;
	readonly exclude?: readonly string[];
}

export type FileRsync = (localDirectory: string, remoteDirectory: string, options?: FileRsyncOptions) => Promise<StepResult>;
