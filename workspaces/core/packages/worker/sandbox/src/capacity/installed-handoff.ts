import { HttpHeader, HttpMethod, HttpStatusCode, MediaType } from '@mechane/records';
import { SANDBOX_INSTALLED_HANDOFF_PATH } from '@mechane/sandbox-wire';
import type { InstalledHandoff, ManagedWorkerClaimWire, SandboxOwner } from '@mechane/sandbox-wire';
import { Duration } from 'effect';
import { createHash } from 'node:crypto';
import type { SandboxRuntimeSettings } from '../environment.ts';
import { sandboxServiceKey } from './runtime-transport.ts';

type HandoffInput = {
  readonly settings: SandboxRuntimeSettings;
  readonly owner: SandboxOwner;
  readonly generation: number;
  readonly claim: ManagedWorkerClaimWire;
};

const HANDOFF_TIMEOUT = Duration.seconds(5);

/** Preparation and observation may outlive the grant the caller used to start this machine. */
export async function canHandoffInstalledWorker({
  settings,
  owner,
  generation,
  claim,
}: HandoffInput): Promise<boolean> {
  const { environmentId, sessionId, workId } = claim;
  const fingerprint = createHash('sha256').update(claim.workSecret).digest('hex');
  const input: typeof InstalledHandoff.Encoded = {
    workspaceId: owner.workspaceId,
    environmentId,
    sessionId,
    generation,
    workId,
    fingerprint,
  };
  const bearer = await sandboxServiceKey({ settings });
  const response = await fetch(new URL(SANDBOX_INSTALLED_HANDOFF_PATH, settings.origin), {
    method: HttpMethod.Post,
    headers: { [HttpHeader.Authorization]: `Bearer ${bearer}`, [HttpHeader.ContentType]: MediaType.Json },
    body: JSON.stringify(input),
    redirect: 'manual',
    signal: AbortSignal.timeout(Duration.toMillis(HANDOFF_TIMEOUT)),
  });

  await response.body?.cancel();

  return response.status === HttpStatusCode.NoContent;
}
