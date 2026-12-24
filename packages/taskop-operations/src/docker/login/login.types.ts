import type { SecretValue } from 'taskop-core';

export interface DockerLoginOptions {
	// e.g. 'registry.example.com'
	readonly registry: string;
	// both go through stdin, never as arguments
	readonly username: string;
	readonly password: SecretValue;
}
