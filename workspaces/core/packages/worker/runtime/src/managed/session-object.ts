import { DurableObject } from 'cloudflare:workers';
import type { InstalledWorkerScheduler, RuntimeBindings } from '../actor/types.ts';
import type { ProgramAuthor } from './program-tool.ts';
import { openManagedSessionHost } from './session-host.ts';

type CreateSessionObjectInput<Bindings> = {
  readonly scheduleInstalled: InstalledWorkerScheduler;
  readonly authorProgram: (bindings: { readonly environment: Bindings }) => ProgramAuthor;
};

/** Per-session Durable Object running one unprefixed native `pi-durable` Harness. */
export function createSessionObject<Bindings extends RuntimeBindings>({
  scheduleInstalled,
  authorProgram,
}: CreateSessionObjectInput<Bindings>) {
  return class SessionObject extends DurableObject<Bindings> {
    readonly #host;

    constructor(state: DurableObjectState, environment: Bindings) {
      super(state, environment);

      this.#host = openManagedSessionHost({
        state,
        bindings: environment,
        scheduleInstalled,
        authorProgram: authorProgram({ environment }),
      });
    }

    override async fetch(request: Request): Promise<Response> {
      return await this.#host.fetch(request);
    }

    override async alarm(): Promise<void> {
      await this.#host.alarm();
    }
  };
}
