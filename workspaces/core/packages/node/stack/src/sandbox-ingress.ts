import { HttpHeader, HttpMethod, HttpStatusCode } from '@mechane/records';
import {
  installedComputerAccess,
  MANAGED_WORK_PATH,
  ManagedSandboxWorkAction,
  ManagedWorkerAllocation,
} from '@mechane/sandbox-wire';
import { Option, Result, Schema } from 'effect';
import { startHttpService } from './fixtures/http.ts';
import type { SandboxAcknowledgementFixture } from './types.ts';

const REQUEST_TIMEOUT_MS = 60_000;
const ADMISSION_WAIT_MS = 50_000;
const RETRY_AFTER_SECONDS = '1';
const SESSION_PATH_SEGMENTS = 3;
const BODYLESS_METHODS: ReadonlySet<string> = new Set([HttpMethod.Get, HttpMethod.Head]);

const Reconcile = Schema.fromJsonString(
  Schema.Struct({ action: Schema.Literals([ManagedSandboxWorkAction.Touch, ManagedSandboxWorkAction.Release]) }),
);

const Acknowledgement = Schema.fromJsonString(
  Schema.Struct({
    ...ManagedWorkerAllocation.fields,
    action: Schema.Literals([ManagedSandboxWorkAction.Start, ManagedSandboxWorkAction.Release]),
  }),
);

const HOP_HEADERS: ReadonlySet<string> = new Set([
  HttpHeader.Host,
  HttpHeader.ProxyAuthorization,
  'connection',
  'transfer-encoding',
]);

type IngressInput = { readonly target: URL };
type Admission = ReturnType<typeof Promise.withResolvers<void>>;

export type SandboxIngress = {
  readonly origin: URL;
  readonly dropAcknowledgements: (input: SandboxAcknowledgementFixture) => () => void;
  readonly hold: () => Promise<void>;
  readonly resume: () => void;
  readonly isHeld: () => boolean;
  readonly close: () => Promise<void>;
};

/** The local owner fences new environment requests while native retirement and source replacement finish. */
export async function startSandboxIngress({ target }: IngressInput): Promise<SandboxIngress> {
  const state: { admission: Admission | undefined; isClosed: boolean } = { admission: undefined, isClosed: false };
  const pending = new Set<Promise<void>>();
  const faults = new Map<string, SandboxAcknowledgementFixture>();

  function unavailable(): Response {
    return Response.json(
      { error: 'The local environment is applying source changes' },
      { status: HttpStatusCode.Unavailable, headers: { [HttpHeader.RetryAfter]: RETRY_AFTER_SECONDS } },
    );
  }

  async function reserve(request: Request): Promise<Admission | undefined> {
    // Only a start can allocate an installed machine. Its existing worker must still finish tools and save its home.
    const finishing = state.admission !== undefined && (await mayFinishInstalledWork(request));
    const expired = Promise.withResolvers<void>();
    const timer = setTimeout(expired.resolve, ADMISSION_WAIT_MS);
    const deadlineMs = Date.now() + ADMISSION_WAIT_MS;

    try {
      if (!finishing) {
        while (state.admission !== undefined && !state.isClosed && Date.now() < deadlineMs) {
          await Promise.race([state.admission.promise, expired.promise]);
        }

        if (state.admission !== undefined) {
          return undefined;
        }
      }

      if (state.isClosed) {
        return undefined;
      }

      const settled = Promise.withResolvers<void>();

      pending.add(settled.promise);

      return settled;
    } finally {
      clearTimeout(timer);
    }
  }

  const service = await startHttpService(async (request) => {
    const settled = await reserve(request);

    if (settled === undefined) {
      return unavailable();
    }

    try {
      return await forward(request, target, faults);
    } catch {
      return unavailable();
    } finally {
      pending.delete(settled.promise);
      settled.resolve();
    }
  });

  return {
    origin: service.origin,
    dropAcknowledgements: (fixture) => {
      if (faults.has(fixture.sessionId)) {
        throw new Error('This session already has a sandbox acknowledgement fixture');
      }

      faults.set(fixture.sessionId, fixture);

      return () => {
        if (faults.get(fixture.sessionId) === fixture) {
          faults.delete(fixture.sessionId);
        }
      };
    },
    hold: async () => {
      state.admission ??= Promise.withResolvers<void>();

      await Promise.all(pending);
    },
    resume: () => {
      const held = state.admission;

      state.admission = undefined;

      held?.resolve();
    },
    isHeld: () => state.admission !== undefined,
    close: async () => {
      state.isClosed = true;

      faults.clear();
      state.admission?.resolve();

      await service.close();
    },
  };
}

async function forward(request: Request, target: URL, faults: ReadonlyMap<string, SandboxAcknowledgementFixture>) {
  const received = new URL(request.url);
  const url = new URL(received.pathname + received.search, target);
  const headers = new Headers(request.headers);

  for (const name of HOP_HEADERS) {
    headers.delete(name);
  }

  const options: RequestInit = { method: request.method, headers, redirect: 'manual' };

  if (!BODYLESS_METHODS.has(request.method)) {
    options.body = new Uint8Array(await request.arrayBuffer());
  }

  async function send(): Promise<Response> {
    return await fetch(url, { ...options, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  }

  const response = await send();

  if (faults.size === 0 || url.pathname !== MANAGED_WORK_PATH || request.method !== HttpMethod.Post) {
    return response;
  }

  const fixture = acknowledgedFixture(faults, options.body, response.status);

  if (fixture === undefined) {
    return response;
  }

  if (fixture.action === ManagedSandboxWorkAction.Start) {
    fixture.dropped();
  } else {
    fixture.dropped(async () => {
      const repeated = await send();

      await repeated.body?.cancel();

      return repeated.status;
    });
  }

  await response.body?.cancel();

  return new Response(null, { status: HttpStatusCode.BadGateway });
}

function acknowledgedFixture(
  faults: ReadonlyMap<string, SandboxAcknowledgementFixture>,
  body: RequestInit['body'],
  status: number,
): SandboxAcknowledgementFixture | undefined {
  if (!(body instanceof Uint8Array)) {
    return undefined;
  }

  const command = Schema.decodeUnknownResult(Acknowledgement)(new TextDecoder().decode(body));

  if (Result.isFailure(command)) {
    return undefined;
  }

  const { sessionId, generation, action } = command.success;
  const fixture = faults.get(sessionId);

  if (fixture === undefined || fixture.action !== action) {
    return undefined;
  }

  if (fixture.action === ManagedSandboxWorkAction.Start && status === HttpStatusCode.Accepted) {
    return fixture;
  }

  if (
    fixture.action === ManagedSandboxWorkAction.Release &&
    fixture.generation === generation &&
    status === HttpStatusCode.NoContent
  ) {
    return fixture;
  }

  return undefined;
}

async function mayFinishInstalledWork(request: Request): Promise<boolean> {
  const { pathname } = new URL(request.url);

  if (pathname.startsWith(`${MANAGED_WORK_PATH}/`)) {
    const parts = pathname.slice(MANAGED_WORK_PATH.length + 1).split('/');
    const resource = parts.slice(SESSION_PATH_SEGMENTS).join('/');

    return Option.isSome(installedComputerAccess({ method: request.method, resource }));
  }

  if (pathname !== MANAGED_WORK_PATH) {
    return false;
  }

  if (request.method === HttpMethod.Delete || request.method === HttpMethod.Head) {
    return true;
  }

  if (request.method !== HttpMethod.Post) {
    return false;
  }

  const body = await request.clone().text();

  return Result.isSuccess(Schema.decodeUnknownResult(Reconcile)(body));
}
