import { canForwardManagedWorkerRequest, matchManagedRoute } from '@mechane/managed-protocol';
import { HttpHeader, HttpMethod, HttpStatusCode } from '@mechane/records';
import { Option, Record } from 'effect';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { request } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:https';
import { handleFixtureRequest } from './fixtures/http.ts';
import type { HttpHandler } from './fixtures/http.ts';
import { closeHttpServer } from './http/close-http-server.ts';
import type { PostgresTls } from './postgres-tls.ts';
import type { GuestHttpFixture, GuestResultFixture } from './types.ts';

type GatewayInput = { readonly target: URL; readonly tls: PostgresTls };
type ForwardInput = { readonly incoming: IncomingMessage; readonly outgoing: ServerResponse; readonly target: URL };

export type GuestGateway = {
  readonly origin: URL;
  readonly guestOrigin: URL;
  readonly registerFixture: (answer: HttpHandler) => GuestHttpFixture;
  readonly registerFixturePrefix: (answer: HttpHandler) => GuestHttpFixture;
  readonly interceptResults: (input: GuestResultFixture) => () => void;
  readonly close: () => Promise<void>;
};

const PRIVATE_HEADERS: ReadonlySet<string> = new Set([HttpHeader.Host, HttpHeader.ProxyAuthorization, 'connection']);
const FIXTURE_PATH_PREFIX = '/__mechane_fixtures/';
const BODYLESS_METHODS: ReadonlySet<string> = new Set([HttpMethod.Get, HttpMethod.Head]);
const WORKER_METHODS: ReadonlySet<string> = new Set([HttpMethod.Get, HttpMethod.Post, HttpMethod.Delete]);

export async function startGuestGateway({ target, tls }: GatewayInput): Promise<GuestGateway> {
  const key = await readFile(tls.key);
  const cert = await readFile(tls.certificate);
  const fixtures = new Map<string, HttpHandler>();
  const services = new Map<string, HttpHandler>();
  const resultFixtures = new Map<string, HttpHandler>();

  const server = createServer({ key, cert }, (incoming, outgoing) => {
    const path = requestPath(incoming, target);

    if (path === undefined) {
      outgoing.writeHead(HttpStatusCode.BadRequest);
      outgoing.end();

      return;
    }

    const fixture = fixtures.get(path);

    if (fixture !== undefined) {
      void handleFixtureRequest({ incoming, outgoing, answer: fixture });

      return;
    }

    for (const [prefix, answer] of services) {
      if (path.startsWith(prefix)) {
        void handleFixtureRequest({
          incoming,
          outgoing,
          answer: async (received) => await answerFixtureService({ received, prefix, answer }),
        });

        return;
      }
    }

    if (path.startsWith(FIXTURE_PATH_PREFIX)) {
      outgoing.writeHead(HttpStatusCode.NotFound);
      outgoing.end();

      return;
    }

    if (
      !WORKER_METHODS.has(incoming.method ?? '') ||
      !canForwardManagedWorkerRequest({ request: workerRequest(incoming, target) })
    ) {
      outgoing.writeHead(HttpStatusCode.Forbidden);
      outgoing.end();

      return;
    }

    if (incoming.method === HttpMethod.Post && resultFixtures.size > 0) {
      const route = matchManagedRoute({ method: incoming.method, pathname: path, isConsole: false });

      if (Option.isSome(route) && route.value.operation === 'BetaSendEvents') {
        const answer = resultFixtures.get(route.value.params['session_id'] ?? '');

        if (answer !== undefined) {
          void handleFixtureRequest({ incoming, outgoing, answer });

          return;
        }
      }
    }

    forward({ incoming, outgoing, target });
  });

  server.listen(0, gatewayListenHost());

  await once(server, 'listening');

  const address = server.address();

  if (address === null || typeof address === 'string') {
    throw new Error('The guest HTTPS gateway has no loopback address');
  }

  const origin = new URL(guestGatewayUrl({ port: address.port }));
  const guestOrigin = new URL(origin.href);

  guestOrigin.hostname = 'host.docker.internal';

  return {
    origin,
    guestOrigin,
    registerFixture: (answer) => {
      const path = `${FIXTURE_PATH_PREFIX}${randomUUID()}`;

      fixtures.set(path, answer);

      return {
        url: new URL(path, guestOrigin),
        close: async () => {
          fixtures.delete(path);
        },
      };
    },
    registerFixturePrefix: (answer) => {
      const prefix = `${FIXTURE_PATH_PREFIX}${randomUUID()}/`;

      services.set(prefix, answer);

      return {
        url: new URL(prefix, guestOrigin),
        close: async () => {
          services.delete(prefix);
        },
      };
    },
    interceptResults: ({ sessionId, answer }) => {
      if (resultFixtures.has(sessionId)) {
        throw new Error('This session already has a guest result fixture');
      }

      resultFixtures.set(sessionId, answer);

      return () => {
        if (resultFixtures.get(sessionId) === answer) {
          resultFixtures.delete(sessionId);
        }
      };
    },
    close: async () => {
      resultFixtures.clear();
      fixtures.clear();
      services.clear();
      await closeHttpServer(server);
    },
  };
}

