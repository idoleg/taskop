import type { RunningContainer } from 'taskop-shell';

// A row of `docker ps`: the name and the human-readable status, e.g. `Up 3 hours (healthy)`
export type DockerContainer = RunningContainer;
