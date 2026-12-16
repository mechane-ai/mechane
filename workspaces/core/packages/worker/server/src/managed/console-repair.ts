import { ConsoleSessionRepairReceipt } from '@mechane/protocol';
import { HttpStatusCode } from '@mechane/records';
import type { SandboxOperationId } from '@mechane/records';
import { installedRepairReceipt, SandboxRecoveryCheckpointResult } from '@mechane/sandbox-wire';
import { Option, Result, Schema } from 'effect';
import { ManagedHttpError } from './http-error.ts';

const decodeResult = Schema.decodeUnknownResult(Schema.fromJsonString(SandboxRecoveryCheckpointResult), {
  onExcessProperty: 'error',
});
const encode = Schema.encodeSync(ConsoleSessionRepairReceipt);

export async function readConsoleRepairReceipt(operationId: SandboxOperationId, reply: Response) {
  const result = decodeResult(await reply.text());

  if (Result.isFailure(result)) {
    throw new ManagedHttpError(HttpStatusCode.BadGateway, 'The computer returned an invalid repair receipt');
  }

  if (result.success._tag !== 'RecoveryCheckpointRefused') {
    const receipt = installedRepairReceipt({ operationId, result: result.success });

    if (Option.isSome(receipt)) {
      return encode(receipt.value);
    }
  }

  throw new ManagedHttpError(HttpStatusCode.Conflict, 'Refresh the computer before requesting a new repair');
}
