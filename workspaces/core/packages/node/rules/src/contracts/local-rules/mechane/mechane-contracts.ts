import type { ContractEnforcement, ContractName } from '@mechane/rule-shapes';
import {
  browserControl,
  browserEvidence,
  developerEnvironments,
  evidenceExport,
  executionAccess,
  managedAgentsCompatibility,
  managedFilesAndMounts,
  managedProcesses,
  modelCaching,
  postgresHyperdrivePooling,
} from './agent-runtime.ts';
import { channelDelivery } from './channel-delivery.ts';
import { codeStyle } from './code-style.ts';
import { consoleBoundaries } from './console-boundaries.ts';
import { consoleCacheLifecycle } from './console-cache-lifecycle.ts';
import { durableAgentRuntime } from './durable-agent-runtime.ts';
import { durableObjectIsolation } from './durable-object-isolation.ts';
import { environmentStartup } from './environment-startup.ts';
import { installationOwnership } from './installation-ownership.ts';
import { packageLayers } from './package-layers.ts';
import { ruleRegistry } from './rule-registry.ts';
import { sandboxVendorBoundary } from './sandbox-vendor-boundary.ts';
import { singleAgentDomain } from './single-agent-domain.ts';
import { structuredPresentation } from './structured-presentation.ts';
import { uiAnalyticalGraphics } from './ui-analytical-graphics.ts';
import { uiContentRendering } from './ui-content-rendering.ts';
import { uiConversationState } from './ui-conversation-state.ts';
import { uiDataDisplay } from './ui-data-display.ts';
import { uiDomainKits } from './ui-domain-kits.ts';
import { uiStylexComposition } from './ui-stylex-composition.ts';
import { uiTeachingLayers } from './ui-teaching-layers.ts';

/** The registry's entry for each contract of mechane's own section, in the order of their folders. */
export const MECHANE_CONTRACTS = {
  'package-layers': packageLayers,
  'rule-registry': ruleRegistry,
  'code-style': codeStyle,
  'installation-ownership': installationOwnership,
  'console-boundaries': consoleBoundaries,
  'ui-stylex-composition': uiStylexComposition,
  'ui-content-rendering': uiContentRendering,
  'ui-conversation-state': uiConversationState,
  'ui-analytical-graphics': uiAnalyticalGraphics,
  'console-cache-lifecycle': consoleCacheLifecycle,
  'execution-access': executionAccess,
  'developer-environments': developerEnvironments,
  'model-caching': modelCaching,
  'durable-agent-runtime': durableAgentRuntime,
  'channel-delivery': channelDelivery,
  'structured-presentation': structuredPresentation,
  'managed-processes': managedProcesses,
  'browser-control': browserControl,
  'browser-evidence': browserEvidence,
  'evidence-export': evidenceExport,
  'environment-startup': environmentStartup,
  'managed-agents-compatibility': managedAgentsCompatibility,
  'durable-object-isolation': durableObjectIsolation,
  'single-agent-domain': singleAgentDomain,
  'sandbox-vendor-boundary': sandboxVendorBoundary,
  'managed-files-and-mounts': managedFilesAndMounts,
  'postgres-hyperdrive-pooling': postgresHyperdrivePooling,
  'ui-data-display': uiDataDisplay,
  'ui-domain-kits': uiDomainKits,
  'ui-teaching-layers': uiTeachingLayers,
  'consent-acknowledgements': { values: {}, rules: [] },
  'worker-tool-permissions': { values: {}, rules: [] },
  'installed-worker-receipts': { values: {}, rules: [] },
} as const satisfies Readonly<Partial<Record<ContractName, ContractEnforcement>>>;
