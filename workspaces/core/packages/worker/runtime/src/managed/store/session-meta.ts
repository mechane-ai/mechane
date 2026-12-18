import {
  DurableObjectSqliteDatabase,
  openDurableObjectSqliteStorage,
} from '@earendil-works/pi-durable/storage/sqlite/cloudflare';
import type { DurableObjectSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/cloudflare';
import { ManagedRuntimeCode, ManagedRuntimeError } from '@mechane/model-gateway';
import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';
import { ManagedAgentScope } from '../protocol.ts';
import type { ManagedSessionMutation } from '../protocol.ts';
import { openPassiveSessionStorage } from './passive-session-storage.ts';

const META_KEY = 'managed.session.meta';
const GENERATION_KEY = 'managed.session.generation';
const EngineGeneration = Schema.Int.check(Schema.isGreaterThan(0));
const decodeGeneration = Schema.decodeUnknownSync(EngineGeneration, { onExcessProperty: 'error' });
const RETRY_MS = 1000;

export type SessionRoute = {
  readonly id: string;
  readonly publicId: string;
  readonly origin: string | null;
  readonly canCreate: boolean;
  readonly isWrite: boolean;
  readonly cancellation?: ManagedSessionMutation;
  readonly isStream?: boolean;
  readonly terminal?: { readonly receipt: string | null; readonly result: unknown };
};

const SessionMetaSchema = Schema.Struct({
  scope: ManagedAgentScope,
  id: Schema.NonEmptyString,
  publicId: Schema.NonEmptyString,
  origin: Schema.NullOr(Schema.String),
  state: Schema.Literals(['live', 'sealed', 'erased']),
  receipt: Schema.NullOr(Schema.String),
  at: Schema.NullOr(Schema.Int),
  revision: Schema.Int,
});

export type SessionMeta = typeof SessionMetaSchema.Type;

type SessionMetaStorage = DurableObjectSqliteStorage &
  Pick<DurableObjectStorage, 'get' | 'put' | 'deleteAll' | 'transaction' | 'getAlarm' | 'setAlarm' | 'deleteAlarm'>;

type AdmitInput = { readonly scope: ManagedAgentScope; readonly route: SessionRoute };

export function sessionMissing(): never {
  throw new ManagedRuntimeError({
    status: HttpStatusCode.NotFound,
    code: ManagedRuntimeCode.SessionMissing,
    reason: 'Unknown managed session',
  });
}

function decodeMeta(raw: unknown): SessionMeta | undefined {
  if (raw === undefined) {
    return undefined;
  }

  return Schema.decodeUnknownSync(SessionMetaSchema)(raw);
}

// Opening an engine fences its predecessor without invalidating the pump's alarm revision.
async function allocateGeneration(transaction: DurableObjectTransaction): Promise<number> {
  const stored = await transaction.get(GENERATION_KEY);
  const previous = stored === undefined ? 0 : decodeGeneration(stored);
  const generation = decodeGeneration(previous + 1);

  await transaction.put(GENERATION_KEY, generation);

  return generation;
}

async function syncAlarm(transaction: DurableObjectTransaction, at: number | null): Promise<void> {
  const current = await transaction.getAlarm();

  if (at === null) {
    if (current !== null) {
      await transaction.deleteAlarm();
    }

    return;
  }

  if (current !== at) {
    await transaction.setAlarm(at);
  }
}

async function armRecovery(transaction: DurableObjectTransaction, row: SessionMeta): Promise<SessionMeta> {
  const recovery = Date.now() + RETRY_MS;

  const next: SessionMeta = { ...row, revision: row.revision + 1, at: Math.min(row.at ?? recovery, recovery) };

  await transaction.put(META_KEY, next);
  await syncAlarm(transaction, next.at);

  return next;
}

function resolveMeta(prior: SessionMeta | undefined, { scope, route }: AdmitInput): SessionMeta {
  if (prior === undefined && !route.canCreate) {
    return sessionMissing();
  }

  if (prior !== undefined) {
    const hasSameScope = prior.scope.workspaceId === scope.workspaceId && prior.scope.agentId === scope.agentId;

    const hasSameIdentity = prior.id === route.id && prior.publicId === route.publicId && prior.origin === route.origin;

    if (!hasSameScope || !hasSameIdentity) {
      return sessionMissing();
    }
  }

  return (
    prior ?? {
      scope,
      id: route.id,
      publicId: route.publicId,
      origin: route.origin,
      state: 'live',
      receipt: null,
      at: null,
      revision: 0,
    }
  );
}

type Recovery = Pick<SessionMeta, 'revision' | 'at'>;
type FinishRecoveryInput = Recovery & { readonly storage: SessionMetaStorage };

async function finishRecovery({ storage, revision, at }: FinishRecoveryInput): Promise<void> {
  await storage.transaction(async (transaction: DurableObjectTransaction) => {
    const row = decodeMeta(await transaction.get(META_KEY));

    if (row === undefined || row.state !== 'live' || row.revision !== revision) {
      return;
    }

    const next: SessionMeta = { ...row, at };

    await transaction.put(META_KEY, next);
    await syncAlarm(transaction, next.at);
  });
}

async function armCancellationRecovery({ storage }: { readonly storage: SessionMetaStorage }) {
  const recovery = await storage.transaction(async (transaction: DurableObjectTransaction) => {
    const row = decodeMeta(await transaction.get(META_KEY));

    if (row?.state !== 'live') {
      return sessionMissing();
    }

    const armed = await armRecovery(transaction, row);

    return { revision: armed.revision, at: row.at };
  });

  return () => finishRecovery({ storage, ...recovery });
}

export function openManagedSessionMeta(storage: SessionMetaStorage) {
  async function openStorage(isPassive = false) {
    if (isPassive) {
      const database = new DurableObjectSqliteDatabase(storage);

      return await openPassiveSessionStorage(database);
    }

    return await openDurableObjectSqliteStorage(storage);
  }

  async function read(): Promise<SessionMeta | undefined> {
    return decodeMeta(await storage.get(META_KEY));
  }

  async function armCancellation() {
    return await armCancellationRecovery({ storage });
  }

  async function finish({ revision, at }: Recovery) {
    await finishRecovery({ storage, revision, at });
  }

  const nextGeneration: () => Promise<number> = () => storage.transaction(allocateGeneration);

  async function admit(input: AdmitInput): Promise<SessionMeta> {
    return await storage.transaction(async (transaction: DurableObjectTransaction) => {
      const prior = decodeMeta(await transaction.get(META_KEY));
      const row = resolveMeta(prior, input);

      if (row.state !== 'live' || !input.route.isWrite) {
        return row;
      }

      return await armRecovery(transaction, row);
    });
  }

  async function wake(): Promise<void> {
    await storage.transaction(async (transaction: DurableObjectTransaction) => {
      const row = decodeMeta(await transaction.get(META_KEY));

      if (row === undefined || row.state !== 'live') {
        return;
      }

      await armRecovery(transaction, row);
    });
  }

  async function seal(receipt: string | null): Promise<void> {
    await storage.transaction(async (transaction: DurableObjectTransaction) => {
      const row = decodeMeta(await transaction.get(META_KEY));

      if (row === undefined || row.state === 'erased') {
        return;
      }

      const recovery = Date.now() + RETRY_MS;

      const next: SessionMeta = {
        ...row,
        state: 'sealed',
        receipt: row.receipt ?? receipt,
        revision: row.revision + 1,
        at: recovery,
      };

      await transaction.put(META_KEY, next);
      await syncAlarm(transaction, next.at);
    });
  }

  async function erase(): Promise<void> {
    const row = await read();

    await storage.deleteAll();

    if (row !== undefined) {
      const tombstone: SessionMeta = { ...row, state: 'erased', at: null };

      await storage.put(META_KEY, tombstone);
    }
  }

  async function due(): Promise<SessionMeta | null> {
    return await storage.transaction(async (transaction: DurableObjectTransaction) => {
      const row = decodeMeta(await transaction.get(META_KEY));

      if (row === undefined || row.state === 'erased') {
        await syncAlarm(transaction, null);

        return null;
      }

      if (row.state === 'sealed') {
        const recovery = Date.now() + RETRY_MS;
        const next: SessionMeta = { ...row, at: recovery };

        await transaction.put(META_KEY, next);
        await syncAlarm(transaction, recovery);

        return next;
      }

      const now = Date.now();

      if (row.at === null || row.at > now) {
        await syncAlarm(transaction, row.at);

        return null;
      }

      const recovery = now + RETRY_MS;
      const next: SessionMeta = { ...row, at: recovery };

      await transaction.put(META_KEY, next);
      await syncAlarm(transaction, recovery);

      return next;
    });
  }

  return { openStorage, read, nextGeneration, admit, wake, finish, armCancellation, seal, erase, due };
}
