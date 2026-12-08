import { spawn } from 'node:child_process';
import type { CliInput, CliNotice, CliResult, RunningCli } from './types.ts';

const CLI_TIMEOUT_MS = 90_000;
const OUTPUT_MAX_BYTES = 4_194_304;

const APPROVAL_NOTICE =
  /[Oo]pen (\S+)(?:, sign in, and type the code | and confirm that the wake review pairing code is )([A-Z]+-[A-Z]+)/u;

const WAKE_APPROVAL_NOTICE = /Open (\S+) to review in the Console instead/u;
type NoticeReader<Value> = (stderr: string) => Value | undefined;

export function startCli({ stack, account, args, environment = {}, inputText }: CliInput): RunningCli {
  const variables = {
    PATH: process.env['PATH'] ?? '',
    LANG: 'C.UTF-8',
    MECHANE_ORIGIN: stack.origin.origin,
    XDG_CONFIG_HOME: account.configurationRoot,
    ...environment,
  };

  const commandArgs = [...stack.cli.args, ...args, '--output', 'json'];
  const child = spawn(stack.cli.command, commandArgs, { env: variables, stdio: 'pipe' });

  child.stdin.on('error', () => child.kill('SIGKILL'));
  child.stdin.end(inputText);

  const output = { stdout: '', stderr: '', bytes: 0 };
  const notices = new Set<() => void>();
  const timeout = setTimeout(() => child.kill('SIGKILL'), CLI_TIMEOUT_MS);

  const finished = new Promise<CliResult>((resolve, reject) => {
    child.once('error', () => reject(new Error('The CLI could not start')));
    child.once('close', (status, signal) => {
      clearTimeout(timeout);
      resolve({ status, signal, stdout: output.stdout, stderr: output.stderr });
    });
  });

  function receive(channel: 'stdout' | 'stderr', value: Buffer): void {
    output.bytes += value.length;

    if (output.bytes > OUTPUT_MAX_BYTES) {
      child.kill('SIGKILL');

      return;
    }

    output[channel] += value.toString('utf8');

    for (const notify of notices) {
      notify();
    }
  }

  child.stdout.on('data', (value: Buffer) => receive('stdout', value));
  child.stderr.on('data', (value: Buffer) => receive('stderr', value));

  async function waitForNotice<Value>(read: NoticeReader<Value>): Promise<Value> {
    const existing = read(output.stderr);

    if (existing !== undefined) {
      return existing;
    }

    const received = new Promise<Value>((resolve) => {
      function notify(): void {
        const notice = read(output.stderr);

        if (notice !== undefined) {
          notices.delete(notify);
          resolve(notice);
        }
      }

      notices.add(notify);
    });

    const stopped = finished.then(() => {
      throw new Error('The CLI exited before requesting approval');
    });

    return await Promise.race([received, stopped]);
  }

  function readDeviceNotice(stderr: string): CliNotice | undefined {
    const match = APPROVAL_NOTICE.exec(stderr);

    if (match?.[1] !== undefined && match[2] !== undefined) {
      return { url: new URL(match[1]), userCode: match[2] };
    }

    return undefined;
  }

  function readWakeNotice(stderr: string): URL | undefined {
    const match = WAKE_APPROVAL_NOTICE.exec(stderr);

    if (match?.[1] !== undefined) {
      return new URL(match[1]);
    }

    return undefined;
  }

  async function stop(): Promise<void> {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
    }

    await finished;
  }

  return {
    finished,
    waitForApproval: () => waitForNotice(readDeviceNotice),
    waitForWakeApproval: () => waitForNotice(readWakeNotice),
    stop,
  };
}
