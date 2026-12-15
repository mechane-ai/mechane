import { CollectionPage } from '@mechane-ai/elements/collections';
import { toast } from '@mechane-ai/elements/feedback';
import { WorkspacePage } from '@mechane-ai/elements/layout';
import { problemMessage } from '@mechane/console-data';
import type { ConsoleData } from '@mechane/console-data';
import { FileDetails, managedFileSurface, uploadFileSurface } from '@mechane/console-views';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { submitManaged, useManagedWrite } from '../managed-command.ts';
import { collectionPagination, useManagedPaging } from '../managed-paging.ts';
import { useManagedFiles } from '../managed-reads.ts';
import { pageRead } from '../resource.tsx';
import type { ConsoleLocation } from '../types.ts';
import { useScreenLifetime } from '../use-screen-lifetime.ts';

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
  const [selectedId, setSelectedId] = useState<string>();
  const [focusId, setFocusId] = useState<string>();
  const request = useMemo(() => data.reads.managedFiles(location.page ?? null), [data, location.page]);
  const read = pageRead(useManagedFiles(data, request), request.id);
  const paging = useManagedPaging(location, data.workspace.id);
  const selected = read.data?.items.find((file) => file.id === selectedId);
  const isCurrent = useScreenLifetime();
  const remove = useManagedWrite({
    run: async () => {
      if (selected === undefined) {
        return;
      }

      await data.managed.deleteFile(selected.id);

      if (isCurrent()) {
        setSelectedId(undefined);
      }
    },
    success: 'Deleted file',
  });

  if (isUploading) {
    return (
      <WorkspacePage
        title="Upload file"
        body={{
          kind: 'single',
          surface: uploadFileSurface({
            recordKey: data.workspace.id,
            onCancel: () => setUploading(false),
            onSubmit: ({ file }) => {
              if (file === undefined) {
                return Promise.resolve({ status: 'error', message: 'Choose a file.' });
              }

              return submitManaged(() => data.managed.uploadFile({ file }));
            },
            onSuccess: ({ file }) => {
              setUploading(false);

              if (file !== undefined) {
                toast.success({ title: `Uploaded ${file.name}` });
              }
            },
          }),
        }}
      />
    );
  }

  return (
    <>
      <CollectionPage
        title="Files"
        read={read}
        actions={[{ kind: 'local', label: 'Upload file', emphasis: 'primary', onAction: () => setUploading(true) }]}
        body={{
          kind: 'single',
          surface: managedFileSurface({
            ...collectionPagination(paging.previous, paging.next(read.data?.next ?? null)),
            focusRowId: focusId,
            onOpen: (id) => {
              setFocusId(undefined);
              setSelectedId(id);
            },
          }),
        }}
      />
      {selected !== undefined && (
        <FileDetails
          file={selected}
          onClose={() => {
            setSelectedId(undefined);
            setFocusId(selected.id);
          }}
          onDownload={async () => {
            let blob: Blob;

            try {
              blob = await data.managed.downloadFile(selected.id);
            } catch (error) {
              throw new Error(problemMessage(error), { cause: error });
            }

            if (isCurrent()) {
              triggerBlobDownload(blob, selected.filename);
            }
          }}
          onDelete={remove}
        />
      )}
    </>
  );
}
