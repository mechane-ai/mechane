import { toast } from '@mechane-ai/elements/feedback';
import { Workbench, WorkbenchScroll, WorkspacePage } from '@mechane-ai/elements/layout';
import { problemMessage } from '@mechane/console-data';
import type { ConsoleData, ManagedFile } from '@mechane/console-data';
import { ManagedFileList, ManagedFileListPlaceholder, SessionPagination, UploadFileForm } from '@mechane/console-views';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useManagedCommand } from '../managed-command.ts';
import { useManagedPaging } from '../managed-paging.ts';
import { useManagedFiles } from '../managed-reads.ts';
import { ResourceView } from '../resource.tsx';
import type { ConsoleLocation } from '../types.ts';

function triggerBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = objectUrl;
  link.download = filename;
  link.rel = 'noopener';

  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}

export function WorkspaceFiles({
  data,
  location,
}: {
  readonly data: ConsoleData;
  readonly location: ConsoleLocation;
}): ReactNode {
  const [isUploading, setUploading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string>();
  const [deletingId, setDeletingId] = useState<string>();
  const uploadCommand = useManagedCommand();
  const deleteCommand = useManagedCommand();
  const request = useMemo(() => data.reads.managedFiles(location.page ?? null), [data, location.page]);
  const files = useManagedFiles(data, request);
  const paging = useManagedPaging(location, data.workspace.id);

  function downloadFile(file: Pick<ManagedFile, 'id' | 'filename'>): void {
    if (downloadingId !== undefined) {
      return;
    }

    setDownloadingId(file.id);

    void data.managed.downloadFile(file.id).then(
      (blob) => {
        triggerBlobDownload(blob, file.filename);
        setDownloadingId(undefined);
      },
      (error: unknown) => {
        toast.error({ title: `Could not download ${file.filename}`, description: problemMessage(error) });
        setDownloadingId(undefined);
      },
    );
  }

  function deleteFile(fileId: string, close: () => void): void {
    setDeletingId(fileId);
    deleteCommand.run(
      'delete-file',
      () => data.managed.deleteFile(fileId),
      () => {
        setDeletingId(undefined);
        close();
        toast.success({ title: 'Deleted file' });
      },
    );
  }

  return (
    <WorkspacePage
      title={isUploading ? 'Upload file' : 'Files'}
      action={isUploading ? undefined : { kind: 'create', label: 'Upload file', onAction: () => setUploading(true) }}
      body={
        isUploading
          ? {
              kind: 'single',
              bleed: 'inset',
              surface: (
                <UploadFileForm
                  isPending={uploadCommand.pending !== undefined}
                  error={uploadCommand.error}
                  onCancel={() => setUploading(false)}
                  onUpload={(file) =>
                    uploadCommand.run(
                      'upload-file',
                      () => data.managed.uploadFile({ file }),
                      () => {
                        setUploading(false);
                        toast.success({ title: `Uploaded ${file.name}` });
                      },
                    )
                  }
                />
              ),
            }
          : {
              kind: 'single',
              bleed: 'full',
              surface: (
                <Workbench>
                  <WorkbenchScroll label="Files">
                    <ResourceView state={files} label="Loading files" placeholder={<ManagedFileListPlaceholder />}>
                      {(page, notice) => (
                        <>
                          {notice}
                          <ManagedFileList
                            files={page.items}
                            downloadingId={downloadingId}
                            deletingId={deleteCommand.pending === undefined ? undefined : deletingId}
                            deleteError={deleteCommand.error}
                            onDownload={downloadFile}
                            onDelete={deleteFile}
                          />
                          <SessionPagination onPrevious={paging.previous} onNext={paging.next(page.next)} />
                        </>
                      )}
                    </ResourceView>
                  </WorkbenchScroll>
                </Workbench>
              ),
            }
      }
    />
  );
}
