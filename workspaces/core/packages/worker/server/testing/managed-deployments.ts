import {
  deploymentRunErrors,
  DeploymentRunFailureError,
  deploymentSchedule,
  ManagedStoreError,
} from '@mechane/control-store';
import type { DeploymentRunError, DeploymentRunErrorType } from '@mechane/control-store';
import { HttpStatusCode } from '@mechane/records';
import { Data, DateTime, Duration, Option, Result } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deliverDeployments } from '../src/control/deployment-delivery.ts';
import type { DeploymentExecutionServices } from '../src/control/deployment-delivery.ts';

const TEST_TIMEOUT_SECONDS = 5;
const TEST_TIMEOUT_DURATION = Duration.seconds(TEST_TIMEOUT_SECONDS);
const TEST_TIMEOUT_MS = Duration.toMillis(TEST_TIMEOUT_DURATION);
const JITTER_MIN_SECONDS = 5;
const JITTER_MINUTE_MAX_SECONDS = 9;
const JITTER_TEN_MINUTE_MAX_SECONDS = 90;
const JITTER_LONG_MAX_SECONDS = 540;
const JITTER_UPPER_HALF = 0.5;
const JITTER_SAMPLE_COUNT = 64;
const ERROR_MESSAGE_MAX_CHARS = 1024;
const OVERSIZED_ERROR_MESSAGE_CHARS = 1200;
const EXPECTED_UPCOMING_COUNT = 3;
const EXPECTED_AUTO_PAUSING_COUNT = 14;
const EXPECTED_NON_AUTO_PAUSING_COUNT = 2;
const DELIVERY_BATCH_MAX_ROWS = 10;

const TEST_WORKSPACE = 'ws_deployment_test';
const TEST_PRINCIPAL = 'principal_deployment_test';
const TEST_DEPLOYMENT = 'depl_schedule_test';
const TEST_AGENT = 'agent_deployment_test';
const TEST_ENVIRONMENT = 'env_deployment_test';
const TEST_SCHEDULED_AT = '2026-06-15T09:00:00.000Z';

const DeploymentStatus = { Active: 'active', Paused: 'paused' } as const;
const TriggerKind = { Schedule: 'schedule', Manual: 'manual' } as const;
const SessionOutcomeKind = { Success: 'success', Failure: 'failure' } as const;

const AUTO_PAUSING_VARIANTS: ReadonlyArray<DeploymentRunErrorType> = [
  'agent_archived_error',
  'environment_archived_error',
  'environment_not_found_error',
  'vault_not_found_error',
  'vault_archived_error',
  'file_not_found_error',
  'memory_store_archived_error',
  'skill_not_found_error',
  'session_resource_not_found_error',
  'workspace_archived_error',
  'organization_disabled_error',
  'self_hosted_resources_unsupported_error',
  'mcp_egress_blocked_error',
  'unknown_error',
];

const NON_AUTO_PAUSING_VARIANTS: ReadonlyArray<DeploymentRunErrorType> = [
  'session_rate_limited_error',
  'session_creation_rejected_error',
];

type TransientFailureFields = { readonly reason: string };

class TransientDeliveryFailure extends Data.TaggedError('TransientDeliveryFailure')<TransientFailureFields> {}

type PausedErrorDetail = { readonly type: string };
type ManualPausedReason = { readonly type: 'manual' };
type ErrorPausedReason = { readonly type: 'error'; readonly error: PausedErrorDetail };
type FakePausedReason = ManualPausedReason | ErrorPausedReason;

type SessionSuccessOutcome = { readonly kind: typeof SessionOutcomeKind.Success; readonly session: string };
type SessionFailureOutcome = { readonly kind: typeof SessionOutcomeKind.Failure; readonly failure: Error };
type FakeSessionOutcome = SessionSuccessOutcome | SessionFailureOutcome;

type FakeDeliveryOptions = {
  readonly status: 'active' | 'paused';
  readonly environmentState: 'active' | 'archived' | 'missing';
  readonly isWorkspaceSuspended: boolean;
  readonly isArchivedAtLoad: boolean;
  readonly isClaimable: boolean;
  readonly createSessionOutcome: FakeSessionOutcome;
};

