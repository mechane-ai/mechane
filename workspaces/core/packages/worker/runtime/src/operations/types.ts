import type { catalog, Operation, OperationInput, OperationName } from '@mechane/protocol';

export type AuthCaller =
  | { readonly authKind: 'sharing'; readonly principalId: null; readonly keyId: null; readonly tokenHash: string }
  | {
      readonly authKind: 'review_client';
      readonly principalId: null;
      readonly keyId: null;
      readonly tokenHash: string;
      readonly continuationKey: string;
    }
  | { readonly authKind: 'exo_wake'; readonly principalId: null; readonly keyId: null; readonly tokenHash: string }
  | { readonly authKind: 'public'; readonly principalId: null; readonly keyId: null }
  | { readonly authKind: 'session'; readonly sessionId: string; readonly principalId: string; readonly keyId: null }
  | { readonly authKind: 'key'; readonly principalId: string; readonly keyId: string };

export type AuthenticatedCaller = Extract<AuthCaller, { readonly principalId: string }>;

export type OperationContext = {
  readonly input: object;
  readonly caller: AuthCaller;
  /** Absent requests the full media; only the Range header crosses into operation handling. */
  readonly mediaRange?: string;
};

export type NamedOperationContext = OperationContext & { readonly name: OperationName };

export type TypedOperationContext<Declaration extends Operation> = {
  readonly input: OperationInput<Declaration>;
  readonly caller: AuthCaller;
  /** Absent requests the full media body. */
  readonly mediaRange?: string;
};

export type OperationHandler = (context: OperationContext) => Promise<unknown>;

export type OperationHandlers = { readonly [Name in keyof typeof catalog]: OperationHandler };
