import { KeyUnrecognized } from '@mechane/protocol';
import { HttpHeader } from '@mechane/records';

type BearerTokenInput = { readonly authorization: string };
type ReadBearerTokenInput = { readonly request: Request };

export function bearerToken({ authorization }: BearerTokenInput): string | null {
  return /^Bearer ([^\s]+)$/iu.exec(authorization)?.[1] ?? null;
}

/** Only a missing header permits fallback to a browser session. */
export function readBearerToken({ request }: ReadBearerTokenInput): string | null {
  const authorization = request.headers.get(HttpHeader.Authorization);

  if (authorization === null) {
    return null;
  }

  const token = bearerToken({ authorization });

  if (token === null) {
    throw new KeyUnrecognized({});
  }

  return token;
}