const DEFAULT_DELIVERY_OPTIONS: Readonly<FakeDeliveryOptions> = {
  status: DeploymentStatus.Active,
  environmentState: 'active',
  isWorkspaceSuspended: false,
  isArchivedAtLoad: false,
  isClaimable: true,
  createSessionOutcome: { kind: SessionOutcomeKind.Success, session: 'sesn_scheduled_01' },
} as const;

type FakeRecordedRun = {
  readonly deployment: string;
  readonly triggerType: 'schedule' | 'manual';
  readonly scheduledAt: Option.Option<string>;
  readonly session: Option.Option<string>;
  readonly error: Option.Option<DeploymentRunError>;
};

type ManualTriggerContext = { readonly type: 'manual' };
type ScheduledTriggerContext = { readonly type: 'schedule'; readonly scheduled_at: string };
type FakeTriggerContext = ManualTriggerContext | ScheduledTriggerContext;

type UtcDateInput = { readonly isoTimestamp: string };

type TriggerContextInput = { readonly triggerType: 'schedule' | 'manual'; readonly scheduledAt: Option.Option<string> };

type OptionalStringPair = { readonly left: Option.Option<string>; readonly right: Option.Option<string> };

type ExpectIsoOccurrenceInput = { readonly actual: Option.Option<Date>; readonly expectedIso: string };

type FakeHarnessInput = { readonly options: FakeDeliveryOptions };

type FakeDeliveryHarness = {
  readonly services: DeploymentExecutionServices;
  readonly completed: ReadonlyArray<string>;
  readonly retried: ReadonlyArray<string>;
  readonly cancelled: ReadonlyArray<string>;
  readonly openedSessions: ReadonlyArray<string>;
  readonly recordedRuns: ReadonlyArray<FakeRecordedRun>;
  readonly reserveCalls: ReadonlyArray<number>;
  readonly specificationLoads: ReadonlyArray<string>;
  readonly sessionCreateCalls: ReadonlyArray<string>;
  readonly preflightCalls: ReadonlyArray<string>;
  readonly getStatus: () => 'active' | 'paused';
  readonly getPausedReason: () => Option.Option<FakePausedReason>;
};

function utcDate({ isoTimestamp }: UtcDateInput): Date {
  const instant = DateTime.makeUnsafe(isoTimestamp);

  return DateTime.toDateUtc(instant);
}

function fakeTriggerContext({ triggerType, scheduledAt }: TriggerContextInput): FakeTriggerContext {
  if (triggerType === TriggerKind.Schedule && Option.isSome(scheduledAt)) {
    return { type: 'schedule', scheduled_at: scheduledAt.value };
  }

  return { type: 'manual' };
}

function areOptionalStringsEqual({ left, right }: OptionalStringPair): boolean {
  if (Option.isSome(left) && Option.isSome(right)) {
    return left.value === right.value;
  }

  return Option.isNone(left) && Option.isNone(right);
}

function expectIsoOccurrence({ actual, expectedIso }: ExpectIsoOccurrenceInput): void {
  const isPresent = Option.isSome(actual);

  assert.ok(isPresent);

  const actualIso = actual.value.toISOString();

  assert.equal(actualIso, expectedIso);
}

