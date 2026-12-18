import type { Scenario } from '@mechane/testing';

const CONTAINER_SCENARIO_NAMES: ReadonlySet<string> = new Set([
  'backgroundProcessKeepsItsCompletion',
  'checkpointedFilesSurviveMachineLoss',
  'drainCompletesBeforePendingBash',
  'executionGrantIsCurrentAndTransient',
  'installedCapacityProtectsPhysicalMachines',
  'installedWorkerMountsAndExportsFiles',
  'immutableRuntimeEnvironments',
  'installedWorkerRecoversInterruptedCommand',
  'largeHomeSurvivesRestore',
  'recordingFailurePreservesEnvironment',
  'stoppedProcessRemainsInspectable',
  'consoleOpensSessionEvidence',
  'installedWorkerFinishesInterruptedTool',
]);

export function scenarioNeedsContainer(scenario: Scenario): boolean {
  return CONTAINER_SCENARIO_NAMES.has(scenario.run.name);
}
