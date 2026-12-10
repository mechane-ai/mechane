import { RecordId, RecordText, Sequence } from '@mechane/records';
import { ManagedRuntimeSpec } from '@mechane/sandbox-wire';
import { decodeOne } from '@mechane/store';
import type { RecordsInput } from '@mechane/store';
import { Option, Schema } from 'effect';
import { WorkspaceCheckpoint, WorkspaceRecovery, WorkspaceRestoration, WorkspaceSnapshot } from './schemas.ts';

const RuntimeSpecJson = Schema.fromJsonString(ManagedRuntimeSpec);

/** The selected provider and all durable workspace transfer and recovery state. */
const StoredWorkspaceState = Schema.Struct({
  /** Absent until the sandbox first chooses its provider. */
  provider: Schema.OptionFromNullOr(RecordText),
  /** Absent for mutable default workspaces; write-once for immutable installed runtimes. */
  runtimeSpec: Schema.OptionFromNullOr(RuntimeSpecJson),
  activitySequence: Sequence,
  lastActivityAt: Schema.OptionFromNullOr(Schema.DateTimeUtcFromMillis),
  automaticAt: Schema.OptionFromNullOr(Schema.DateTimeUtcFromMillis),
  checkpointError: Schema.OptionFromNullOr(RecordText),
  /** Absent until the first checkpoint commits. */
  head: Schema.OptionFromNullOr(Schema.fromJsonString(WorkspaceSnapshot)),
  /** Absent when no file generation is being captured or uploaded. */
  checkpoint: Schema.OptionFromNullOr(Schema.fromJsonString(WorkspaceCheckpoint)),
  /** Absent before any committed generation is restored. */
  restoration: Schema.OptionFromNullOr(Schema.fromJsonString(WorkspaceRestoration)),
  /** Absent when every obsolete generation has been deleted. */
  retired: Schema.OptionFromNullOr(RecordId),
  /** Absent unless failed file work requires recovery; the committed head remains authoritative. */
  recovery: Schema.OptionFromNullOr(Schema.fromJsonString(WorkspaceRecovery)),
});

type WorkspaceState = typeof StoredWorkspaceState.Type;

type BindProviderInput = { readonly provider: string };
type BindRuntimeSpecInput = { readonly runtimeSpec: Option.Option<ManagedRuntimeSpec> };

type WorkspaceBindings = {
  readonly workspace: () => WorkspaceState;
  readonly bindProvider: (input: BindProviderInput) => void;
  readonly bindRuntimeSpec: (input: BindRuntimeSpecInput) => boolean;
  readonly replaceProvider: (input: BindProviderInput) => void;
  readonly clearWorkspace: () => void;
};

/** Reads the portable workspace journal and permanently binds its selected provider. */
export function workspaceBindings({ sql }: RecordsInput): WorkspaceBindings {
  const workspace: WorkspaceBindings['workspace'] = () => {
    const cursor = sql.exec(
      "SELECT provider, runtime_spec AS runtimeSpec, activity_sequence AS activitySequence, last_activity_at_ms AS lastActivityAt, automatic_at_ms AS automaticAt, checkpoint_error AS checkpointError, head, file_checkpoint AS checkpoint, restoration, recovery, (SELECT generation FROM workspace_retirements WHERE generation IS NOT json_extract(sandbox_workspace.head, '$.archive.baseline.generation') AND generation IS NOT json_extract(sandbox_workspace.recovery, '$.generation') AND generation NOT IN (SELECT json_extract(record, '$.recovery.generation') FROM workspace_restores WHERE json_extract(record, '$.shouldRetainArtifacts') = 1) ORDER BY rowid LIMIT 1) AS retired FROM sandbox_workspace WHERE slot = 1",
    );

    return decodeOne({ cursor, schema: StoredWorkspaceState });
  };

  const bindProvider: WorkspaceBindings['bindProvider'] = ({ provider }) => {
    sql.exec('UPDATE sandbox_workspace SET provider = ? WHERE slot = 1 AND provider IS NULL', provider);
  };

  const bindRuntimeSpec: WorkspaceBindings['bindRuntimeSpec'] = ({ runtimeSpec }) => {
    const existing = workspace().runtimeSpec;

    if (Option.isSome(existing)) {
      if (Option.isNone(runtimeSpec)) {
        return false;
      }

      const encode = Schema.encodeSync(RuntimeSpecJson);

      return encode(existing.value) === encode(runtimeSpec.value);
    }

    if (Option.isNone(runtimeSpec)) {
      return true;
    }

    const machines = sql.exec('SELECT count(*) AS count FROM machines');
    const machineCount = decodeOne({ cursor: machines, schema: Schema.Struct({ count: Schema.Int }) }).count;

    if (machineCount > 0) {
      return false;
    }

    const encoded = Schema.encodeSync(RuntimeSpecJson)(runtimeSpec.value);

    sql.exec('UPDATE sandbox_workspace SET runtime_spec = ? WHERE slot = 1 AND runtime_spec IS NULL', encoded);

    return true;
  };

  const replaceProvider: WorkspaceBindings['replaceProvider'] = ({ provider }) => {
    sql.exec('UPDATE sandbox_workspace SET provider = ? WHERE slot = 1', provider);
  };

  const clearWorkspace: WorkspaceBindings['clearWorkspace'] = () => {
    sql.exec(
      "INSERT INTO workspace_retirements (generation) SELECT json_extract(head, '$.archive.baseline.generation') FROM sandbox_workspace WHERE slot = 1 AND json_extract(head, '$.archive.baseline.generation') IS NOT NULL ON CONFLICT (generation) DO NOTHING",
    );
    sql.exec(
      'UPDATE sandbox_workspace SET head = NULL, checkpoint = NULL, file_checkpoint = NULL, restoration = NULL, recovery = NULL WHERE slot = 1',
    );
  };

  return { workspace, bindProvider, bindRuntimeSpec, replaceProvider, clearWorkspace };
}
