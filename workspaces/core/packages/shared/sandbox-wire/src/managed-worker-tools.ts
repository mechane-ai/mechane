import { Option, Schema } from 'effect';

export const WORKER_TOOLS = ['bash', 'edit', 'glob', 'grep', 'read', 'write'] as const;
export const DEFAULT_WORKER_SETTING = { enabled: true, permission_policy: { type: 'always_allow' } } as const;

const Permissions = ['always_allow', 'always_ask', 'auto'] as const;
const Policy = Schema.Struct({ type: Schema.Literals(Permissions) });
export const ManagedToolConfig = Schema.Struct({
  enabled: Schema.OptionFromOptionalNullOr(Schema.Boolean),
  permission_policy: Schema.OptionFromOptionalNullOr(Policy),
});

export type ManagedToolSetting = { readonly enabled: boolean; readonly permission_policy: typeof Policy.Type };

type ResolveManagedToolSettingInput = {
  readonly setting: typeof ManagedToolConfig.Type;
  readonly base: ManagedToolSetting;
};

export function resolveManagedToolSetting({ setting, base }: ResolveManagedToolSettingInput): ManagedToolSetting {
  return {
    enabled: Option.getOrElse(setting.enabled, () => base.enabled),
    permission_policy: Option.getOrElse(setting.permission_policy, () => base.permission_policy),
  };
}

const Builtins = [...WORKER_TOOLS, 'web_fetch', 'web_search'] as const;
const Builtin = Schema.Literals(Builtins);
const TOOLSET = 'agent_toolset_20260401';
const Override = Schema.Struct({ ...ManagedToolConfig.fields, name: Builtin, type: Schema.optionalKey(Builtin) });
const DedicatedTools = Schema.Tuple([
  Schema.Struct({
    type: Schema.Literal(TOOLSET),
    default_config: Schema.OptionFromOptionalNullOr(ManagedToolConfig),
    configs: Schema.optionalKey(Schema.Array(Override)),
  }),
]);

/** A direct wake cannot consult a model or wait for a permission prompt. */
export function hasDedicatedBash(value: unknown): boolean {
  const decoded = Schema.decodeUnknownResult(DedicatedTools, { onExcessProperty: 'error' })(value);

  if (decoded._tag === 'Failure') {
    return false;
  }

  const [tools] = decoded.success;
  const defaults = Option.match(tools.default_config, {
    onNone: () => DEFAULT_WORKER_SETTING,
    onSome: (config) => resolveManagedToolSetting({ setting: config, base: DEFAULT_WORKER_SETTING }),
  });
  const overrides = new Map<string, ManagedToolSetting>();

  for (const entry of tools.configs ?? []) {
    if (overrides.has(entry.name) || (entry.type !== undefined && entry.type !== entry.name)) {
      return false;
    }

    const setting = resolveManagedToolSetting({ setting: entry, base: defaults });

    if (entry.name !== 'bash' && setting.enabled) {
      return false;
    }

    overrides.set(entry.name, setting);
  }

  const bash = overrides.get('bash') ?? defaults;

  return (
    bash.enabled &&
    bash.permission_policy.type === 'always_allow' &&
    WORKER_TOOLS.every((name) => name === 'bash' || !(overrides.get(name) ?? defaults).enabled)
  );
}
