import { parseRows } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

import type { PublishedPort, PublishedPortProtocol } from './docker.types.ts';

const PortsFormat = '{{.Names}}\t{{.Ports}}';

// `0.0.0.0:8080->80/tcp, [::]:8080->80/tcp, 0.0.0.0:9000-9001->9000-9001/udp`; an exposed port without `->` is not published
const PublishedPortPattern = /^(.+):(\d+)(?:-(\d+))?->\S+\/(tcp|udp|sctp)$/;

/** Host ports published by running containers, one per port of a published range. */
export const dockerPublishedPorts = defineCommand({
	name: 'docker ps ports',
	readOnly: true,
	signature: 'docker ps --format',
	build: () => rawShell`docker ps --format ${PortsFormat}`,
	parse: ({ stdout }): PublishedPort[] => (
		parseRows(stdout, ['container', 'ports'])
			.flatMap(({ container, ports }) => (
				ports
					.split(',')
					.map((item) => PublishedPortPattern.exec(item.trim()))
					.filter((match) => match !== null)
					.flatMap(([, address, first, last = first, proto]) =>
						Array.from({ length: Number(last) - Number(first) + 1 }, (_, offset) => ({
							container: container.trim(),
							address: address.replace(/^\[(.*)\]$/, '$1'),
							port: Number(first) + offset,
							proto: proto as PublishedPortProtocol,
						})))
			))
	),
});
