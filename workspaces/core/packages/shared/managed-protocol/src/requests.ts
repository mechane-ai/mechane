import { RECORD_TEXT_MAX_CHARS } from '@mechane/records';
import { Option } from 'effect';
import generated from './requests.generated.json' with { type: 'json' };

type JsonSchema = Readonly<Record<string, unknown>>;

type Declaration = {
  readonly operation: string;
  readonly method: string;
  readonly path: string;
  readonly body: Option.Option<JsonSchema>;
  readonly isMultipart: boolean;
  readonly query: Readonly<Partial<Record<string, JsonSchema>>>;
};

type Params = Readonly<Record<string, string>>;
type Segments = ReadonlyArray<string>;
type MatchInput = { readonly segments: Segments; readonly actual: Segments };
type RouteInput = { readonly method: string; readonly pathname: string; readonly isConsole: boolean };

/** Opaque identifiers are bound only after the full method and path match the pinned operation. */
export type ManagedHttpRoute = Declaration & { readonly params: Params };

/** Named schemas referenced by public Managed Agents request bodies. */
export const managedRequestDefinitions: Readonly<Record<string, JsonSchema>> = generated.definitions;

const searchText = { type: 'string', maxLength: RECORD_TEXT_MAX_CHARS, pattern: String.raw`^[^\u0000]*$` } as const;

const consoleListQueries: Readonly<Partial<Record<string, Declaration['query']>>> = {
  BetaListAgents: { search: searchText, filter: { type: 'string', enum: ['active', 'archived'] } },
  BetaListSessions: { search: searchText },
};

export const RESUME_FAILED_INPUT = 'resume_failed_input';

const applicationQueries: Readonly<Partial<Record<string, Declaration['query']>>> = {
  BetaSendEvents: { [RESUME_FAILED_INPUT]: { type: 'string', pattern: '^sevt_[A-Za-z0-9_-]{1,128}$' } },
};

const routes = generated.routes.map(({ multipart, body, method, path, query, operation }) => {
  const route: Declaration = {
    method,
    path,
    query,
    operation,
    isMultipart: multipart,
    body: Option.fromNullishOr(body),
  };

  return { route, segments: path.split('/') };
});

/** Methods, paths, and operation names recorded in the release wire inventory. */
export const managedOperations = routes.map(({ route: { method, path, operation } }) => ({ method, path, operation }));

function decodeParamValue(segment: string, raw: string): Option.Option<string> {
  if (raw.length === 0 || raw.includes('\\')) {
    return Option.none();
  }

  // Provider-prefixed model IDs (e.g. anthropic/claude-sonnet-5.5) are URL-encoded as %2F in a single path segment.
  if (segment === '{model_id}') {
    const decoded = raw.replaceAll(/%2[fF]/gu, '/');

    if (decoded.includes('%') || decoded.includes('..') || decoded.startsWith('/') || decoded.endsWith('/')) {
      return Option.none();
    }

    return Option.some(decoded);
  }

  if (raw.includes('%')) {
    return Option.none();
  }

  return Option.some(raw);
}

function matchParams({ segments, actual }: MatchInput): Option.Option<Params> {
  if (segments.length !== actual.length) {
    return Option.none();
  }

  const params: Record<string, string> = {};

  for (const [index, segment] of segments.entries()) {
    const value = Option.fromUndefinedOr(actual[index]);

    if (Option.isNone(value)) {
      return Option.none();
    }

    if (segment.startsWith('{')) {
      const decoded = decodeParamValue(segment, value.value);

      if (Option.isNone(decoded)) {
        return Option.none();
      }

      params[segment.slice(1, -1)] = decoded.value;
    } else if (segment !== value.value) {
      return Option.none();
    }
  }

  return Option.some(params);
}

/** Match a public request to its declared operation and bind its opaque path parameters. */
export function matchManagedRoute({ method, pathname, isConsole }: RouteInput): Option.Option<ManagedHttpRoute> {
  const actual = pathname.split('/');

  for (const { route, segments } of routes) {
    if (method === route.method) {
      const params = matchParams({ segments, actual });

      if (Option.isSome(params)) {
        if (isConsole) {
          const query = { ...route.query, ...consoleListQueries[route.operation] };

          return Option.some({ ...route, query, params: params.value });
        }

        const query = { ...route.query, ...applicationQueries[route.operation] };

        return Option.some({ ...route, query, params: params.value });
      }
    }
  }

  return Option.none();
}

type PathInput = { readonly pathname: string };

/** Return the HTTP methods declared for a public path when no route matches the requested method. */
export function allowedManagedMethods({ pathname }: PathInput): ReadonlyArray<string> {
  const actual = pathname.split('/');

  const matching = routes.filter(({ segments }) => {
    const params = matchParams({ segments, actual });

    return Option.isSome(params);
  });

  const methods = matching.map(({ route }) => route.method);

  return [...new Set(methods)];
}
