import { Badge } from '@mechane-ai/elements';
import { CollectionPage, Details } from '@mechane-ai/elements/collections';
import type { DataTableColumn } from '@mechane-ai/elements/collections';
import type { ReadState } from '@mechane-ai/elements/feedback';
import { RecordPage } from '@mechane-ai/elements/layout';

export type WorkspaceFile = {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly size: string;
  readonly uploader: string;
  readonly modified: string;
  readonly path: string;
};

export type FileRead =
  | { readonly status: 'pending' }
  | { readonly status: 'failed'; readonly retry: () => void }
  | { readonly status: 'ready'; readonly files: ReadonlyArray<WorkspaceFile> };

type FilesProps = {
  readonly read: FileRead;
  readonly selectedFile?: WorkspaceFile;
  readonly fileHref: (file: WorkspaceFile) => string;
  readonly folderHref: string;
};

const columns = [
  { id: 'name', label: 'Name', role: 'primary', cell: (file) => file.name },
  { id: 'kind', label: 'Type', role: 'text', cell: (file) => file.kind },
  { id: 'size', label: 'Size', role: 'number', cell: (file) => file.size },
  { id: 'modified', label: 'Modified (UTC)', role: 'timestamp', cell: (file) => file.modified },
  { id: 'uploader', label: 'Uploaded by', role: 'text', cell: (file) => file.uploader },
] satisfies ReadonlyArray<DataTableColumn<WorkspaceFile>>;

function fileReadState(read: FileRead): ReadState<ReadonlyArray<WorkspaceFile>> {
  switch (read.status) {
    case 'pending':
      return { status: 'pending' };
    case 'failed':
      return { status: 'failed', message: 'Could not load workspace files.', onRetry: read.retry };
    case 'ready':
      return { status: 'ready', data: read.files };
  }
}

/**
 * Browse, search and filter workspace files in a CollectionPage, then inspect file properties in a RecordPage. The
 * full-width collection shows an empty folder only after a successful read and offers retry on failure.
 */
export function WorkspaceFiles({ read, fileHref, folderHref, selectedFile }: FilesProps) {
  if (selectedFile !== undefined) {
    return (
      <RecordPage.View
        backLabel="Files"
        backHref={folderHref}
        title={selectedFile.name}
        meta={<Badge>{selectedFile.kind}</Badge>}
        action={{ kind: 'copy', label: 'Copy path', value: selectedFile.path }}
        body={{
          kind: 'single',
          content: (
            <Details
              items={[
                { label: 'Path', value: selectedFile.path },
                { label: 'Type', value: selectedFile.kind },
                { label: 'Size', value: selectedFile.size },
                { label: 'Modified (UTC)', value: selectedFile.modified },
                { label: 'Uploaded by', value: selectedFile.uploader },
              ]}
            />
          ),
        }}
      />
    );
  }

  return (
    <CollectionPage
      title="Files"
      read={fileReadState(read)}
      errorTitle="Files unavailable"
      retryLabel="Try again"
      columns={columns}
      getRowId={(file) => file.id}
      query={{
        mode: 'local',
        search: (file) => file.name,
        filters: [{ id: 'kind', label: 'Type', value: (file) => file.kind }],
      }}
      empty="This folder is empty."
      filteredEmpty="No files match these filters."
      rowAction={{ href: fileHref, label: (file) => `Open ${file.name}` }}
    />
  );
}
