import { Bytes, HttpHeader, HttpMethod, HttpStatusCode, MediaType } from '@mechane/records';
import { evidenceOwnerKey, FileCheckpointResult, MachineStatus } from '@mechane/sandbox-store';
import {
  GuestCapabilities,
  GuestSegment,
  MANAGED_WORK_DURABILITY_HEADER,
  MANAGED_WORK_DURABILITY_VERSION,
  MANAGED_WORK_FINGERPRINT_HEADER,
  SandboxStopOrigin,
  SandboxStopPhase,
} from '@mechane/sandbox-wire';
import type { ManagedWorkerClaimWire, SandboxOwner } from '@mechane/sandbox-wire';
import { capturePromise, waitFor } from '@mechane/utilities';
import { Array, DateTime, Duration, Option, Result, Schema } from 'effect';
import { createHash } from 'node:crypto';
import { advanceCheckpoint } from '../checkpoints/advance-checkpoint.ts';
import { checkpointInactiveEnvironment } from '../checkpoints/checkpoint-inactive-environment.ts';
import { boundGuestResponse } from '../files/bound-guest-response.ts';
import { prepareInteractiveMachine } from '../machines/ready-interactive-machine.ts';
import type { GuestConnection, MachineIdInput, ProviderStepInput, WorkspaceProviderStepInput } from '../types.ts';
import { advanceSandboxStop } from './advance-sandbox-stop.ts';
import { observeInstalledMachineLoss } from './observe-installed-machine-loss.ts';
import { requestSandboxStop } from './request-sandbox-stop.ts';
import { workspaceOwnerKey } from './workspace-part-key.ts';

type ClaimInput = WorkspaceProviderStepInput & { readonly claim: ManagedWorkerClaimWire };
type TransportMode = { readonly isToolDurabilityEnforced: boolean };
type ObserveInput = ClaimInput & TransportMode & { readonly canRetryHandoff: boolean };
type LaunchInput = ClaimInput & TransportMode & { readonly beforeHandoff: () => Promise<void> };

type ConnectedMachine = MachineIdInput & { readonly guest: GuestConnection };
type GuestWorkInput = ConnectedMachine & { readonly init: RequestInit };
type StopPhysicalInput = MachineIdInput & Pick<ProviderStepInput, 'provider'>;
type DestroyInput = WorkspaceProviderStepInput & { readonly owner: SandboxOwner };

const GuestCapabilitiesJson = Schema.fromJsonString(GuestCapabilities);
const CAPABILITIES_MAX_BYTES = Bytes.make(1024);
const CAPABILITIES_TIMEOUT = Duration.seconds(2);
const START_SLICE = Duration.seconds(8);
const START_RETRY = Duration.millis(250);
const DELETE_MAX_KEYS = 1000;
const DELETE_MAX_PAGES = 8;
type PrefixInput = Pick<WorkspaceProviderStepInput, 'workspace'> & { readonly prefix: string };

function guestWorkPath({ machineId }: MachineIdInput): string {
  return `/${GuestSegment.Machines}/${machineId}/${GuestSegment.ManagedWork}`;
}

async function requestWorker({ guest, machineId, init }: GuestWorkInput): Promise<number> {
  const path = guestWorkPath({ machineId });
  const response = await guest.fetch({ path, init });
  const body = Option.fromNullOr(response.body);

  if (Option.isSome(body)) {
    await body.value.cancel();
  }

  return response.status;
}

export async function startInstalledWorkspace({
  claim,
  beforeHandoff,
  isToolDurabilityEnforced,
  ...input
}: LaunchInput): Promise<number> {
  const started = DateTime.nowUnsafe();
  const deadline = DateTime.addDuration(started, START_SLICE);
  const admission = { ...input, canOpenInstalledMachine: true };
  let machine = await prepareInteractiveMachine(admission);

  while (Option.isNone(machine)) {
    const now = DateTime.nowUnsafe();
    const { recovery } = input.store.workspace();

    if (DateTime.isGreaterThanOrEqualTo(now, deadline) || Option.isSome(recovery)) {
      return HttpStatusCode.Unavailable;
    }

    await waitFor({ span: START_RETRY });

    machine = await prepareInteractiveMachine(admission);
  }

  const machineId = machine.value.id;
  const guest = await input.provider.connect({ machineId });

  if (Option.isNone(guest)) {
    return HttpStatusCode.Unavailable;
  }

  // A missed capability probe retains the guest's protection while the negotiated result transport still checkpoints.
  const canRecoverOnLoss =
    isToolDurabilityEnforced &&
    (await input.provider.confirmsIdentity({ machineId })) &&
    (await supportsToolDurability({ guest: guest.value, machineId }));

  const { store } = input;
  const live = store.liveMachine();

  if (!Option.exists(live, ({ id, status }) => id === machineId && status === MachineStatus.Ready)) {
    return HttpStatusCode.Unavailable;
  }

  const state = store.workspace();
  const baseline = Option.map(state.head, ({ generation }) => generation);
  const proposed = Option.some(baseline);
  const generation = Option.filter(proposed, () => canRecoverOnLoss);
  const now = DateTime.nowUnsafe();

  store.bindInstalledBaseline({ machineId, generation });
  store.noteWorkspaceActivity({ now });

  await beforeHandoff();

  return await handoffWorker({ guest: guest.value, machineId, claim, isToolDurabilityEnforced });
}

