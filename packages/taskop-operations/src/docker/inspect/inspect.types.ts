import type { ContainerState } from 'taskop-shell';

// The state of a container from `docker inspect`: `status` — `running`, `exited`, …; `health` — `healthy`, `starting`,
// `unhealthy`, `none` without a healthcheck
export type DockerContainerState = ContainerState;