function createFakeDeliveryHarness({ options }: FakeHarnessInput): FakeDeliveryHarness {
  let currentStatus: 'active' | 'paused' = options.status;
  let currentPausedReason: Option.Option<FakePausedReason> = Option.none();
  const completed: Array<string> = [];
  const retried: Array<string> = [];
  const cancelled: Array<string> = [];
  const openedSessions: Array<string> = [];
  const recordedRuns: Array<FakeRecordedRun> = [];
  const reserveCalls: Array<number> = [];
  const specificationLoads: Array<string> = [];
  const sessionCreateCalls: Array<string> = [];
  const preflightCalls: Array<string> = [];

  const store: DeploymentExecutionServices['store'] = {
    managed: {
      deployments: {
        getExecutionSpecification: async ({ scope, id }) => {
          specificationLoads.push(id);

          if (options.isArchivedAtLoad) {
            const archivedFailure = new ManagedStoreError(
              HttpStatusCode.Conflict,
              'Archived deployments cannot be run',
            );

            const failed = Result.fail(archivedFailure);

            return Result.getOrThrow(failed);
          }

          return {
            deploymentId: id,
            creatorId: scope.principalId,
            revision: TEST_SCHEDULED_AT,
            agentId: TEST_AGENT,
            agentVersion: 1,
            environmentId: TEST_ENVIRONMENT,
            environmentState: options.environmentState,
            status: currentStatus,
            sessionInput: {
              scope,
              agentId: TEST_AGENT,
              version: 1,
              environmentId: TEST_ENVIRONMENT,
              deploymentId: id,
              initialEvents: [{ type: 'user.message', content: [{ type: 'text', text: 'Run scheduled check' }] }],
              configuration: { title: 'Scheduled Check', metadata: {}, vault_ids: [], resources: [] },
            },
          };
        },
        runs: {
          createSessionRun: async (input) => {
            if (options.createSessionOutcome.kind === SessionOutcomeKind.Failure) {
              sessionCreateCalls.push(input.agentId);

              const failure = Result.fail(options.createSessionOutcome.failure);

              return Result.getOrThrow(failure);
            }

            const sessionId = options.createSessionOutcome.session;
            const scheduledAt = Option.fromNullishOr(input.scheduledAt);

            const isDuplicate = recordedRuns.some((entry) => {
              const isSameDeployment = entry.deployment === input.deploymentId;
              const isSameSchedule = areOptionalStringsEqual({ left: entry.scheduledAt, right: scheduledAt });

              return isSameDeployment && isSameSchedule;
            });

            if (!isDuplicate) {
              sessionCreateCalls.push(input.agentId);

              const recordedSession = Option.some(sessionId);
              const recordedError = Option.none();

              recordedRuns.push({
                deployment: input.deploymentId,
                triggerType: input.triggerType,
                scheduledAt,
                session: recordedSession,
                error: recordedError,
              });
            }

            return {
              id: 'drun_success_01',
              type: 'deployment_run',
              deployment_id: input.deploymentId,
              agent: { type: 'agent', id: input.agentId, version: input.agentVersion },
              trigger_context: fakeTriggerContext({ triggerType: input.triggerType, scheduledAt }),
              session_id: sessionId,
              error: null,
              created_at: TEST_SCHEDULED_AT,
            };
          },
          recordFailure: async (input) => {
            const scheduledAt = Option.fromNullishOr(input.scheduledAt);
            const recordedSession = Option.none();
            const recordedError = Option.some(input.error);

            recordedRuns.push({
              deployment: input.deploymentId,
              triggerType: input.triggerType,
              scheduledAt,
              session: recordedSession,
              error: recordedError,
            });

            const shouldAutoPause =
              input.triggerType === TriggerKind.Schedule && deploymentRunErrors.isAutoPausing(input.error.type);

            if (shouldAutoPause) {
              currentStatus = DeploymentStatus.Paused;
              currentPausedReason = Option.some({ type: 'error', error: { type: input.error.type } });
            }

            return {
              id: 'drun_failure_01',
              type: 'deployment_run',
              deployment_id: input.deploymentId,
              agent: { type: 'agent', id: input.agentId, version: input.agentVersion },
              trigger_context: fakeTriggerContext({ triggerType: input.triggerType, scheduledAt }),
              session_id: null,
              error: input.error,
              created_at: TEST_SCHEDULED_AT,
            };
          },
        },
        dispatch: {
          reserve: async (maxRows) => {
            reserveCalls.push(maxRows);

            return [{ workspaceId: TEST_WORKSPACE, deploymentId: TEST_DEPLOYMENT, scheduledAt: TEST_SCHEDULED_AT }];
          },
          pending: async () => [
            {
              workspaceId: TEST_WORKSPACE,
              deploymentId: TEST_DEPLOYMENT,
              scheduledAt: TEST_SCHEDULED_AT,
              eligibleAtMs: 0,
            },
          ],
          claim: async (key) => {
            if (!options.isClaimable) {
              return;
            }

            return {
              scope: { workspaceId: key.workspaceId, principalId: TEST_PRINCIPAL, isAdmin: false },
              deploymentId: key.deploymentId,
              agentId: TEST_AGENT,
              agentVersion: 1,
              scheduledAt: key.scheduledAt,
              dispatchId: 'disp_lease_01',
              isWorkspaceSuspended: options.isWorkspaceSuspended,
            };
          },
          complete: async (ticket) => {
            completed.push(ticket.dispatchId);
          },
          releaseForRetry: async (ticket) => {
            retried.push(ticket.dispatchId);
          },
          cancel: async (ticket) => {
            cancelled.push(ticket.dispatchId);
          },
        },
      },
    },
  };

  const services: DeploymentExecutionServices = {
    store,
    preflightEvents: () => {
      preflightCalls.push('preflight');
    },
    sessionValidators: {
      allowedGitHostnames: [],
      validatePinnedAgent: (pinned) => {
        void pinned;
      },
      validateBudgetModels: (pinned) => {
        void pinned;
      },
    },
    scheduleSessionOpen: ({ id }) => {
      openedSessions.push(id);
    },
  };

  return {
    services,
    completed,
    retried,
    cancelled,
    openedSessions,
    recordedRuns,
    reserveCalls,
    specificationLoads,
    sessionCreateCalls,
    preflightCalls,
    getStatus: () => currentStatus,
    getPausedReason: () => currentPausedReason,
  };
}

