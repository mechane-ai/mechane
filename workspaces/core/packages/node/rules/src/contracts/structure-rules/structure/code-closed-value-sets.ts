import { AST_GREP_DEFAULTS, FileRole, RolloutPhase, RuleStatus } from '@mechane/rule-shapes';
import type { ContractEnforcement } from '@mechane/rule-shapes';
import { Option } from 'effect';

/** A local copy of a contract-014 ast-grep rule, kept without loading retired rules from the asset folder. */
const CLOSED_VALUE_COPY = {
  ...AST_GREP_DEFAULTS,
  standard: 'SC-12',
  status: RuleStatus.Enforced,
  phase: RolloutPhase.DataShapes,
} as const;

/**
 * What enforces `code-closed-value-sets`: HTTP methods and status codes by their sets, in the test support package too,
 * fixed membership lists as sets, and tagged unions built by their schema.
 */
export const codeClosedValueSets = {
  values: {},
  rules: [
    {
      ...CLOSED_VALUE_COPY,
      name: 'http-method-literals-typescript',
      derivedFrom: Option.some({
        asset: 'assets/ast-grep/rules/http-method-literals-typescript.yml',
        hash: 'blake3:3c7e614f3e9435da9b37525e0427a13aa981c98088800c2dfca7daf9ed30521d',
      }),
      violation: ["const init = { method: 'POST' };", "const methods = ['GET', 'HEAD'];"],
      allowed: ['const init = { method: HttpMethod.Post };'],
    },
    {
      ...CLOSED_VALUE_COPY,
      name: 'http-status-literals-typescript',
      derivedFrom: Option.some({
        asset: 'assets/ast-grep/rules/http-status-literals-typescript.yml',
        hash: 'blake3:ed4e21fb25e6f843678bd53bc5fe489cfc2608a4befa2d3adbd1e60231147427',
      }),
      violation: ['const answer = { status: 404 };'],
      allowed: ['const answer = { status: HttpStatusCode.NotFound };'],
    },
    {
      ...CLOSED_VALUE_COPY,
      name: 'membership-lists-typescript',
      standard: '014',
      derivedFrom: Option.some({
        asset: 'assets/ast-grep/rules/membership-lists-typescript.yml',
        hash: 'blake3:e6c333a36a7a55d99c97814c9dbc6bf799aebb5245dd13142f6d6c8261379f44',
      }),
      violation: ['const isEnded = [State.Stopped, State.Failed].includes(state);'],
      allowed: ['const isEnded = ENDED_STATES.has(state);'],
    },
    {
      ...CLOSED_VALUE_COPY,
      name: 'testing-http-method-literals',
      derivedFrom: Option.some({
        asset: 'assets/ast-grep/rules/http-method-literals-typescript.yml',
        hash: 'blake3:3c7e614f3e9435da9b37525e0427a13aa981c98088800c2dfca7daf9ed30521d',
      }),
      violation: [
        "const answer = await fetch(url, { method: 'POST' });",
        "export const verb = 'POST';",
        "type ReadMethod = 'GET' | 'HEAD';",
        "if (request.method === 'head') { stop(); }",
      ],
      allowed: ['const answer = await fetch(url, { method: HttpMethod.Post });', "const ref = 'HEAD';"],
    },
    {
      ...CLOSED_VALUE_COPY,
      name: 'testing-http-status-literals',
      derivedFrom: Option.some({
        asset: 'assets/ast-grep/rules/http-status-literals-typescript.yml',
        hash: 'blake3:ed4e21fb25e6f843678bd53bc5fe489cfc2608a4befa2d3adbd1e60231147427',
      }),
      violation: ['expect({ status: 404 });', 'type ErrorStatus = 404 | 410;', 'response.status = 500;'],
      allowed: ['expect({ status: HttpStatusCode.NotFound });', 'const limit = { attempts: 404 };'],
    },
    {
      ...AST_GREP_DEFAULTS,
      name: 'hand-written-tag',
      exemptRoles: [FileRole.NativeRuntime, FileRole.NativePresentation],
      standard: 'TD-20',
      status: RuleStatus.Enforced,
      phase: RolloutPhase.DataShapes,
      violation: ["type Answer = { readonly _tag: 'Settled' };", "const answer = { _tag: 'Settled', receipt };"],
      allowed: ['const answer = Answer.cases.Settled.make({ receipt });'],
    },
    {
      ...AST_GREP_DEFAULTS,
      name: 'raw-literal-schema',
      exemptRoles: [FileRole.NativeRuntime, FileRole.NativePresentation],
      standard: 'TD-19',
      status: RuleStatus.Enforced,
      phase: RolloutPhase.DataShapes,
      violation: ["const Step = Schema.Literal('approve');", "const Status = Schema.Literals(['starting', 'ready']);"],
      allowed: [
        'const Step = Schema.Literal(DeviceStep.Approve);',
        'const Status = Schema.Literals([MachineStatus.Starting, MachineStatus.Ready]);',
      ],
    },
  ],
} as const satisfies ContractEnforcement;
