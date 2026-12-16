import { HttpMethod, HttpStatusCode } from '@mechane/records';
import {
  MANAGED_PROVIDER_SCOPE_HEADER,
  MANAGED_RELEASE_GENERATION_HEADER,
  MANAGED_WORK_DURABILITY_HEADER,
  MANAGED_WORK_DURABILITY_VERSION,
  ManagedGuestReplacement,
  ManagedRuntimeSpec,
  ManagedSandboxWorkAction,
  ManagedWorkerAllocation,
  ManagedWorkerClaim,
  ManagedWorkerStart,
} from '@mechane/sandbox-wire';
import { Schema } from 'effect';
import { installedProviderScope } from './machine-settings.ts';
import { boundManagedSandbox, InstalledSession } from './managed-sandbox.ts';
import type { SandboxServiceEnvironment } from './managed-sandbox.ts';
import { readBody } from './read-body.ts';

const AllocationFields = { ...ManagedWorkerAllocation.fields, ...InstalledSession.fields } as const;
const MANAGED_WORK_METHODS: ReadonlySet<string> = new Set([HttpMethod.Post, HttpMethod.Delete]);

const Action = Schema.Union([
  Schema.Struct({
    ...InstalledSession.fields,
    ...ManagedGuestReplacement.fields,
    action: Schema.Literal(ManagedSandboxWorkAction.Replace),
  }),
  Schema.Struct({
    ...AllocationFields,
    ...ManagedWorkerStart.fields,
    action: Schema.Literal(ManagedSandboxWorkAction.Start),
  }),
  Schema.Struct({
    ...AllocationFields,
    action: Schema.Literals([ManagedSandboxWorkAction.Touch, ManagedSandboxWorkAction.Release]),
  }),
]);

type LaunchInput = { readonly request: Request; readonly environment: SandboxServiceEnvironment };

export async function serveManagedWork({ request, environment }: LaunchInput): Promise<Response> {
  const scope = installedProviderScope({ environment });

  if (request.method === HttpMethod.Head) {
    if (scope === null) {
      return new Response(null, { status: HttpStatusCode.Conflict });
    }

    return new Response(null, {
      status: HttpStatusCode.NoContent,
      headers: { [MANAGED_PROVIDER_SCOPE_HEADER]: scope },
    });
  }

  if (!MANAGED_WORK_METHODS.has(request.method)) {
    return new Response(null, { status: HttpStatusCode.MethodNotAllowed });
  }

  const body = await readBody(request);

  if (request.method === HttpMethod.Delete) {
    const session = Schema.decodeUnknownSync(InstalledSession, { onExcessProperty: 'error' })(body);
    const { stub } = await boundManagedSandbox({ environment, session });

    return new Response(null, { status: await stub.managedDestroy() });
  }

  const command = Schema.decodeUnknownSync(Action, { onExcessProperty: 'error' })(body);

  if (
    command.action !== ManagedSandboxWorkAction.Replace &&
    (scope === null || request.headers.get(MANAGED_PROVIDER_SCOPE_HEADER) !== scope)
  ) {
    return new Response(null, { status: HttpStatusCode.Conflict });
  }

  return await handleManagedWork({ request, environment, command, scope });
}

type ActionInput = LaunchInput & { readonly command: typeof Action.Type; readonly scope: string | null };

async function handleManagedWork({ request, environment, command, scope }: ActionInput): Promise<Response> {
  const { stub } = await boundManagedSandbox({ environment, session: command });
  const { generation } = command;
  const providerScope = String(scope);

  switch (command.action) {
    case ManagedSandboxWorkAction.Start: {
      const claim = Schema.encodeSync(ManagedWorkerClaim)(command);
      const version = request.headers.get(MANAGED_WORK_DURABILITY_HEADER);
      const isToolDurabilityEnforced = version === MANAGED_WORK_DURABILITY_VERSION;

      if (command.runtime !== undefined) {
        const runtime = Schema.encodeSync(ManagedRuntimeSpec)(command.runtime);

        return new Response(null, {
          status: await stub.startScopedWorker({ generation, providerScope, claim, isToolDurabilityEnforced, runtime }),
        });
      }

      return new Response(null, {
        status: await stub.startScopedWorker({ generation, providerScope, claim, isToolDurabilityEnforced }),
      });
    }
    case ManagedSandboxWorkAction.Replace: {
      const replacement = Schema.encodeSync(ManagedGuestReplacement)(command);
      const receipt = await stub.managedReplace({ input: replacement });

      if (receipt === null) {
        return new Response(null, { status: HttpStatusCode.Conflict });
      }

      return Response.json(receipt);
    }
    case ManagedSandboxWorkAction.Touch:
      return new Response(null, { status: await stub.touchScopedWorker({ generation, providerScope }) });
    case ManagedSandboxWorkAction.Release: {
      const isLaunchBound = request.headers.get(MANAGED_RELEASE_GENERATION_HEADER) === String(generation);
      const status = await stub.releaseScopedWorker({ generation, providerScope, isLaunchBound });
      const headers = {
        [MANAGED_PROVIDER_SCOPE_HEADER]: providerScope,
        [MANAGED_RELEASE_GENERATION_HEADER]: String(generation),
      };

      return new Response(null, { status, headers });
    }
  }
}
