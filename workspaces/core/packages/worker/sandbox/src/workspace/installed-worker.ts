import { HttpHeader, HttpMethod, HttpStatusCode, MediaType } from '@mechane/records';
import { GuestSegment, MANAGED_WORK_DURABILITY_HEADER, MANAGED_WORK_DURABILITY_VERSION } from '@mechane/sandbox-wire';
import type { ManagedWorkerClaimWire } from '@mechane/sandbox-wire';
import { Option } from 'effect';
import type { GuestConnection, MachineIdInput } from '../types.ts';

export type TransportMode = { readonly isToolDurabilityEnforced: boolean; readonly canHandoff: () => Promise<boolean> };
export type ConnectedMachine = MachineIdInput & { readonly guest: GuestConnection };
type GuestWorkInput = ConnectedMachine & { readonly init: RequestInit };

function guestWorkPath({ machineId }: MachineIdInput): string {
  return `/${GuestSegment.Machines}/${machineId}/${GuestSegment.ManagedWork}`;
}

export async function requestWorker({ guest, machineId, init }: GuestWorkInput): Promise<number> {
  const path = guestWorkPath({ machineId });
  const response = await guest.fetch({ path, init });
  const body = Option.fromNullOr(response.body);

  if (Option.isSome(body)) {
    await body.value.cancel();
  }

  return response.status;
}

export async function handoffWorker({
  guest,
  machineId,
  claim,
  canHandoff,
  isToolDurabilityEnforced,
}: ConnectedMachine & { readonly claim: ManagedWorkerClaimWire } & TransportMode): Promise<number> {
  const body = JSON.stringify(claim);
  const headers = new Headers({ [HttpHeader.ContentType]: MediaType.Json });

  if (isToolDurabilityEnforced) {
    headers.set(MANAGED_WORK_DURABILITY_HEADER, MANAGED_WORK_DURABILITY_VERSION);
  }

  if (!(await canHandoff())) {
    return HttpStatusCode.Unavailable;
  }

  return await requestWorker({ guest, machineId, init: { method: HttpMethod.Post, headers, body } });
}
