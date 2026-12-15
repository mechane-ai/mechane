import { Button, MutationButton, Stack } from '@mechane-ai/elements';
import { collectionSurface, detailItems, Details, tableColumns } from '@mechane-ai/elements/collections';
import type { CollectionSurfaceSpec } from '@mechane-ai/elements/collections';
import { Field, FilePicker, formSurface } from '@mechane-ai/elements/forms';
import type { FormSurfaceProps } from '@mechane-ai/elements/forms';
import { Dialog } from '@mechane-ai/elements/overlays';
import type { ReactNode } from 'react';
import { consoleTimestampOptions } from '../record-time.ts';
import { managedTime } from './timestamp.tsx';

const BYTES_PER_KIBIBYTE = 1024;
const BYTES_PER_MEBIBYTE = BYTES_PER_KIBIBYTE * BYTES_PER_KIBIBYTE;
const FIXED_DECIMALS = 1;
const MAX_UPLOAD_MEBIBYTES = 32;
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MEBIBYTES * BYTES_PER_MEBIBYTE;

type WorkspaceFile = {
  readonly id: string;
  readonly filename: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly createdAt: string;
  readonly isDownloadable: boolean;
  readonly scopeId: string | null;
};

function formatFileSize(sizeBytes: number): string {
  if (sizeBytes >= BYTES_PER_MEBIBYTE) {
    return `${(sizeBytes / BYTES_PER_MEBIBYTE).toFixed(FIXED_DECIMALS)} MiB`;
  }

  if (sizeBytes >= BYTES_PER_KIBIBYTE) {
    return `${(sizeBytes / BYTES_PER_KIBIBYTE).toFixed(FIXED_DECIMALS)} KiB`;
  }

  return `${sizeBytes} B`;
}

type FilePage = { readonly items: ReadonlyArray<WorkspaceFile> };

export function managedFileSurface({
  onOpen,
  ...paging
}: Pick<CollectionSurfaceSpec<WorkspaceFile>, 'pagination' | 'focusRowId'> & {
  readonly onOpen: (id: string) => void;
}) {
  return collectionSurface<WorkspaceFile, FilePage>({
    ...paging,
    caption: 'Files',
    data: (page) => page.items,
    getRowId: (file) => file.id,
    rowAction: { kind: 'local', label: (file) => `Open ${file.filename}`, onAction: (file) => onOpen(file.id) },
    columns: [
      tableColumns.primary({ id: 'file', label: 'File', text: (file) => file.filename }),
      tableColumns.text({ id: 'type', label: 'Type', text: (file) => file.mimeType, isSecondary: true }),
      tableColumns.text({
        id: 'scope',
        label: 'Scope',
        isSecondary: true,
        text: (file) => (file.scopeId === null ? 'Workspace' : 'Session output'),
      }),
      tableColumns.number({ id: 'size', label: 'Size', value: (file) => file.sizeBytes, format: formatFileSize }),
      tableColumns.timestamp({
        id: 'created',
        label: 'Created (UTC)',
        ms: (file) => Date.parse(file.createdAt),
        ...consoleTimestampOptions,
        fallback: 'Unknown time',
        isSecondary: true,
      }),
    ],
    emptyTitle: 'No files in this workspace',
    emptyMessage: 'Upload a file or run a session that writes outputs.',
  });
}

type Upload = { file: File | undefined };

export function uploadFileSurface(
  props: Pick<FormSurfaceProps<Upload>, 'recordKey' | 'onSubmit' | 'onSuccess' | 'onCancel'>,
) {
  return formSurface<Upload>({
    ...props,
    initialValue: { file: undefined },
    submitLabel: 'Upload',
    pendingLabel: 'Uploading…',
    children: ({ isDisabled, setFieldValue }) => (
      <Field.Root name="file" disabled={isDisabled}>
        <Field.Label>File</Field.Label>
        <FilePicker required maxSize={MAX_UPLOAD_BYTES} onValueChange={(files) => setFieldValue('file', files[0])} />
        <Field.Description>Upload a file up to 32 MiB to mount in sessions.</Field.Description>
      </Field.Root>
    ),
  });
}

export function FileDetails({
  file,
  onClose,
  onDownload,
  onDelete,
}: {
  readonly file: WorkspaceFile;
  readonly onClose: () => void;
  readonly onDownload: () => Promise<void>;
  readonly onDelete: () => Promise<void>;
}): ReactNode {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <Dialog.Backdrop />
      <Dialog.Popup>
        <Dialog.Title>File · {file.filename}</Dialog.Title>
        <Stack>
          <Details
            items={[
              detailItems.text('Type', file.mimeType),
              detailItems.text('Size', formatFileSize(file.sizeBytes)),
              detailItems.timestamp('Created', file.createdAt, managedTime),
              detailItems.text('Scope', file.scopeId === null ? 'Workspace' : 'Session output'),
              ...(file.scopeId === null ? [] : [detailItems.copyId('Scope ID', file.scopeId)]),
            ]}
          />
          <MutationButton
            label={`Download ${file.filename}`}
            disabled={!file.isDownloadable}
            onRun={onDownload}
            errorTitle={`Could not download ${file.filename}`}
          />
          <MutationButton
            label={`Delete ${file.filename}`}
            consequence="destructive"
            onRun={onDelete}
            confirm={{
              title: `Delete ${file.filename}?`,
              description:
                'This file will be permanently removed from this workspace and can no longer be downloaded or mounted.',
              tone: 'negative',
              confirmLabel: 'Delete file',
            }}
          />
          <Dialog.Close render={<Button />}>Close</Dialog.Close>
        </Stack>
      </Dialog.Popup>
    </Dialog.Root>
  );
}
