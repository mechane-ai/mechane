import { Button } from '@mechane-ai/elements';
import { DataTable, DataTablePlaceholder, Details } from '@mechane-ai/elements/collections';
import type { DataTableColumn } from '@mechane-ai/elements/collections';
import { AsyncRegion, EmptyState } from '@mechane-ai/elements/feedback';
import { PageLayout, PageSection, ReadingColumn, RecordPage } from '@mechane-ai/elements/layout';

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

/**
 * Browse, search and filter workspace files, then inspect file properties. The full-width table shows an empty folder
 * only after a successful read and offers retry on failure.
 */
export function WorkspaceFiles({ read, fileHref, folderHref, selectedFile }: FilesProps) {
  if (selectedFile !== undefined) {
    return (
      <RecordPage.Layout backLabel="Files" backHref={folderHref}>
        <ReadingColumn>
          <RecordPage.Body>
            <RecordPage.Content>
              <RecordPage.Header title={selectedFile.name} />
              <Details
                items={[
                  { label: 'Path', value: selectedFile.path },
                  { label: 'Type', value: selectedFile.kind },
                  { label: 'Size', value: selectedFile.size },
                  { label: 'Modified (UTC)', value: selectedFile.modified },
                  { label: 'Uploaded by', value: selectedFile.uploader },
                ]}
              />
            </RecordPage.Content>
          </RecordPage.Body>
        </ReadingColumn>
      </RecordPage.Layout>
    );
  }

  const placeholder = <DataTablePlaceholder columns={columns} caption="Loading files" />;

  return (
    <PageLayout title="Files">
      <PageSection title="Shared files">
        {read.status === 'pending' ? (
          <AsyncRegion state="pending" label="Loading files" placeholder={placeholder} />
        ) : read.status === 'failed' ? (
          <EmptyState title="Files unavailable" action={<Button onClick={read.retry}>Try again</Button>} />
        ) : (
          <AsyncRegion state="ready" label="Files" placeholder={placeholder}>
            <DataTable
              caption="Shared files"
              hideCaption
              rows={read.files}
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
          </AsyncRegion>
        )}
      </PageSection>
    </PageLayout>
  );
}
