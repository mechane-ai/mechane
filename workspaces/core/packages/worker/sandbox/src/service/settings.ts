import type { SandboxServiceIdentity } from '@mechane/sandbox-wire';
import { InstalledWorkspaceObservation } from '@mechane/sandbox-wire';
import { Option, Result, Schema } from 'effect';
import type { SandboxEnvironment } from '../environment.ts';

/** The same sandbox binding can be composed into the application Worker or the local environment entry. */
export type SandboxBinding<T extends Rpc.DurableObjectBranded> = SandboxEnvironment & {
  readonly SANDBOXES: DurableObjectNamespace<T>;
};

type SandboxStubInput<T extends Rpc.DurableObjectBranded> = { readonly environment: SandboxBinding<T> } & (
  | { readonly identity: SandboxServiceIdentity }
  | { readonly name: string }
);

export function sandboxStub<T extends Rpc.DurableObjectBranded>(input: SandboxStubInput<T>): DurableObjectStub<T> {
  if ('name' in input) {
    return input.environment.SANDBOXES.getByName(input.name);
  }

  const { workspaceId, mechId } = input.identity;
  const name = JSON.stringify([workspaceId, mechId]);

  return input.environment.SANDBOXES.getByName(name);
}

export function passiveSandboxStub<T extends Rpc.DurableObjectBranded>({
  environment,
  name,
}: {
  readonly environment: SandboxBinding<T>;
  readonly name: string;
}) {
  return passiveStub(environment.SANDBOXES, name);
}

export type ReadNamespace<T> = Pick<DurableObjectNamespace, 'idFromName'> & {
  readonly get: (id: DurableObjectId) => T;
  readonly getExisting?: (id: DurableObjectId) => T;
};

/** Some hosts only expose get. The read-only constructor and RPC must leave an unbound identity empty. */
export function passiveStub<T>(namespace: ReadNamespace<T>, name: string): T {
  const id = namespace.idFromName(name);

  if (namespace.getExisting !== undefined) {
    return namespace.getExisting(id);
  }

  return namespace.get(id);
}

const PROBE_NAME = 'mechane-provider-scope';
export function namespaceId(namespace: Pick<DurableObjectNamespace, 'idFromName'>): Option.Option<string> {
  const identity = Result.try(() => namespace.idFromName(PROBE_NAME).toString());
  const decoded = Schema.decodeUnknownResult(InstalledWorkspaceObservation.fields.configuredMachineNamespaceId)(
    Result.getOrNull(identity),
  );

  return Option.flatten(Result.getSuccess(decoded));
}
