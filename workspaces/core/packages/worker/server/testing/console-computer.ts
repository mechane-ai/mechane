import { ConsoleSessionComputer } from '@mechane/protocol';
import { HttpMethod, HttpStatusCode, SandboxOperationId } from '@mechane/records';
import {
  installedComputerPath,
  InstalledWorkspaceInspection,
  SandboxCheckpointResult,
  SandboxPhase,
  StartupFailure,
} from '@mechane/sandbox-wire';
import { Option, Result, Schema } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readConsoleComputer } from '../src/managed/console-computer.ts';
import { readConsoleRepairReceipt } from '../src/managed/console-repair.ts';
import { repairResource } from '../src/managed/installed-computer.ts';
import { submitCheckpointRepair } from '../src/managed/submit-checkpoint-repair.ts';

const TEST_TIMEOUT_MS = 5000;
const observedAt = '2026-01-01T00:00:00.000Z';
const held = {
  generation: 1,
  state: 'releasing',
  provider: 'cloudflare',
  providerScope: null,
  workId: 'work_private',
  leaseId: 'private-lease',
  nextCheckAt: observedAt,
  releaseStartedAt: observedAt,
  releasedAt: null,
  hasExposedEffects: true,
} as const;

const repair = {
  generation: held.generation,
  machineId: '11111111-1111-4111-8111-111111111111',
  recoveryGeneration: '22222222-2222-4222-8222-222222222222',
  committedGeneration: '33333333-3333-4333-8333-333333333333',
} as const;

const inspection = {
  saved: { pairs: [{ workId: held.workId, toolUseId: 'private-call' }], hasMore: false },
  observation: {
    generation: held.generation,
    status: 'recovery_required',
    phase: SandboxPhase.Idle,
    startupPhase: null,
    lastStartupFailure: StartupFailure.ToolPreparation,
    stopPhase: 'failed',
    isCheckpointing: false,
    hasSaveFailure: false,
    provider: 'container',
    configuredApplicationName: null,
    configuredMachineNamespaceId: null,
    configuredSandboxNamespaceId: null,
    machineObjectId: null,
    machineId: repair.machineId,
    presence: 'present',
    observedAt,
    isLossRecoveryQualified: false,
    baselineGeneration: null,
    committedGeneration: repair.committedGeneration,
    capturedAt: null,
    failedGeneration: repair.recoveryGeneration,
    failedOperationId: null,
    failurePhase: 'archive',
    failureClass: 'permission',
    failureRetries: null,
    failureBytes: null,
    failureElapsedMs: null,
    failurePart: null,
    checkpointPurpose: 'Drain',
    stopOperationId: null,
    stopRequestedAt: null,
    stopUpdatedAt: observedAt,
    stopAction: 'repair_workspace',
    stopOrigin: null,
    hasActiveWork: false,
    repair,
    latestRepair: null,
  },
} as const satisfies typeof InstalledWorkspaceInspection.Encoded;

const computer: Readonly<Omit<Parameters<typeof readConsoleComputer>[0], 'readOwnerCalls'>> = {
  isInstalled: true,
  readQueue: async () => assert.fail('A releasing allocation is still held'),
  readAllocation: async () => held,
  readWorkspace: async () =>
    Result.getOrThrow(
      Schema.decodeUnknownResult(InstalledWorkspaceInspection, { onExcessProperty: 'error' })(inspection),
    ),
};

void test('queued sessions do not create a sandbox owner during inspection', { timeout: TEST_TIMEOUT_MS }, async () => {
  const summary = await readConsoleComputer({
    isInstalled: true,
    readAllocation: async () => null,
    readQueue: async () => 'workspace_full',
    readWorkspace: async () => assert.fail('No machine was reserved'),
    readOwnerCalls: async () => [],
  });

  assert.equal(summary.allocation, null);
  assert.equal(summary.queue, 'workspace_full');
});

void test(
  'only owners see recovery evidence and neither role sees private call references',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const member = await readConsoleComputer({ ...computer, readOwnerCalls: null });
    const decoded = Schema.decodeUnknownResult(ConsoleSessionComputer, { onExcessProperty: 'error' })(member);
    const visible = Result.getOrThrow(decoded);

    assert.equal(Option.getOrNull(visible.lastStartupFailure), StartupFailure.ToolPreparation);
    assert.equal(Option.getOrNull(visible.allocation), 'releasing');
    assert.doesNotMatch(JSON.stringify(member), /private|11111111/u);

    const owner = await readConsoleComputer({ ...computer, readOwnerCalls: async () => [] });

    assert.equal(owner.diagnostics?.inspection?.failureClass, 'permission');
    assert.deepEqual(owner.diagnostics?.inspection?.repair, repair);
    assert.doesNotMatch(JSON.stringify(owner), /private/u);
  },
);

const operationId = SandboxOperationId.make('44444444-4444-4444-8444-444444444444');
const session = {
  workspaceId: 'workspace',
  agentId: 'agent_test',
  sessionId: 'sesn_test',
  environmentId: 'env_test',
} as const;
const scope = { workspaceId: session.workspaceId, principalId: 'principal', isAdmin: false } as const;
const resource = repairResource(operationId);
const path = installedComputerPath({ ...session, resource });
const refusal = SandboxCheckpointResult.cases.Failed.make({ reason: 'private guest failure' });

function requestRepair(body: unknown, isOwner: boolean, agentId: string = session.agentId): Promise<Response> {
  const request = new Request(new URL(path, 'https://mechane.example.test'), {
    method: HttpMethod.Post,
    body: JSON.stringify(body),
  });

  return submitCheckpointRepair({
    request,
    computer: session,
    owner: { scope, authenticate: async () => scope },
    access: { getMembership: async () => (isOwner ? 'owner' : 'member') },
    sessions: { runtimeBinding: async () => ({ ...session, agentId, isInstalled: true, pendingOpen: null }) },
    allocations: {
      status: async () => ({
        ...held,
        launchRequested: true,
        releaseAttempts: 1,
        releaseOutcome: null,
        releaseBlockedAt: null,
        providerSandboxId: null,
        snapshotId: null,
      }),
      recheckAfterRepair: async () => assert.fail('A failed checkpoint must not wake release'),
    },
    readProviderScope: async () => 'a'.repeat(64),
    readWorkspace: computer.readWorkspace,
    submit: async () => Response.json(refusal),
  });
}

void test(
  'a repair rechecks session access and the observed file head before dispatch',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    await assert.rejects(requestRepair(repair, false), { status: HttpStatusCode.Forbidden });
    await assert.rejects(requestRepair(repair, true, 'agent_other'), { status: HttpStatusCode.NotFound });

    const stale = await requestRepair({ ...repair, committedGeneration: null }, true);

    assert.equal(stale.status, HttpStatusCode.Conflict);

    const accepted = await requestRepair(repair, true);
    const receipt = await readConsoleRepairReceipt(operationId, accepted);

    assert.equal(receipt.status, 'failed');
    assert.doesNotMatch(JSON.stringify(receipt), /private/u);
  },
);
