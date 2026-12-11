import { RequestInvalid } from '@mechane/protocol';
import type { ExecutionAccess } from '@mechane/protocol';
import { Record } from 'effect';

export function executionCredentialReferences(access: ExecutionAccess): ReadonlyArray<string> {
  const secrets = access.restrictedCommand?.secrets ?? access.secrets;

  if (Record.keys(access.variables).some((name) => Object.hasOwn(secrets, name))) {
    throw new RequestInvalid({ reason: 'an execution variable cannot also name a secret' });
  }

  return Record.values(secrets);
}
