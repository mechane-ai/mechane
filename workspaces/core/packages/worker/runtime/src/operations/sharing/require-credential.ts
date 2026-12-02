import { KeyUnrecognized } from '@mechane/protocol';
import type { AuthCaller } from '../types.ts';

export function requireSharingCredential(caller: AuthCaller): string {
  if (caller.authKind !== 'sharing') {
    throw new KeyUnrecognized({});
  }

  return caller.tokenHash;
}