void test(
  '5-field POSIX cron validation enforces Sunday 0/7 equivalence, DOM+DOW OR semantics, and rejects non-POSIX syntax',
  { timeout: TEST_TIMEOUT_MS },
  () => {
    const nullSchedule = deploymentSchedule.validate(null);
    const omittedSchedule = deploymentSchedule.validate(undefined);

    assert.equal(nullSchedule, null);
    assert.equal(omittedSchedule, null);

    const validated = deploymentSchedule.validate({
      type: 'cron',
      expression: '  0 9 * * 1-5  ',
      timezone: 'America/Los_Angeles',
    });

    assert.deepEqual(validated, { type: 'cron', expression: '0 9 * * 1-5', timezone: 'America/Los_Angeles' });

    const saturdayBeforeSunday = utcDate({ isoTimestamp: '2026-06-06T00:00:00.000Z' });
    const sundayZero = deploymentSchedule.nextOccurrence('0 9 * * 0', 'UTC', saturdayBeforeSunday);
    const sundaySeven = deploymentSchedule.nextOccurrence('0 9 * * 7', 'UTC', saturdayBeforeSunday);
    const sundayZeroOption = Option.fromNullishOr(sundayZero);
    const sundaySevenOption = Option.fromNullishOr(sundaySeven);

    expectIsoOccurrence({ actual: sundayZeroOption, expectedIso: '2026-06-07T09:00:00.000Z' });
    expectIsoOccurrence({ actual: sundaySevenOption, expectedIso: '2026-06-07T09:00:00.000Z' });

    const beforeDomOrDow = utcDate({ isoTimestamp: '2026-06-09T00:00:00.000Z' });
    const domOrDow = deploymentSchedule.upcomingRuns('0 9 15 * 3', 'UTC', beforeDomOrDow, EXPECTED_UPCOMING_COUNT);

    assert.deepEqual(domOrDow, ['2026-06-10T09:00:00.000Z', '2026-06-15T09:00:00.000Z', '2026-06-17T09:00:00.000Z']);

    const invalidExpressions: ReadonlyArray<string> = [
      '',
      '   ',
      '0 0 9 * * *',
      '0 9 * *',
      '@daily',
      '@hourly',
      '0 9 L * *',
      '0 9 15W * *',
      '0 9 * * 1#2',
      '0 9 ? * 1',
      '60 * * * *',
      '0 24 * * *',
      '0 0 0 * *',
      '0 0 32 * *',
      '0 0 * 13 *',
      '0 0 * * 8',
      '0 10-5 * * *',
      '*/0 * * * *',
      '0 9 * * *\n',
    ];

    for (const expression of invalidExpressions) {
      assert.throws(
        () => deploymentSchedule.validate({ type: 'cron', expression, timezone: 'UTC' }),
        { status: HttpStatusCode.BadRequest },
        `expected rejection for cron expression: ${expression}`,
      );
    }

    assert.throws(() => deploymentSchedule.validate({ type: 'interval', expression: '0 9 * * *', timezone: 'UTC' }), {
      status: HttpStatusCode.BadRequest,
    });
  },
);

