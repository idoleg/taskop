import type { StepStatus } from 'taskop-core/client';

//// Events

export const StepIndent = '  ';
// the width `inspect` lays a dump out to without a terminal: its own default
export const DumpBreakLength = 80;

//// Plan

export const MaxVarValueLength = 60;

//// Report

export const CounterStatuses: readonly StepStatus[] = ['ok', 'changed', 'would-change', 'skipped', 'failed'];
export const StepNameLength = 80;

//// Spinner

export const SpinnerFrames = ['◒', '◐', '◓', '◑'];
export const ClearLine = '\r\u001B[2K';
// the width of a terminal that doesn't report its own
export const DefaultColumns = 80;
// the frame and the space after it; the last column stays free so that the line doesn't wrap
export const SpinnerFrameWidth = 3;
export const MinSpinnerTextWidth = 10;