type FixtureServiceInput = { readonly received: Request; readonly prefix: string; readonly answer: HttpHandler };

async function answerFixtureService({ received, prefix, answer }: FixtureServiceInput): Promise<Response> {
  const url = new URL(received.url);

  url.pathname = fixtureServicePath({ pathname: url.pathname, prefix });

  const options: RequestInit = { method: received.method, headers: received.headers };

  if (!BODYLESS_METHODS.has(received.method)) {
    options.body = new Uint8Array(await received.arrayBuffer());
  }

  const forwarded = new Request(url, options);

  return await answer(forwarded);
}

type FixtureServicePathInput = { readonly pathname: string; readonly prefix: string };

function fixtureServicePath({ pathname, prefix }: FixtureServicePathInput): string {
  return `/${pathname.slice(prefix.length)}`;
}

function requestPath(incoming: IncomingMessage, target: URL): string | undefined {
  if (incoming.url === undefined || !incoming.url.startsWith('/') || incoming.url.startsWith('//')) {
    return undefined;
  }

  try {
    const destination = new URL(incoming.url, target);

    if (destination.origin === target.origin) {
      return destination.pathname;
    }

    return undefined;
  } catch {
    return undefined;
  }
}

function workerRequest(incoming: IncomingMessage, target: URL): Request {
  const headers = new Headers();

  for (const [key, value] of Record.toEntries(incoming.headers)) {
    if (typeof value === 'string') {
      headers.set(key, value);
    } else if (value !== undefined) {
      headers.set(key, value.join(', '));
    }
  }

  return new Request(new URL(incoming.url ?? '/', target), { method: incoming.method ?? HttpMethod.Get, headers });
}

function gatewayListenHost(): string {
  if (process.platform === 'linux') {
    return '0.0.0.0';
  }

  return '127.0.0.1';
}

function forward({ incoming, outgoing, target }: ForwardInput): void {
  const headers = Record.filter(incoming.headers, (_value, name) => !PRIVATE_HEADERS.has(name));

  const upstream = request(
    {
      hostname: target.hostname,
      port: target.port,
      method: incoming.method,
      path: incoming.url,
      headers,
      agent: false,
    },
    (response) => {
      outgoing.writeHead(response.statusCode ?? HttpStatusCode.Unavailable, response.headers);
      response.on('error', () => outgoing.destroy());
      response.pipe(outgoing);
    },
  );

  upstream.on('error', () => {
    if (outgoing.headersSent) {
      outgoing.destroy();

      return;
    }

    outgoing.writeHead(HttpStatusCode.Unavailable);
    outgoing.end();
  });
  incoming.on('aborted', () => upstream.destroy());
  incoming.on('error', () => upstream.destroy());
  outgoing.on('close', () => upstream.destroy());
  incoming.pipe(upstream);
}

function guestGatewayUrl({ port }: { readonly port: number }): string {
  return `https://127.0.0.1:${port}`;
}