void test(
  'IANA timezone evaluation skips spring-forward gaps, fires fall-back duplicates once, handles leap days, and rejects impossible dates',
  { timeout: TEST_TIMEOUT_MS },
  () => {
    const beforeSpringForward = utcDate({ isoTimestamp: '2026-03-08T09:59:00.000Z' });
    const springForward = deploymentSchedule.nextOccurrence('30 2 * * *', 'America/Los_Angeles', beforeSpringForward);
    const springForwardOption = Option.fromNullishOr(springForward);

    expectIsoOccurrence({ actual: springForwardOption, expectedIso: '2026-03-09T09:30:00.000Z' });

    const postSpringBoundary = deploymentSchedule.nextOccurrence(
      '0 3 * * *',
      'America/Los_Angeles',
      beforeSpringForward,
    );

    const postSpringOption = Option.fromNullishOr(postSpringBoundary);

    expectIsoOccurrence({ actual: postSpringOption, expectedIso: '2026-03-08T10:00:00.000Z' });

    const beforeFallBack = utcDate({ isoTimestamp: '2026-11-01T07:59:00.000Z' });
    const fallBackFirst = deploymentSchedule.nextOccurrence('30 1 * * *', 'America/Los_Angeles', beforeFallBack);
    const fallBackFirstOption = Option.fromNullishOr(fallBackFirst);

    expectIsoOccurrence({ actual: fallBackFirstOption, expectedIso: '2026-11-01T08:30:00.000Z' });

    const betweenFallBackOccurrences = utcDate({ isoTimestamp: '2026-11-01T09:00:00.000Z' });

    const fallBackSecondQuery = deploymentSchedule.nextOccurrence(
      '30 1 * * *',
      'America/Los_Angeles',
      betweenFallBackOccurrences,
    );

    const fallBackSecondOption = Option.fromNullishOr(fallBackSecondQuery);

    expectIsoOccurrence({ actual: fallBackSecondOption, expectedIso: '2026-11-02T09:30:00.000Z' });

    const fallBackUpcoming = deploymentSchedule.upcomingRuns(
      '30 1 * * *',
      'America/Los_Angeles',
      beforeFallBack,
      EXPECTED_UPCOMING_COUNT,
    );

    assert.deepEqual(fallBackUpcoming, [
      '2026-11-01T08:30:00.000Z',
      '2026-11-02T09:30:00.000Z',
      '2026-11-03T09:30:00.000Z',
    ]);

    const startOf2026 = utcDate({ isoTimestamp: '2026-01-01T00:00:00.000Z' });
    const leapDay = deploymentSchedule.nextOccurrence('0 12 29 2 *', 'UTC', startOf2026);
    const leapDayOption = Option.fromNullishOr(leapDay);

    expectIsoOccurrence({ actual: leapDayOption, expectedIso: '2028-02-29T12:00:00.000Z' });

    const impossibleDate = deploymentSchedule.nextOccurrence('0 0 31 2 *', 'UTC', startOf2026);
    const impossibleOption = Option.fromNullishOr(impossibleDate);
    const isImpossibleAbsent = Option.isNone(impossibleOption);

    assert.ok(isImpossibleAbsent);

    const invalidTimezones: ReadonlyArray<string> = ['', 'Mars/Olympus_Mons', '+05:00', '-08:00', 'America/New York'];

    for (const timezone of invalidTimezones) {
      assert.throws(
        () => deploymentSchedule.validate({ type: 'cron', expression: '0 9 * * *', timezone }),
        { status: HttpStatusCode.BadRequest },
        `expected rejection for timezone: ${timezone}`,
      );
    }
  },
);

