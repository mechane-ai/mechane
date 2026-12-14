import { RecordId } from '@mechane/records';
import { INSTALLED_WAKE_COMMAND } from '@mechane/sandbox-wire';
import type { ExecutionEnvironment } from '@mechane/sandbox-wire';
import { Duration, Effect, Predicate, Record, Redacted, Result, Schema } from 'effect';
import type { Scope } from 'effect';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { CERTIFICATE_VARIABLES } from '../certificate-environment.ts';
import { InstalledCommandFailed } from '../errors.ts';
import { killGroup } from '../executions/kill-group.ts';
import type { ExecutionUnkillable } from '../executions/kill-group.ts';

const SYSTEM_PATH = '/usr/local/bin:/usr/bin:/bin';
const COMMAND_PREFIX = 'mechane-run ';
const COMMAND_TIMEOUT = Duration.minutes(5);
const TERMINATION_GRACE = Duration.seconds(2);
const FAILURE_REASON = 'The Bash command could not finish';
const INHERITED_VARIABLES = ['HOME', 'JAVA_TOOL_OPTIONS', ...CERTIFICATE_VARIABLES] as const;
const RESERVED_VARIABLES: ReadonlySet<string> = new Set([
  ...INHERITED_VARIABLES,
  'PATH',
  'SHELL',
  'BASH_ENV',
  'ENV',
  'BASHOPTS',
  'SHELLOPTS',
  'PS4',
  'NODE_OPTIONS',
  'GCONV_PATH',
  'LOCPATH',
  'GLIBC_TUNABLES',
]);
const RESERVED_PREFIX = /^(?:MECHANE_|LD_|DYLD_)/u;
const decodeCommand = Schema.decodeUnknownResult(Schema.Struct({ command: Schema.String }), {
  onExcessProperty: 'error',
});
const decodeId = Schema.decodeUnknownResult(RecordId);

type RestrictedEnvironment = {
  readonly workdir: string;
  readonly shell: Readonly<Record<string, string>>;
  readonly variables: ExecutionEnvironment['variables'];
  readonly restrictedCommand: NonNullable<ExecutionEnvironment['restrictedCommand']>;
};

type RestrictedRun = RestrictedEnvironment & { readonly input: unknown; readonly signal: AbortSignal };
type CommandWait = {
  readonly child: ChildProcess;
  readonly signal: AbortSignal;
  readonly failure: InstalledCommandFailed;
};

function restrictedEnvironment({
  workdir,
  shell,
  variables,
  restrictedCommand,
}: RestrictedEnvironment): Readonly<Record<string, string>> {
  const environment: Record<string, string> = { PATH: SYSTEM_PATH, MECHANE_WORKSPACE_DIR: workdir };

  for (const name of INHERITED_VARIABLES) {
    const value = shell[name];

    if (!Predicate.isUndefined(value)) {
      environment[name] = value;
    }
  }

  const secrets = Record.map(restrictedCommand.secrets, Redacted.value);
  const grant = { ...variables, ...secrets };

  for (const [name, value] of Record.toEntries(grant)) {
    if (!RESERVED_VARIABLES.has(name) && !RESERVED_PREFIX.test(name)) {
      environment[name] = value;
    }
  }

  return environment;
}

const stopCommand = Effect.fn('stopRestrictedCommand')(function* ({
  pid,
  exitCode,
  signalCode,
}: ChildProcess): Effect.fn.Return<void, ExecutionUnkillable> {
  if (Predicate.isUndefined(pid)) {
    return;
  }

  if (exitCode === null && signalCode === null) {
    const terminate = killGroup({ groupId: pid, signal: 'SIGTERM' });

    yield* terminate.pipe(Effect.catchTags({ ExecutionUnkillable: () => Effect.void }));
    yield* Effect.sleep(TERMINATION_GRACE);
  }

  yield* killGroup({ groupId: pid });
});

const waitForCommand = Effect.fn('waitForRestrictedCommand')(function* ({
  child,
  signal,
  failure,
}: CommandWait): Effect.fn.Return<string, InstalledCommandFailed> {
  return yield* Effect.callback<string, InstalledCommandFailed>((resume) => {
    function failed(): void {
      signal.removeEventListener('abort', failed);
      resume(failure);
    }

    child.once('error', failed);
    child.once('close', (status) => {
      signal.removeEventListener('abort', failed);

      if (status === 0) {
        resume(Effect.succeed('Command completed'));

        return;
      }

      resume(failure);
    });
    signal.addEventListener('abort', failed, { once: true });

    if (signal.aborted) {
      failed();
    }

    return Effect.sync(() => signal.removeEventListener('abort', failed));
  });
});

export const runRestrictedCommand = Effect.fn('runRestrictedCommand')(function* ({
  input,
  workdir,
  shell,
  variables,
  restrictedCommand,
  signal,
}: RestrictedRun): Effect.fn.Return<string, InstalledCommandFailed, Scope.Scope> {
  const failure = new InstalledCommandFailed({ reason: FAILURE_REASON });
  const decoded = decodeCommand(input);

  if (signal.aborted || Result.isFailure(decoded)) {
    return yield* failure;
  }

  const { runId } = restrictedCommand;
  const { command } = decoded.success;

  if (Predicate.isUndefined(runId) ? !command.startsWith(COMMAND_PREFIX) : command !== INSTALLED_WAKE_COMMAND) {
    return yield* failure;
  }

  const argument = runId ?? command.slice(COMMAND_PREFIX.length);
  const identifier = decodeId(argument);

  if (Result.isFailure(identifier) || identifier.success !== argument) {
    return yield* failure;
  }

  const env = restrictedEnvironment({ workdir, shell, variables, restrictedCommand });

  // Bash privileged mode also disables environment-driven shell startup.
  const args = ['--noprofile', '--norc', '-p', '-c', restrictedCommand.script, '--', identifier.success];
  const start = Effect.try({
    try: () => spawn('/bin/bash', args, { cwd: '/', env, detached: true, stdio: 'ignore' }),
    catch: () => new InstalledCommandFailed({ reason: FAILURE_REASON }),
  });

  const child = yield* Effect.acquireRelease(start, (spawned) =>
    stopCommand(spawned).pipe(
      Effect.mapError(() => failure),
      Effect.orDie,
    ),
  );
  const running = waitForCommand({ child, signal, failure });

  return yield* running.pipe(Effect.timeoutOrElse({ duration: COMMAND_TIMEOUT, orElse: () => failure }));
}, Effect.scoped);
