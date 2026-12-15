import { ManagedStoreError } from '@mechane/control-store';
import { HttpHeader, HttpStatusCode, MediaType } from '@mechane/records';
import { ManagedHttpError } from './http-error.ts';
import type { ManagedRequest } from './types.ts';

const HEX_RADIX = 16;
const HEX_BYTE_WIDTH = 2;

type MultipartOptions = {
  readonly request: Request;
  readonly maxBytes: number;
  readonly missingMessage: string;
  readonly oversizedMessage: string;
  readonly malformedMessage: string;
};

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const buffer = new ArrayBuffer(bytes.byteLength);

  new Uint8Array(buffer).set(bytes);

  const digest = await crypto.subtle.digest('SHA-256', buffer);

  return Array.from(new Uint8Array(digest), (byte) => byte.toString(HEX_RADIX).padStart(HEX_BYTE_WIDTH, '0')).join('');
}

export async function readBoundedMultipartForm({
  request,
  maxBytes,
  missingMessage,
  oversizedMessage,
  malformedMessage,
}: MultipartOptions): Promise<FormData> {
  const contentType = request.headers.get(HttpHeader.ContentType);

  if (
    contentType === null ||
    !contentType.toLowerCase().startsWith(`${MediaType.MultipartFormData};`) ||
    request.body === null
  ) {
    throw new ManagedHttpError(HttpStatusCode.BadRequest, missingMessage);
  }

  const progress = { bytes: 0 };

  const bounded = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        progress.bytes += chunk.byteLength;

        if (progress.bytes > maxBytes) {
          throw new ManagedHttpError(HttpStatusCode.BadRequest, oversizedMessage);
        }

        controller.enqueue(chunk);
      },
    }),
  );

  const payload = new Response(bounded, { headers: { [HttpHeader.ContentType]: contentType } });

  return await payload.formData().catch(() => {
    throw new ManagedHttpError(HttpStatusCode.BadRequest, malformedMessage);
  });
}

export type ParsedUpload = {
  readonly filename: string;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
  readonly expiresAt: string | null;
};

type UploadRecordInput = {
  readonly scope: ManagedRequest['scope'];
  readonly id: string;
  readonly filename: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly r2Key: string | null;
  readonly content: Uint8Array | null;
  readonly expiresAt: string | null;
};

export async function removeBucketObject(bucket: R2Bucket | undefined, r2Key: string | null): Promise<void> {
  if (bucket === undefined || r2Key === null) {
    return;
  }

  const objects = bucket;

  await objects.delete(r2Key).catch(() => undefined);
}

type StoreFileInput<Result> = {
  readonly files: Pick<ManagedRequest['store']['managed']['files'], 'get'>;
  readonly scope: ManagedRequest['scope'];
  readonly workspaceFiles: ManagedRequest['workspaceFiles'];
  readonly uploaded: ParsedUpload;
  readonly persist: (record: UploadRecordInput) => Promise<Result>;
};

export async function storeManagedFile<Result>({
  files,
  uploaded,
  scope,
  workspaceFiles,
  persist,
}: StoreFileInput<Result>): Promise<Result> {
  const sha256 = await sha256Hex(uploaded.bytes);
  const id = `file_${crypto.randomUUID().replaceAll('-', '')}`;
  const record = {
    scope,
    id,
    sha256,
    filename: uploaded.filename,
    mimeType: uploaded.mimeType,
    sizeBytes: uploaded.bytes.byteLength,
    expiresAt: uploaded.expiresAt,
  };

  if (workspaceFiles === undefined) {
    return await persist({ ...record, r2Key: null, content: uploaded.bytes });
  }

  const r2Key = `managed-files/${scope.workspaceId}/${id}`;

  await workspaceFiles.put(r2Key, uploaded.bytes, { httpMetadata: { contentType: uploaded.mimeType } });

  try {
    return await persist({ ...record, r2Key, content: null });
  } catch (error) {
    // PostgreSQL may have committed the mount before the reply was lost.
    try {
      await files.get({ scope, fileId: id });
    } catch (lookupError) {
      if (lookupError instanceof ManagedStoreError && lookupError.status === HttpStatusCode.NotFound) {
        await removeBucketObject(workspaceFiles, r2Key);
      }
    }

    throw error;
  }
}