void test(
  'deployment jitter is stable for a retried occurrence and scales with the actual interval between runs',
  { timeout: TEST_TIMEOUT_MS },
  () => {
    const scheduledAt = utcDate({ isoTimestamp: TEST_SCHEDULED_AT });

    const windows = [
      { nextAt: '2026-06-15T09:01:00.000Z', upper: JITTER_MINUTE_MAX_SECONDS },
      { nextAt: '2026-06-15T09:10:00.000Z', upper: JITTER_TEN_MINUTE_MAX_SECONDS },
      { nextAt: '2026-06-15T10:00:00.000Z', upper: JITTER_LONG_MAX_SECONDS },
      { nextAt: '2026-06-16T09:00:00.000Z', upper: JITTER_LONG_MAX_SECONDS },
    ];

    const sampleIds = Array.from({ length: JITTER_SAMPLE_COUNT }, (_, index) => `depl_jitter_fixture_${index}`);

    for (const { nextAt, upper } of windows) {
      const nextOccurrence = utcDate({ isoTimestamp: nextAt });

      const values = sampleIds.map((deploymentId) => {
        const occurrence = { deploymentId, scheduledAt, nextOccurrence };
        const seconds = deploymentSchedule.jitterSeconds(occurrence);
        const repeated = deploymentSchedule.jitterSeconds(occurrence);
        const isInteger = Number.isInteger(seconds);

        assert.equal(seconds, repeated);
        assert.ok(isInteger && seconds >= JITTER_MIN_SECONDS && seconds <= upper);

        return seconds;
      });

      const distinctValues = new Set(values);
      const highest = Math.max(...values);

      assert.ok(distinctValues.size > 1);
      assert.ok(highest > upper * JITTER_UPPER_HALF);
    }
  },
);

void test(
  'deployment run error taxonomy classifies all 16 variants and separates 14 auto-pausing from 2 active-preserving errors',
  { timeout: TEST_TIMEOUT_MS },
  () => {
    assert.equal(AUTO_PAUSING_VARIANTS.length, EXPECTED_AUTO_PAUSING_COUNT);
    assert.equal(NON_AUTO_PAUSING_VARIANTS.length, EXPECTED_NON_AUTO_PAUSING_COUNT);

    for (const variant of AUTO_PAUSING_VARIANTS) {
      const isAutoPause = deploymentRunErrors.isAutoPausing(variant);

      assert.equal(isAutoPause, true, `expected auto-pause for ${variant}`);

      const created = deploymentRunErrors.create(variant, '');
      const direct = deploymentRunErrors.classify(created);

      assert.equal(direct.type, variant);
      assert.ok(direct.message.length > 0);
    }

    for (const variant of NON_AUTO_PAUSING_VARIANTS) {
      const isAutoPause = deploymentRunErrors.isAutoPausing(variant);

      assert.equal(isAutoPause, false, `expected schedule active for ${variant}`);

      const directFailure = new DeploymentRunFailureError(variant, 'Transient rejection');
      const direct = deploymentRunErrors.classify(directFailure);

      assert.equal(direct.type, variant);
      assert.equal(direct.message, 'Transient rejection');
    }

    const storeMappings: ReadonlyArray<readonly [unknown, DeploymentRunErrorType]> = [
      [new ManagedStoreError(HttpStatusCode.TooManyRequests, 'Too many requests'), 'session_rate_limited_error'],
      [{ status: HttpStatusCode.TooManyRequests, message: 'Quota throttled' }, 'session_rate_limited_error'],
      [new ManagedStoreError(HttpStatusCode.BadRequest, 'Cannot use an archived agent'), 'agent_archived_error'],
      [
        new ManagedStoreError(HttpStatusCode.BadRequest, 'Cannot use an archived environment'),
        'environment_archived_error',
      ],
      [new ManagedStoreError(HttpStatusCode.NotFound, 'Environment not found'), 'environment_not_found_error'],
      [new ManagedStoreError(HttpStatusCode.NotFound, 'Vault not found'), 'vault_not_found_error'],
      [new ManagedStoreError(HttpStatusCode.BadRequest, 'Cannot attach an archived vault'), 'vault_archived_error'],
      [new ManagedStoreError(HttpStatusCode.NotFound, 'File not found'), 'file_not_found_error'],
      [new ManagedStoreError(HttpStatusCode.BadRequest, 'Memory store is archived'), 'memory_store_archived_error'],
      [new ManagedStoreError(HttpStatusCode.NotFound, 'Skill not found'), 'skill_not_found_error'],
      [
        new ManagedStoreError(HttpStatusCode.NotFound, 'Session resource not found'),
        'session_resource_not_found_error',
      ],
      [new ManagedStoreError(HttpStatusCode.Forbidden, 'workspace_suspended'), 'workspace_archived_error'],
      [new ManagedStoreError(HttpStatusCode.Forbidden, 'Organization is disabled'), 'organization_disabled_error'],
      [
        new ManagedStoreError(HttpStatusCode.BadRequest, 'self-hosted resources are unsupported'),
        'self_hosted_resources_unsupported_error',
      ],
      [new ManagedStoreError(HttpStatusCode.Forbidden, 'MCP egress is blocked'), 'mcp_egress_blocked_error'],
      [
        new ManagedStoreError(HttpStatusCode.Forbidden, 'workspace_allowance exceeded'),
        'session_creation_rejected_error',
      ],
      [new ManagedStoreError(HttpStatusCode.Conflict, 'Generic policy conflict'), 'session_creation_rejected_error'],
      [new TransientDeliveryFailure({ reason: 'Unexpected database socket drop' }), 'unknown_error'],
    ];

    for (const [failure, expectedType] of storeMappings) {
      const classified = deploymentRunErrors.classify(failure);

      assert.equal(classified.type, expectedType);
    }

    const longMessage = 'x'.repeat(OVERSIZED_ERROR_MESSAGE_CHARS);
    const oversizedFailure = deploymentRunErrors.create('unknown_error', longMessage);
    const oversized = deploymentRunErrors.classify(oversizedFailure);

    assert.equal(oversized.message.length, ERROR_MESSAGE_MAX_CHARS);
  },
);