async function handoffWorker({
  guest,
  machineId,
  claim,
  isToolDurabilityEnforced,
}: ConnectedMachine & Pick<ClaimInput, 'claim'> & TransportMode): Promise<number> {
  const body = JSON.stringify(claim);
  const headers = new Headers({ [HttpHeader.ContentType]: MediaType.Json });

  if (isToolDurabilityEnforced) {
    headers.set(MANAGED_WORK_DURABILITY_HEADER, MANAGED_WORK_DURABILITY_VERSION);
  }

  return await requestWorker({ guest, machineId, init: { method: HttpMethod.Post, headers, body } });
}

function guestCapabilitiesPath({ machineId }: MachineIdInput): string {
  return `/${GuestSegment.Machines}/${machineId}/${GuestSegment.Capabilities}`;
}

async function supportsToolDurability({ guest, machineId }: ConnectedMachine): Promise<boolean> {
  const path = guestCapabilitiesPath({ machineId });
  const timeout = Duration.toMillis(CAPABILITIES_TIMEOUT);
  const signal = AbortSignal.timeout(timeout);
  const promise = guest.fetch({ path, init: { signal } });
  const received = await capturePromise({ promise });

  if (Result.isFailure(received)) {
    return false;
  }

  const response = boundGuestResponse({ response: received.success, maximumBytes: CAPABILITIES_MAX_BYTES });
  const reading = response.text();
  const body = await capturePromise({ promise: reading });

  if (response.status !== HttpStatusCode.Ok || Result.isFailure(body)) {
    return false;
  }

  const decoded = Schema.decodeUnknownResult(GuestCapabilitiesJson)(body.success);

  return Result.isSuccess(decoded) && decoded.success.isToolDurabilitySupported === true;
}

async function liveInstalledGuest({ store, provider }: ProviderStepInput): Promise<Option.Option<ConnectedMachine>> {
  const live = store.liveMachine();

  if (Option.isNone(live) || live.value.status !== MachineStatus.Ready) {
    return Option.none();
  }

  const machineId = live.value.id;
  const connection = await provider.connect({ machineId });

  return Option.map(connection, (guest) => ({ machineId, guest }));
}

export async function observeInstalledWorkspace({
  claim,
  canRetryHandoff,
  isToolDurabilityEnforced,
  ...input
}: ObserveInput): Promise<number> {
  const live = await liveInstalledGuest(input);

  if (Option.isNone(live)) {
    if (await observeInstalledMachineLoss(input)) {
      return HttpStatusCode.Gone;
    }

    return HttpStatusCode.Unavailable;
  }

  const fingerprint = createHash('sha256').update(claim.workSecret).digest('hex');

  const status = await requestWorker({
    ...live.value,
    init: { method: HttpMethod.Head, headers: { [MANAGED_WORK_FINGERPRINT_HEADER]: fingerprint } },
  });

  if (status === HttpStatusCode.NoContent) {
    return HttpStatusCode.Accepted;
  }

  if (canRetryHandoff && status === HttpStatusCode.NotFound) {
    // The original physical guest deduplicates this fingerprint, even after its worker exits.
    return await handoffWorker({ ...live.value, claim, isToolDurabilityEnforced });
  }

  return HttpStatusCode.Unavailable;
}

export async function touchInstalledWorkspace({ store, provider }: WorkspaceProviderStepInput): Promise<number> {
  const live = await liveInstalledGuest({ store, provider });

  if (Option.isSome(live) && (await live.value.guest.health({ machineId: live.value.machineId }))) {
    return HttpStatusCode.NoContent;
  }

  if (await observeInstalledMachineLoss({ store, provider })) {
    return HttpStatusCode.Gone;
  }

  return HttpStatusCode.Unavailable;
}

async function stopPhysicalMachine({ provider, machineId }: StopPhysicalInput): Promise<boolean> {
  const checkpoint = Option.none();

  await provider.stop({ machineId, checkpoint });

  return await provider.isAbsent({ machineId });
}

