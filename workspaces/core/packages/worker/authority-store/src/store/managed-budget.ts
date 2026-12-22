import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';
import type { ProviderAttemptScope, SealedProviderBudget } from '../provider-attempt.ts';
import type { StoreContext } from './context.ts';
import { ManagedStoreError } from './managed-record.ts';
import {
  exceedsConsumed,
  managedUsageMeter,
  readManagedSessionUsage,
  sealedProviderMicros,
} from './managed-session-usage.ts';
import type { ManagedUsageScope } from './managed-session-usage.ts';
import { StoredTimestamp } from './row-values.ts';

const Budget = Schema.Struct({
  type: Schema.Literal('limit'),
  max_list_cost: Schema.Struct({
    amount: Schema.String.check(Schema.isPattern(/^[1-9][0-9]*$/u)),
    currency: Schema.Literal('USD'),
  }),
});

type SessionScope = Pick<ManagedUsageScope, 'workspaceId' | 'sessionId'>;
type LedgerScope = SessionScope & { readonly mechId?: string };
type BudgetChange = SessionScope & { readonly budget: unknown };

type ActivityReceipt = SessionScope & {
  readonly threadId: string;
  readonly eventId: string;
  readonly at: string;
  readonly isRunning: boolean;
};

const CurrentBudget = Schema.Struct({
  budget_cents: Schema.NullOr(Budget.fields.max_list_cost.fields.amount),
  is_sealed: Schema.Boolean,
  is_active: Schema.Boolean,
  deadline: Schema.NullOr(StoredTimestamp),
});

export function managedBudgetCents(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }

  if (!Schema.is(Budget)(value)) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'budget must set a positive whole number of USD cents');
  }

  return value.max_list_cost.amount;
}

async function lockManagedBudget(context: StoreContext, { workspaceId, sessionId, mechId }: LedgerScope) {
  const result = await context.client.query(
    `SELECT s.budget_cents::text,r.session_id IS NOT NULL AS is_sealed,coalesce(r.is_active,false) AS is_active,r.deadline
     FROM mechane.managed_sessions s
     LEFT JOIN mechane.exo_run_authority r ON (r.workspace_id,r.session_id)=(s.workspace_id,s.id)
     WHERE s.workspace_id=$1 AND s.id=$2
       AND ($3::uuid IS NULL OR s.runtime_mech_id=$3 OR $3::text IN (SELECT value FROM jsonb_each_text(s.child_runtime_mech_ids)))
       FOR NO KEY UPDATE OF s`,
    [workspaceId, sessionId, mechId ?? null],
  );

  if (result.rows.length === 0) {
    throw new ManagedStoreError(HttpStatusCode.NotFound, 'Session was not found');
  }

  return Schema.decodeUnknownSync(CurrentBudget)(result.rows[0]);
}

type SealedBudgetInput = {
  readonly context: StoreContext;
  readonly scope: LedgerScope;
  readonly budget: typeof CurrentBudget.Type;
};

async function sealedBudget({ context, scope, budget }: SealedBudgetInput): Promise<SealedProviderBudget> {
  const { deadline, budget_cents: cents } = budget;

  if (!budget.is_active || deadline === null || cents === null) {
    return 'refused';
  }

  const remainingMicros = await sealedProviderMicros({ context, scope, deadline, cents });

  if (remainingMicros === null) {
    return 'refused';
  }

  return { deadline, remainingMicros };
}

type AttemptSession = Pick<ProviderAttemptScope, 'workspaceId' | 'mechId'> & {
  readonly sessionId: string | undefined | null;
};

type SessionRefusalInput = {
  readonly transaction: StoreContext;
  readonly scope: AttemptSession;
  readonly additionalMicros: number;
};

export async function sessionRefusal({
  transaction: context,
  scope: { workspaceId, mechId, sessionId },
  additionalMicros,
}: SessionRefusalInput): Promise<'session_budget' | null> {
  if (sessionId === undefined || sessionId === null) {
    return null;
  }

  const scope = { workspaceId, mechId, sessionId };
  const budget = await lockManagedBudget(context, scope);

  if (budget.is_sealed) {
    // Dispatch already holds a reservation across accounting days and threads.
    const available = await sealedBudget({ context, scope, budget });

    if (available === 'refused' || additionalMicros > available.remainingMicros) {
      return 'session_budget';
    }
  } else if (budget.budget_cents !== null) {
    const meter = await managedUsageMeter({ context, scope });

    if (meter.is_unpriced || !exceedsConsumed(budget.budget_cents, meter.consumed_units)) {
      return 'session_budget';
    }
  }

  return null;
}

export async function updateManagedSessionBudget(context: StoreContext, input: BudgetChange): Promise<void> {
  const next = managedBudgetCents(input.budget);
  const budget = await lockManagedBudget(context, input);
  const current = budget.budget_cents;

  if (budget.is_sealed && current !== next) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'A sealed run has a fixed budget');
  }

  if (next !== null) {
    if (current === null) {
      throw new ManagedStoreError(
        HttpStatusCode.BadRequest,
        'A budget cannot be added to an existing unbudgeted session',
      );
    }

    const meter = await managedUsageMeter({ context, scope: input });

    if (meter.is_unpriced) {
      throw new ManagedStoreError(
        HttpStatusCode.BadRequest,
        'Cannot update a budget when the session contains unpriced usage',
      );
    }

    if (!exceedsConsumed(next, meter.consumed_units)) {
      throw new ManagedStoreError(
        HttpStatusCode.BadRequest,
        "budget.max_list_cost must be greater than the session's consumed list cost",
      );
    }
  }

  if (current === next) {
    return;
  }

  await context.client.query(
    'INSERT INTO mechane.managed_budget_changes(workspace_id,session_id,previous_cents) VALUES($1,$2,$3)',
    [input.workspaceId, input.sessionId, current],
  );
  await context.client.query('UPDATE mechane.managed_sessions SET budget_cents=$3 WHERE workspace_id=$1 AND id=$2', [
    input.workspaceId,
    input.sessionId,
    next,
  ]);
}

export function createManagedUsageStore(context: StoreContext) {
  return {
    async getSealedProviderBudget(scope: LedgerScope) {
      const budget = await lockManagedBudget(context, scope);

      if (!budget.is_sealed) {
        return null;
      }

      return await sealedBudget({ context, scope, budget });
    },
    getManagedSessionUsage: async (scope: ManagedUsageScope) => await readManagedSessionUsage(context, scope),
    recordManagedThreadActivity: async (input: ActivityReceipt): Promise<void> => {
      const values = [input.workspaceId, input.sessionId, input.eventId, input.threadId, input.at, input.isRunning];

      const result = await context.client.query(
        `INSERT INTO mechane.managed_usage_activity (workspace_id,session_id,event_id,thread_id,at,running)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
        values,
      );

      if (result.rowCount === 0) {
        const existing = await context.client.query(
          `SELECT 1 FROM mechane.managed_usage_activity
           WHERE workspace_id=$1 AND session_id=$2 AND event_id=$3 AND thread_id=$4 AND at=$5 AND running=$6`,
          values,
        );

        if (existing.rowCount !== 1) {
          throw new ManagedStoreError(HttpStatusCode.Conflict, 'Thread activity receipt changed');
        }
      }
    },
  };
}
