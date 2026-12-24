import './core-copy.ts';

export { answerFacts } from './primitives/facts/facts-host.fake.ts';
export type { FactAnswer, FactAnswers, FactCommandName } from './primitives/facts/facts-host.fake.ts';
export { answerRebootStatus } from './primitives/reboot/reboot-status.fake.ts';
export type { RebootStatusAnswer } from './primitives/reboot/reboot-status.fake.ts';
export { createTestContext, TestRunMode } from './runner/testing/context.fake.ts';
export type { ContextByKind, TestContext, TestContextKind, TestContextOptions } from './runner/testing/context.fake.ts';
export { runTestCheck, runTestTask } from './runner/testing/run-test-task.fake.ts';
export type { TestCheckOptions, TestTaskOptions, TestTaskRun, TestVars } from './runner/testing/run-test-task.fake.ts';
export { snapshotSteps } from './runner/testing/snapshot-steps.fake.ts';
export type { StepsSnapshot } from './runner/testing/snapshot-steps.fake.ts';
export { createFakeClock, FakeClockTimestamp } from './services/clock/clock.fake.ts';
export type { FakeClock } from './services/clock/clock.fake.ts';
export { scriptedInteraction } from './services/interaction/interaction.fake.ts';
export type {
	MultiselectAnswer,
	RecordedRequest,
	ScriptedAnswer,
	ScriptedInteraction,
	ScriptedInteractionOptions,
	TextAnswer,
} from './services/interaction/interaction.fake.ts';
export { createLocalTransport } from './services/transport/local-transport.ts';
export { createFakeRuntime, createFakeTransport } from './services/transport/transport.fake.ts';
export type { FakeCall, FakeMatcher, FakeResponse, FakeRuntimeOptions, FakeTransport } from './services/transport/transport.fake.ts';
