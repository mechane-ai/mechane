import type { RuntimeBindings } from './types.ts';

type Sessions = RuntimeBindings['SESSIONS'];
export type SessionNamespace = Pick<Sessions, 'getByName'> &
  Partial<Pick<Sessions, 'idFromName' | 'get'>> & { readonly getExisting?: Sessions['get'] };

type Inspection = { readonly sessions: SessionNamespace; readonly name: string };

export function inspectionStub({ sessions, name }: Inspection): DurableObjectStub {
  if (sessions.idFromName !== undefined) {
    const id = sessions.idFromName(name);

    if (sessions.getExisting !== undefined) {
      return sessions.getExisting(id);
    }

    if (sessions.get !== undefined) {
      return sessions.get(id);
    }
  }

  // Name-only hosts rely on the dedicated endpoint to reject empty identities before opening storage.
  return sessions.getByName(name);
}

type AddressInput = {
  readonly state: Pick<DurableObjectState, 'id'>;
  readonly bindings: RuntimeBindings;
  readonly name: string;
};

/** Bind an incoming request to the named session actor that actually received it. */
export function ownsSessionAddress({ state, bindings, name }: AddressInput): boolean {
  return state.id.equals(bindings.SESSIONS.idFromName(name));
}
