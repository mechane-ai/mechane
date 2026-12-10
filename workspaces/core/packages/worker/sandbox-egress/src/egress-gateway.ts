import { WorkerEntrypoint } from 'cloudflare:workers';
import { egressSettings, resolveEgressSettings } from './egress-settings.ts';
import { passEgress } from './pass-egress.ts';
import type { EgressGatewayProps } from './schemas.ts';

/** The container binding is the only caller; no public route reaches this entrypoint. */
export class EgressGateway extends WorkerEntrypoint<unknown, EgressGatewayProps> {
  override async fetch(request: Request): Promise<Response> {
    const base = egressSettings({ environment: this.env });
    const settings = resolveEgressSettings({ base, props: this.ctx.props });

    return await passEgress({ request, settings });
  }
}
