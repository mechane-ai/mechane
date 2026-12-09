import { AST_GREP_DEFAULTS, RolloutPhase, RuleStatus } from '@mechane/rule-shapes';

/** The rules of what `code-style` writes inside a function: tagged failures and HTTP constants. */
export const STYLE_CONTENT_RULES = [
  {
    ...AST_GREP_DEFAULTS,
    name: 'untyped-failure',
    standard: 'SC-09',
    status: RuleStatus.Enforced,
    phase: RolloutPhase.DataShapes,
    violation: [
      'return Promise.reject(new MachineStopped({ machineId }));',
      'const row = Option.getOrThrowWith(found, () => new RowMissing({ mechId }));',
      "const failure = new CredentialsFailed({ operation: 'write the key file', reason: String(cause) });",
    ],
    allowed: [
      'return Result.fail(new LauncherRefused({ machineId, status, reason }));',
      'const failure = new CredentialsFailed({ step: CredentialsStep.WriteKeyFile, path, reason: String(cause) });',
    ],
  },
  {
    ...AST_GREP_DEFAULTS,
    name: 'http-literal',
    standard: 'SC-12',
    status: RuleStatus.Enforced,
    phase: RolloutPhase.DataShapes,
    violation: [
      "const headers = { 'content-type': 'application/json' };",
      'const FAMILY_STATUS = { NotFound: 404 };',
      'const expected = { expectedStatus: 404 };',
      "const READ_METHODS = { probe: 'HEAD' };",
    ],
    allowed: [
      'const headers = { [HttpHeader.ContentType]: MediaType.Json };',
      'const FAMILY_STATUS = { NotFound: HttpStatusCode.NotFound };',
      'const expected = { expectedStatus: HttpStatusCode.NotFound };',
      "const ref = { branch: 'HEAD' };",
    ],
  },
] as const;
