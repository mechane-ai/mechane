import type { SandboxContainerNetwork } from '@mechane/deployment';
import type { EgressGateway, EgressGatewayProps } from '@mechane/sandbox-egress';
import type { machineCacheRecords } from '@mechane/sandbox-store';
import type { ManagedRuntimeSpec, SandboxTools } from '@mechane/sandbox-wire';
import type { Option, Redacted } from 'effect';
import type { MachineIdInput } from '../types.ts';

type ContainerState = {
  readonly waitUntil: DurableObjectState['waitUntil'];
  readonly blockConcurrencyWhile: DurableObjectState['blockConcurrencyWhile'];
  readonly storage: Parameters<typeof machineCacheRecords>[0]['storage'];
};

/** The container and Durable Object lifecycle that own its inactivity policy. */
export type ContainerProviderInput = {
  readonly onStartupExit: (input: MachineIdInput) => void;
  readonly container: Container;
  readonly state: ContainerState;
  readonly gateway: (props: EgressGatewayProps) => Fetcher;
  readonly containerNetwork: SandboxContainerNetwork;
  readonly additionalTools: SandboxTools;
  readonly isBrowserSandboxDisabled: boolean;
  readonly trustedCertificatesPem: Option.Option<string>;
  readonly nativeImage: Option.Option<string>;
  readonly instance: NonNullable<ContainerStartupOptions['instance']>;
};

type GatewayModule = { readonly EgressGateway: typeof EgressGateway };

declare global {
  namespace Cloudflare {
    // oxlint-disable-next-line typescript/consistent-type-definitions -- Cloudflare merges this runtime interface.
    interface GlobalProps {
      readonly mainModule: GatewayModule;
    }
  }
}

/** The host launcher on this machine and the key it takes. */
export type HostProviderInput = {
  readonly launcherOrigin: URL;
  readonly launcherKey: Redacted.Redacted;
  readonly additionalTools: SandboxTools;
  readonly isBrowserSandboxDisabled: boolean;
  readonly trustedCertificatesPem: Option.Option<string>;
};

/** A machine's request to the host launcher, which starts the machine once and reports it after, or stops it. */
export type HostMachineInput = HostProviderInput &
  MachineIdInput & { readonly runtime?: Option.Option<ManagedRuntimeSpec> };
