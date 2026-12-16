import { Option } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sessionWorkerDemand } from '../src/managed/thread-demand.ts';

const TEST_TIMEOUT_MS = 5000;

void test(
  'a missing thread cannot authorize a start or hide another thread’s worker call',
  { timeout: TEST_TIMEOUT_MS },
  () => {
    const primary = { needsComputer: Option.some(false) };
    const missing = { needsComputer: Option.none<boolean>() };
    const delegated = { needsComputer: Option.some(true) };

    assert.equal(sessionWorkerDemand([primary, missing]), 'unknown');
    assert.equal(sessionWorkerDemand([primary, missing, delegated]), 'waiting');
  },
);
