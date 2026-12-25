import { createEnvSecrets } from 'taskop-operations';

/** Secrets from the environment of the machine running taskop; as a preflight check it fails the run before any task. */
export const registrySecrets = createEnvSecrets({ name: 'registry' });

export const registryPassword = registrySecrets.key('REGISTRY_PASSWORD');
