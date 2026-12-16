import type { ControlStore } from '@mechane/control-store';
import { HttpHeader, HttpMethod, HttpStatusCode } from '@mechane/records';
import type { RuntimeConfiguration } from '@mechane/runtime';
import {
  InstalledDrainReport,
  InstalledHandoff,
  SANDBOX_INSTALLED_DRAIN_PATH,
  SANDBOX_INSTALLED_HANDOFF_PATH,
} from '@mechane/sandbox-wire';
import { Result, Schema } from 'effect';
import { createHash } from 'node:crypto';
import { readJsonBody } from '../http/body.ts';
import { respondFailure } from '../http/failure.ts';
import { refuseInternalRequest } from '../http/internal-authorization.ts';
import { drainInstalledAllocations } from './installed-drain.ts';

type SandboxOwnersInput = { readonly store: ControlStore; readonly configuration: RuntimeConfiguration };

async function authorizeHandoff({ store, configuration }: SandboxOwnersInput, request: Request) {
  const decoded = Schema.decodeUnknownResult(InstalledHandoff, { onExcessProperty: 'error' })(
    await readJsonBody(request),
  );

  if (Result.isFailure(decoded)) {
    return HttpStatusCode.BadRequest;
  }

  const target = decoded.success;
  const grant = await store.managed.worker.allocations.resumeStartup({
    ...target,
    origin: configuration.toolOrigin,
    signingKey: configuration.sandbox.bearer,
  });

  if (grant === null || grant.workId !== target.workId) {
    return HttpStatusCode.Conflict;
  }

  const fingerprint = createHash('sha256').update(grant.workSecret).digest('hex');

  if (fingerprint !== target.fingerprint) {
    return HttpStatusCode.Conflict;
  }

  return HttpStatusCode.NoContent;
}

export function createSandboxOwnersHandler({ store, configuration }: SandboxOwnersInput) {
  return async function sandboxOwners(request: Request): Promise<Response | null> {
    const url = new URL(request.url);

    if (url.pathname !== SANDBOX_INSTALLED_DRAIN_PATH && url.pathname !== SANDBOX_INSTALLED_HANDOFF_PATH) {
      return null;
    }

    const headers = { [HttpHeader.CacheControl]: 'no-store' };

    const refusal = refuseInternalRequest({ request, bearer: configuration.sandbox.bearer, method: HttpMethod.Post });

    if (refusal !== null) {
      return refusal;
    }

    try {
      if (url.pathname === SANDBOX_INSTALLED_HANDOFF_PATH) {
        const status = await authorizeHandoff({ store, configuration }, request);

        return new Response(null, { status, headers });
      }

      const report = await drainInstalledAllocations({ store, configuration });

      return Response.json(Schema.encodeSync(InstalledDrainReport)(report), { headers });
    } catch (failure) {
      return respondFailure({ failure, request });
    }
  };
}
