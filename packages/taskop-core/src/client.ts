// The API of the core for the thread of a consumer. Values are imported file by file, not through the barrels of the core:
// the static graph of this entry must not reach the runner, the transports or the config loaders.

export type {
	ConfigDefaults,
	ConfigLoader,
	ConfigLoadInfo,
	ConfigSource,
	FileConfigLoaderName,
	FileConfigSource,
	LoadConfigOptions,
	LoadedUserCode,
} from './config/index.ts';
export { ConfigLoadError } from './config/load/config-load-error.ts';
export { ConfigFileName, findConfigFile } from './config/load/find-config-file.ts';
export { ConfigValidationError } from './config/validate/config-validation-error.ts';
export type { RunMode } from './context/index.ts';
export { DuplicateCoreError } from './core-copy.ts';
export type { StatusCounters, StepStatus } from './execution/index.ts';
export {
	createTaskop,
	deserializeTaskopError,
	HostFilterError,
	resolveRunMode,
	serializeTaskopError,
	TaskopUnsupportedError,
} from './facade/index.ts';
export type { SerializedTaskopError, TaskopErrorName } from './facade/index.ts';
export type * from './facade/taskop.types.ts';
export { FlowPrefix } from './plan/flow-prefix.ts';
export { PlanError } from './plan/plan-error.ts';
export type * from './plan/plan.types.ts';
export type { HostFacts } from './primitives/index.ts';
export type * from './run-model/run-event.types.ts';
export type * from './run-model/run-result.types.ts';
export { createRunState, reduceRunState } from './run-model/run-state/index.ts';
export type * from './run-model/run-state/run-state.types.ts';
export type {
	CloseConnectionsResult,
	CollectedFromHosts,
	CollectedHost,
	InspectedHostVars,
	InspectedTaskVars,
	InspectedVar,
	InspectedVars,
	RunHandle,
} from './runner/index.ts';
export { formatEndpoint } from './services/events/format-endpoint.ts';
export type { Runtime } from './services/index.ts';
export { InteractionRequiredError } from './services/interaction/interaction-required-error.ts';
export type * from './services/interaction/interaction.types.ts';
export { nonInteractive } from './services/interaction/non-interactive.ts';
export type * from './shared/core-codes.types.ts';
export { CoreError } from './shared/core-error.ts';
export { parseDuration } from './shared/duration.ts';
export { errorMessage, formatBytes, wrapText } from './shared/index.ts';
// the shape of `step.finished.diff`: frontends render it without depending on `diff` themselves
export type { StructuredPatch } from 'diff';