void test(
  'deliverDeployments enforces scheduled delivery idempotency, auto-pause vs active errors, transient retries, and concurrent-archive cancellation',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const successHarness = createFakeDeliveryHarness({ options: DEFAULT_DELIVERY_OPTIONS });

    await deliverDeployments(successHarness.services, DELIVERY_BATCH_MAX_ROWS);

    const firstSuccessRun = Option.fromNullishOr(successHarness.recordedRuns[0]);
    const hasFirstSuccessRun = Option.isSome(firstSuccessRun);
    const expectedScheduledOption = Option.some(TEST_SCHEDULED_AT);
    const successStatus = successHarness.getStatus();

    assert.equal(successHarness.reserveCalls.length, 1);
    assert.equal(successHarness.sessionCreateCalls.length, 1);
    assert.equal(successHarness.preflightCalls.length, 1);
    assert.deepEqual(successHarness.completed, ['disp_lease_01']);
    assert.deepEqual(successHarness.openedSessions, ['sesn_scheduled_01']);
    assert.equal(successHarness.recordedRuns.length, 1);
    assert.ok(hasFirstSuccessRun);
    assert.deepEqual(firstSuccessRun.value.scheduledAt, expectedScheduledOption);
    assert.equal(successStatus, DeploymentStatus.Active);

    const alreadyClaimedHarness = createFakeDeliveryHarness({
      options: { ...DEFAULT_DELIVERY_OPTIONS, isClaimable: false },
    });

    await deliverDeployments(alreadyClaimedHarness.services, DELIVERY_BATCH_MAX_ROWS);

    assert.equal(alreadyClaimedHarness.sessionCreateCalls.length, 0);
    assert.equal(alreadyClaimedHarness.recordedRuns.length, 0);
    assert.equal(alreadyClaimedHarness.completed.length, 0);

    const archivedAgentError = new ManagedStoreError(HttpStatusCode.BadRequest, 'Agent is archived');

    const autoPauseHarness = createFakeDeliveryHarness({
      options: {
        ...DEFAULT_DELIVERY_OPTIONS,
        createSessionOutcome: { kind: SessionOutcomeKind.Failure, failure: archivedAgentError },
      },
    });

    await deliverDeployments(autoPauseHarness.services, DELIVERY_BATCH_MAX_ROWS);

    const autoPauseStatus = autoPauseHarness.getStatus();
    const autoPauseReason = autoPauseHarness.getPausedReason();
    const expectedAutoPauseReason = Option.some({ type: 'error', error: { type: 'agent_archived_error' } });

    assert.deepEqual(autoPauseHarness.completed, ['disp_lease_01']);
    assert.equal(autoPauseHarness.retried.length, 0);
    assert.equal(autoPauseHarness.openedSessions.length, 0);
    assert.equal(autoPauseStatus, DeploymentStatus.Paused);
    assert.deepEqual(autoPauseReason, expectedAutoPauseReason);

    const rateLimitError = new ManagedStoreError(HttpStatusCode.TooManyRequests, 'Rate limit exceeded');

    const rateLimitedHarness = createFakeDeliveryHarness({
      options: {
        ...DEFAULT_DELIVERY_OPTIONS,
        createSessionOutcome: { kind: SessionOutcomeKind.Failure, failure: rateLimitError },
      },
    });

    await deliverDeployments(rateLimitedHarness.services, DELIVERY_BATCH_MAX_ROWS);

    const rateLimitedRun = Option.fromNullishOr(rateLimitedHarness.recordedRuns[0]);
    const hasRateLimitedRun = Option.isSome(rateLimitedRun);
    const rateLimitedStatus = rateLimitedHarness.getStatus();
    const rateLimitedReason = rateLimitedHarness.getPausedReason();
    const hasNoRateLimitedReason = Option.isNone(rateLimitedReason);

    assert.deepEqual(rateLimitedHarness.completed, ['disp_lease_01']);
    assert.equal(rateLimitedHarness.retried.length, 0);
    assert.equal(rateLimitedStatus, DeploymentStatus.Active);
    assert.ok(hasNoRateLimitedReason);
    assert.ok(hasRateLimitedRun);

    const hasRateLimitedError = Option.isSome(rateLimitedRun.value.error);

    assert.ok(hasRateLimitedError);
    assert.equal(rateLimitedRun.value.error.value.type, 'session_rate_limited_error');

    const suspendedWorkspaceHarness = createFakeDeliveryHarness({
      options: { ...DEFAULT_DELIVERY_OPTIONS, isWorkspaceSuspended: true },
    });

    await deliverDeployments(suspendedWorkspaceHarness.services, DELIVERY_BATCH_MAX_ROWS);

    const suspendedRun = Option.fromNullishOr(suspendedWorkspaceHarness.recordedRuns[0]);
    const hasSuspendedRun = Option.isSome(suspendedRun);
    const suspendedStatus = suspendedWorkspaceHarness.getStatus();

    assert.equal(suspendedWorkspaceHarness.specificationLoads.length, 0);
    assert.equal(suspendedWorkspaceHarness.sessionCreateCalls.length, 0);
    assert.deepEqual(suspendedWorkspaceHarness.completed, ['disp_lease_01']);
    assert.equal(suspendedStatus, DeploymentStatus.Paused);
    assert.ok(hasSuspendedRun);

    const hasSuspendedError = Option.isSome(suspendedRun.value.error);

    assert.ok(hasSuspendedError);
    assert.equal(suspendedRun.value.error.value.type, 'workspace_archived_error');

    const transientFailure = new TransientDeliveryFailure({ reason: 'Transient connection reset' });

    const transientHarness = createFakeDeliveryHarness({
      options: {
        ...DEFAULT_DELIVERY_OPTIONS,
        createSessionOutcome: { kind: SessionOutcomeKind.Failure, failure: transientFailure },
      },
    });

    const transientDelivery = deliverDeployments(transientHarness.services, DELIVERY_BATCH_MAX_ROWS);

    await assert.rejects(transientDelivery, { message: 'Some deployment deliveries need a retry' });
    assert.deepEqual(transientHarness.retried, ['disp_lease_01']);
    assert.equal(transientHarness.completed.length, 0);
    assert.equal(transientHarness.recordedRuns.length, 0);

    const archivedDuringDeliveryHarness = createFakeDeliveryHarness({
      options: { ...DEFAULT_DELIVERY_OPTIONS, isArchivedAtLoad: true },
    });

    await deliverDeployments(archivedDuringDeliveryHarness.services, DELIVERY_BATCH_MAX_ROWS);

    assert.deepEqual(archivedDuringDeliveryHarness.cancelled, ['disp_lease_01']);
    assert.equal(archivedDuringDeliveryHarness.sessionCreateCalls.length, 0);
    assert.equal(archivedDuringDeliveryHarness.recordedRuns.length, 0);

    const pausedDuringDeliveryHarness = createFakeDeliveryHarness({
      options: { ...DEFAULT_DELIVERY_OPTIONS, status: DeploymentStatus.Paused },
    });

    await deliverDeployments(pausedDuringDeliveryHarness.services, DELIVERY_BATCH_MAX_ROWS);

    assert.deepEqual(pausedDuringDeliveryHarness.cancelled, ['disp_lease_01']);
    assert.equal(pausedDuringDeliveryHarness.sessionCreateCalls.length, 0);
    assert.equal(pausedDuringDeliveryHarness.recordedRuns.length, 0);
  },
);
