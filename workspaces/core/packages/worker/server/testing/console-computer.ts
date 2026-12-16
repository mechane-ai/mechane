import { ConsoleSessionComputer } from '@mechane/protocol';
import { SandboxPhase, StartupFailure, StartupPhase } from '@mechane/sandbox-wire';
import { Option, Result, Schema } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readConsoleComputer } from '../src/managed/console-computer.ts';

const TEST_TIMEOUT_MS = 5000;

void test('queued sessions do not create a sandbox owner during inspection', { timeout: TEST_TIMEOUT_MS }, async () => {
  const summary = await readConsoleComputer({
    isInstalled: true,
    readAllocation: async () => null,
    readQueue: async () => 'workspace_full',
    readWorkspace: async () => assert.fail('No machine was reserved'),
  });

  assert.equal(summary.allocation, null);
  assert.equal(summary.queue, 'workspace_full');
});

void test(
  'the Console admits startup failure codes without private workspace data',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const report = {
      provider: 'private-provider',
      sandbox_id: 'private-sandbox',
      status: 'empty',
      image: null,
      desired_image: 'private-image',
      operation_id: null,
      action: null,
      phase: SandboxPhase.Idle,
      last_error: 'private failure details',
      environment: {
        processes: null,
        processes_observed_at: null,
        last_startup_failure: {
          machine_id: '11111111-1111-4111-8111-111111111111',
          code: StartupFailure.ToolPreparation,
          phase: StartupPhase.Verify,
          at: '2026-01-01T00:00:00.000Z',
        },
        startup: null,
        execution: null,
        committed_generation: null,
        checkpoint: null,
        recovery: null,
        stop: null,
      },
    };

    const summary = await readConsoleComputer({
      isInstalled: true,
      readQueue: async () => assert.fail('A releasing allocation is still held'),
      readAllocation: async () => ({ state: 'releasing', generation: 1 }),
      readWorkspace: async () => Response.json(report),
    });

    const decoded = Schema.decodeUnknownResult(ConsoleSessionComputer, { onExcessProperty: 'error' })(summary);

    const visible = Result.getOrThrow(decoded);

    assert.equal(Option.getOrNull(visible.lastStartupFailure), StartupFailure.ToolPreparation);
    assert.equal(Option.getOrNull(visible.allocation), 'releasing');
    assert.doesNotMatch(JSON.stringify(summary), /private|11111111/u);
  },
);
