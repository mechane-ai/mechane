/**
 * The Cloudflare container provider calls this entrypoint through `state.exports.EgressGateway`.
 *
 * @public
 */
export { EgressGateway } from './egress-gateway.ts';
export type { EgressGatewayProps } from './schemas.ts';
