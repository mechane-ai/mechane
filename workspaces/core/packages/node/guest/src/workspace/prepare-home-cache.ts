import { writeDiagnostic } from '@mechane/program';
import { GuestScope } from '@mechane/sandbox-wire';
import { Effect, Option } from 'effect';
import { lstatSync } from 'node:fs';
import { mkdir, rename, symlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { GuestMisconfigured } from '../errors.ts';
import type { GuestSettings } from '../types.ts';
import { workspaceCachePath } from './workspace-scratch-path.ts';

const CARGO_DEFAULTS = '/home/.cargo';
const CONTAINER_CACHE = '/tmp/mechane/cache';

/** Each optional cache can fail independently. Existing home entries belong to the user. */
export const prepareHomeCache = Effect.fn('prepareHomeCache')(function* ({
  home,
  scope,
  scratchDirectory,
}: Pick<GuestSettings, 'home' | 'scope' | 'scratchDirectory'>): Effect.fn.Return<void> {
  if (scope !== GuestScope.Container) {
    return;
  }

  const caches = [linkHomeCache({ home }), configureCargoScratch({ scratchDirectory })];

  for (const setup of caches) {
    yield* setup.pipe(
      Effect.catchTags({
        GuestMisconfigured: ({ reason }) =>
          Effect.sync(() => {
            writeDiagnostic({ program: 'mechane-guest', line: `Could not prepare an optional build cache: ${reason}` });
          }),
      }),
    );
  }
});

const linkHomeCache = Effect.fn('linkHomeCache')(function* ({
  home,
}: Pick<GuestSettings, 'home'>): Effect.fn.Return<void, GuestMisconfigured> {
  const link = join(home, '.cache');

  yield* Effect.tryPromise({
    try: () => mkdir(CONTAINER_CACHE, { recursive: true, mode: 0o700 }),
    catch: (cause) => new GuestMisconfigured({ reason: String(cause) }),
  });

  const entry = yield* Effect.try({
    try: () => lstatSync(link, { throwIfNoEntry: false }),
    catch: (cause) => new GuestMisconfigured({ reason: String(cause) }),
  });

  const existing = Option.fromUndefinedOr(entry);

  if (Option.isSome(existing)) {
    return;
  }

  yield* Effect.tryPromise({
    try: () => symlink(CONTAINER_CACHE, link),
    catch: (cause) => new GuestMisconfigured({ reason: String(cause) }),
  });
});

// Cargo gives closer settings in the checkout and home priority over this image-owned ancestor.
const configureCargoScratch = Effect.fn('configureCargoScratch')(function* ({
  scratchDirectory,
}: Pick<GuestSettings, 'scratchDirectory'>): Effect.fn.Return<void, GuestMisconfigured> {
  const cache = workspaceCachePath({ scratchDirectory });
  const buildDirectory = join(cache, 'cargo', '{workspace-path-hash}');
  const configuration = `[build]\nbuild-dir = ${JSON.stringify(buildDirectory)}\n`;
  const stagingName = basename(scratchDirectory);
  const staged = join(CARGO_DEFAULTS, stagingName);
  const destination = join(CARGO_DEFAULTS, 'config.toml');

  yield* Effect.tryPromise({
    try: () => writeFile(staged, configuration, { flag: 'wx' }),
    catch: () => new GuestMisconfigured({ reason: 'stage Cargo scratch configuration failed' }),
  });

  yield* Effect.tryPromise({
    try: () => rename(staged, destination),
    catch: () => new GuestMisconfigured({ reason: 'publish Cargo scratch configuration failed' }),
  });
});