export async function releaseInstalledWorkspace({
  store,
  provider,
  workspace,
}: WorkspaceProviderStepInput): Promise<boolean> {
  const latest = store.latestMachine();

  if (Option.isNone(latest)) {
    return true;
  }

  const machineId = latest.value.id;
  const live = store.liveMachine();

  if (Option.exists(live, (machine) => machine.id === machineId && machine.status === MachineStatus.Starting)) {
    if (!(await stopPhysicalMachine({ provider, machineId }))) {
      return false;
    }

    const now = DateTime.nowUnsafe();

    store.failMachine({ machineId, startupDeadline: now, now });

    return true;
  }

  const isLost = await observeInstalledMachineLoss({ store, provider });
  let guest = Option.none<GuestConnection>();

  if (!isLost) {
    guest = await provider.connect({ machineId });
  }

  if (Option.isSome(guest)) {
    const quiet = await requestWorker({ guest: guest.value, machineId, init: { method: HttpMethod.Delete } });

    if (quiet !== HttpStatusCode.NoContent) {
      return false;
    }
  } else {
    if (!isLost && !(await observeInstalledMachineLoss({ store, provider }))) {
      return false;
    }

    const input = { store, provider, workspace, machineId };

    if (!(await settleLostCheckpoint(input))) {
      return false;
    }
  }

  requestSandboxStop({ store, origin: SandboxStopOrigin.Explicit });

  const stopped = await advanceSandboxStop({ store, provider, workspace, machineId });

  if (stopped.phase === SandboxStopPhase.Failed && (await provider.isAbsent({ machineId }))) {
    const now = DateTime.nowUnsafe();

    store.loseMachine({ machineId, now });

    const checkpoint = Option.none();

    await provider.stop({ machineId, checkpoint });

    return true;
  }

  return stopped.phase === SandboxStopPhase.Completed && (await provider.isAbsent({ machineId }));
}

type LostCheckpointInput = WorkspaceProviderStepInput & MachineIdInput;

async function settleLostCheckpoint({ store, provider, workspace, machineId }: LostCheckpointInput): Promise<boolean> {
  const state = store.workspace();
  const checkpoint = Option.filter(state.checkpoint, (value) => value.machineId === machineId);

  if (Option.isSome(checkpoint)) {
    await advanceCheckpoint({ store, provider, workspace, checkpoint: checkpoint.value });

    const current = store.workspace();

    if (Option.isSome(current.checkpoint)) {
      return false;
    }
  }

  const recovery = store.workspace().recovery;

  if (Option.isSome(recovery) && recovery.value.machineId === machineId) {
    const installed = store.installedMachineRecovery({ machineId });

    if (Option.exists(installed, (value) => value.isLost)) {
      const saved = checkpointInactiveEnvironment({ store });

      if (!FileCheckpointResult.guards.Failed(saved)) {
        store.clearLiveRecovery(recovery.value);
      }
    }
  }

  return true;
}

async function deletePrefix({ workspace, prefix }: PrefixInput): Promise<boolean> {
  const { bucket } = workspace;

  // Successful deletes are strongly consistent. Restarting at the prefix also resumes a lost response.
  const pages = Array.range(1, DELETE_MAX_PAGES).values();

  while (pages.next().done !== true) {
    const page = await bucket.list({ prefix, limit: DELETE_MAX_KEYS });
    const keys = page.objects.map((object) => object.key);

    if (keys.length > 0) {
      await bucket.delete(keys);
    }

    if (!page.truncated) {
      return true;
    }
  }

  return false;
}

export async function destroyInstalledWorkspace({ store, provider, workspace, owner }: DestroyInput): Promise<boolean> {
  const bound = store.capacity();
  const reservation = Option.flatMap(bound, (binding) => binding.reservation);
  const reservedMachine = Option.map(reservation, (held) => held.machineId);
  const latest = store.latestMachine();
  const physical = Option.orElse(reservedMachine, () => Option.map(latest, (record) => record.id));

  if (Option.isSome(physical)) {
    const machineId = physical.value;

    if (!(await stopPhysicalMachine({ provider, machineId }))) {
      return false;
    }

    const now = DateTime.nowUnsafe();

    store.loseMachine({ machineId, now });
  }

  const fileKey = workspaceOwnerKey(workspace);
  const evidenceKey = evidenceOwnerKey(owner);

  for (const prefix of [fileKey, evidenceKey]) {
    if (!(await deletePrefix({ workspace, prefix }))) {
      return false;
    }
  }

  store.purgeInstalledSession();

  return true;
}
