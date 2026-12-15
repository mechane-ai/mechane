import { computeExecutionAccessDigest } from '@mechane/control-store';
import type { ControlStore } from '@mechane/control-store';
import {
  CredentialValue,
  EXO_IMPORT_PROGRAM_URL,
  RequestConflict,
  RequestInvalid,
  ServiceUnavailable,
} from '@mechane/protocol';
import type { ExecutionAccess } from '@mechane/protocol';
import {
  BYTES_PER_KIBIBYTE,
  BYTES_PER_MEBIBYTE,
  HttpStatusCode,
  ManagedSessionId,
  RecordId,
  SHA256_DIGEST_PATTERN,
} from '@mechane/records';
import { Schema } from 'effect';
import { readTextBody } from '../http/body.ts';
import { sha256Hex } from '../managed/upload.ts';

const LAUNCHER_URL = 'https://exo.systems/cli/mechane/hosted-run.sh';
export const EXO_IMPORT_LAUNCHER_FINGERPRINT = 'bac845055e2878919738fade211a8b87d7f2e2a6af9a827a72e502d461c7955f';
const LAUNCHER_MAX_BYTES = 16 * BYTES_PER_KIBIBYTE;
const PROGRAM_MAX_BYTES = 8 * BYTES_PER_MEBIBYTE;
const DOWNLOAD_TIMEOUT_MS = 15_000;

type ImportAssignment = {
  readonly store: ControlStore;
  readonly workspaceId: string;
  readonly principalId: string;
  readonly managedAgentId: string;
  readonly sessionId: string;
  readonly grantId: string;
  readonly isRenewal: boolean;
  readonly workspace: string;
  readonly sourceId: string;
  readonly agentId: string;
  readonly programDigest: string;
};

type PreparedCommand = { readonly access: ExecutionAccess; readonly commandDigest: string };
type Installation = ImportAssignment & {
  readonly prepared: PreparedCommand;
  readonly enrollmentKey: string;
  readonly tokenHash: string;
  readonly previousTokenHash: string | null;
  readonly batchId: string;
};

async function downloadImportAsset(url: string, maxBytes: number): Promise<string> {
  try {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });

    if (response.status === HttpStatusCode.Ok && !response.redirected) {
      return await readTextBody(response, maxBytes, 'strict');
    }

    await response.body?.cancel();
  } catch {
    throw new ServiceUnavailable({ reason: 'Could not read the published exo import program.' });
  }

  throw new ServiceUnavailable({ reason: 'The published exo import program is unavailable.' });
}

export async function fetchImportProgram() {
  const text = await downloadImportAsset(EXO_IMPORT_PROGRAM_URL, PROGRAM_MAX_BYTES);

  if (text.length === 0) {
    throw new ServiceUnavailable({ reason: 'The published exo import program is empty.' });
  }

  const collector = new TextEncoder().encode(text);

  return { collector, fingerprint: await sha256Hex(collector) };
}

async function fetchLauncher() {
  const launcher = await downloadImportAsset(LAUNCHER_URL, LAUNCHER_MAX_BYTES);
  const fingerprint = await sha256Hex(new TextEncoder().encode(launcher));

  if (fingerprint !== EXO_IMPORT_LAUNCHER_FINGERPRINT) {
    throw new RequestConflict({ reason: 'The exo launcher differs from the version approved for this installation.' });
  }

  return launcher;
}

function importAccess(input: ImportAssignment, launcher: string): ExecutionAccess {
  const { workspace, sourceId, agentId, sessionId, grantId, programDigest } = input;

  if (
    !/^[a-z0-9][a-z0-9-]{0,62}$/u.test(workspace) ||
    !Schema.is(RecordId)(sourceId) ||
    !Schema.is(RecordId)(agentId) ||
    !SHA256_DIGEST_PATTERN.test(programDigest)
  ) {
    throw new RequestInvalid({ reason: 'The exo import assignment is invalid.' });
  }

  return {
    variables: {
      EXO_WORKSPACE: workspace,
      EXO_SOURCE_KIND: 'gmail',
      EXO_SOURCE_ID: sourceId,
      EXO_AGENT_ID: agentId,
      EXO_IMPORTER_SHA256: programDigest.slice('sha256:'.length),
    },
    secrets: {},
    restrictedCommand: {
      sessionId: ManagedSessionId.make(sessionId),
      exoWakeGrantId: grantId,
      script: launcher,
      secrets: { EXO_ENROLLMENT_KEY: `gmail-${sourceId}-${grantId}-writer` },
    },
  };
}

export async function prepareImportCommand(input: ImportAssignment): Promise<PreparedCommand> {
  if (!input.isRenewal) {
    const access = importAccess(input, await fetchLauncher());

    return { access, commandDigest: computeExecutionAccessDigest(access) };
  }

  const current = await input.store.managed.installed.commandAccess.get({
    scope: { workspaceId: input.workspaceId, principalId: input.principalId, isAdmin: false },
    agentId: input.managedAgentId,
    granteePrincipalId: input.principalId,
  });

  if (current?.restrictedCommand === undefined) {
    throw new RequestConflict({ reason: 'The installed exo command is unavailable for renewal.' });
  }

  const access = importAccess(input, current.restrictedCommand.script);
  const commandDigest = computeExecutionAccessDigest(access);

  if (computeExecutionAccessDigest(current) !== commandDigest) {
    throw new RequestConflict({ reason: 'Renewal cannot change the approved exo import command.' });
  }

  return { access, commandDigest };
}

export async function installImportCommand(input: Installation) {
  const credential = Schema.decodeUnknownResult(CredentialValue)(input.enrollmentKey);

  if (credential._tag === 'Failure') {
    throw new RequestInvalid({ reason: 'The exo enrollment key is invalid.' });
  }

  return await input.store.managed.exoImports.install({
    workspaceId: input.workspaceId,
    principalId: input.principalId,
    managedAgentId: input.managedAgentId,
    sessionId: input.sessionId,
    grantId: input.grantId,
    tokenHash: input.tokenHash,
    previousTokenHash: input.previousTokenHash,
    isRenewal: input.isRenewal,
    batchId: input.batchId,
    access: input.prepared.access,
    enrollment: credential.success,
  });
}
