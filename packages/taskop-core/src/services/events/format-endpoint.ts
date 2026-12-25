import type { ConnectionEndpoint } from './event.types.ts';

// `root@203.0.113.10:2222`
export const formatEndpoint = ({ host, port, user }: ConnectionEndpoint): string => (
	`${user ? `${user}@` : ''}${host}${port !== undefined && port !== 0 ? `:${port}` : ''}`
);
