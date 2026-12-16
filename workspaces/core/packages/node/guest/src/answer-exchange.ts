import type { BrowserFailed, BrowserRuntime } from '@mechane/browser';
import type { RequestInvalid, RouteNotFound } from '@mechane/protocol';
import { HttpHeader, HttpStatusCode, MediaType } from '@mechane/records';
import { CheckpointFailureClass, GuestSegment, GuestWorkspaceFailure } from '@mechane/sandbox-wire';
import { Effect, Schema } from 'effect';
import type { IncomingMessage } from 'node:http';
import { answerCapabilities } from './answer-capabilities.ts';
import { routeBrowser } from './browser/route-browser.ts';
import type { WorkspaceFailed } from './errors.ts';
import { routeEvidence } from './evidence/route-evidence.ts';
import { routeExecution } from './executions/route-execution.ts';
import { guestRequestRoute } from './guest-request-route.ts';
import type { ManagedWorkLauncher } from './managed-work/launch.ts';
import { routeManagedWork } from './managed-work/route.ts';
import type { ProcessFailed } from './processes/process-failed.ts';
import { routeProcess } from './processes/route-process.ts';
import type { ProcessLedger } from './processes/types.ts';
import { respond } from './respond.ts';
import type { Exchange, ExecutionLedger, GuestSettings, ServedAnswer, WorkspaceJournal } from './types.ts';
import { routeWorkspace } from './workspace/route-workspace.ts';

/** The bare 404 of a request for another machine, which tells its caller it reached another machine's guest. */
const NOT_FOUND: Readonly<ServedAnswer> = { status: HttpStatusCode.NotFound, headers: {}, body: '' };

/** The headers of a 400, whose body says what did not decode. */
const REFUSAL_HEADERS = { [HttpHeader.ContentType]: MediaType.PlainText } as const;

const FailureJson = Schema.fromJsonString(GuestWorkspaceFailure);

function workspaceFailureAnswer({
  evidence = { failureClass: CheckpointFailureClass.GuestRefusal },
}: WorkspaceFailed): ServedAnswer {
  const body = Schema.encodeSync(FailureJson)(evidence);

  return { status: HttpStatusCode.Unavailable, headers: { [HttpHeader.ContentType]: MediaType.Json }, body };
}

type AnswerExchangeInput = {
  readonly exchange: Exchange;
  readonly settings: GuestSettings;
  readonly ledger: ExecutionLedger;
  readonly workspace: WorkspaceJournal;
  readonly processes: ProcessLedger;
  readonly browser: BrowserRuntime;
  readonly launchManagedWork: ManagedWorkLauncher;
};

type RouteRequestInput = {
  readonly request: IncomingMessage;
  readonly settings: GuestSettings;
  readonly ledger: ExecutionLedger;
  readonly workspace: WorkspaceJournal;
  readonly processes: ProcessLedger;
  readonly browser: BrowserRuntime;
  readonly launchManagedWork: ManagedWorkLauncher;
};

/**
 * Answers a ready guest's tool and workspace requests. A request for another machine gets a bare 404, and a malformed
 * request gets a 400 with what did not decode.
 */
export const answerExchange = Effect.fn('answerExchange')(function* ({
  exchange,
  settings,
  ledger,
  workspace,
  processes,
  browser,
  launchManagedWork,
}: AnswerExchangeInput): Effect.fn.Return<void> {
  const answer = yield* routeRequest({
    request: exchange.request,
    settings,
    ledger,
    workspace,
    processes,
    browser,
    launchManagedWork,
  }).pipe(
    Effect.catchTags({
      RouteNotFound: () => Effect.succeed(NOT_FOUND),
      RequestInvalid: ({ reason }) =>
        Effect.succeed({ status: HttpStatusCode.BadRequest, headers: REFUSAL_HEADERS, body: reason }),
      WorkspaceFailed: (failure) => Effect.succeed(workspaceFailureAnswer(failure)),
      ProcessFailed: ({ reason }) =>
        Effect.succeed({ status: HttpStatusCode.Unavailable, headers: REFUSAL_HEADERS, body: reason }),
      BrowserFailed: ({ reason }) =>
        Effect.succeed({ status: HttpStatusCode.Unavailable, headers: REFUSAL_HEADERS, body: reason }),
    }),
  );

  respond({ response: exchange.response, answer });
});

/** The answer of the route the request's method and path name below the machine's own path. */
const routeRequest = Effect.fn('routeRequest')(function* ({
  request,
  settings,
  ledger,
  workspace,
  processes,
  browser,
  launchManagedWork,
}: RouteRequestInput): Effect.fn.Return<
  ServedAnswer,
  RouteNotFound | RequestInvalid | WorkspaceFailed | ProcessFailed | BrowserFailed
> {
  const { method, url, resource, rest, notFound } = yield* guestRequestRoute({
    request,
    machineId: settings.machineId,
  });

  switch (resource) {
    case GuestSegment.ManagedWork:
      return yield* routeManagedWork({ request, method, rest, notFound, launch: launchManagedWork });
    case GuestSegment.Capabilities:
      return yield* answerCapabilities({ method, rest, notFound });
    case GuestSegment.Executions:
      return yield* routeExecution({ request, url, method, rest, ledger, notFound });
    case GuestSegment.Processes:
      return yield* routeProcess({ request, method, rest, processes, notFound });
    case GuestSegment.Browser:
      return yield* routeBrowser({ request, method, url, rest, browser, ledger, notFound });
    case GuestSegment.Evidence:
      return yield* routeEvidence({ request, method, url, rest, ledger, home: settings.home, notFound });
    case GuestSegment.Workspace:
      return yield* routeWorkspace({ request, method, rest, workspace, notFound });
    default:
      return yield* notFound;
  }
});
