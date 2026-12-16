import { HttpMethod, HttpStatusCode } from '@mechane/records';
import {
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
  const { stub } = await boundManagedSandbox({ environment, session: command });
  const { generation } = command;

  switch (command.action) {
    case ManagedSandboxWorkAction.Start: {
      const claim = Schema.encodeSync(ManagedWorkerClaim)(command);
      const version = request.headers.get(MANAGED_WORK_DURABILITY_HEADER);
      const isToolDurabilityEnforced = version === MANAGED_WORK_DURABILITY_VERSION;

      if (command.runtime !== undefined) {
        const runtime = Schema.encodeSync(ManagedRuntimeSpec)(command.runtime);

        return new Response(null, {
          status: await stub.managedStart({ generation, claim, isToolDurabilityEnforced, runtime }),
        });
      }

      return new Response(null, { status: await stub.managedStart({ generation, claim, isToolDurabilityEnforced }) });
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
      return new Response(null, { status: await stub.managedTouch({ generation }) });
    case ManagedSandboxWorkAction.Release:
      return new Response(null, { status: await stub.managedRelease({ generation }) });
  }
}
