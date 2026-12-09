import { Button, Stack } from '@mechane-ai/elements';
import { Field, FormActions, FormStatus, Input } from '@mechane-ai/elements/forms';
import { WorkspacePage } from '@mechane-ai/elements/layout';
import { ConfirmDialog } from '@mechane-ai/elements/overlays';
import { useEffect, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';

type ArchiveRequest = { readonly projectId: string; readonly reason: string };

type ArchiveProps = {
  readonly projectId: string;
  readonly project: string;
  readonly onArchive: (request: ArchiveRequest) => Promise<void>;
};

/**
 * Build a form for a consequential mutation with validation, ConfirmDialog confirmation, progress, and inline retry.
 * The application authorizes the mutation and resolves it only after the server acknowledges success.
 */
export function ConsequentialForm(props: ArchiveProps) {
  return <ArchiveProject key={props.projectId} {...props} />;
}

function ArchiveProject({ projectId, project, onArchive }: ArchiveProps) {
  const [reason, setReason] = useState('');
  const [isInvalid, setInvalid] = useState(false);
  const [isOpen, setOpen] = useState(false);
  const [isArchived, setIsArchived] = useState(false);
  const reasonInput = useRef<HTMLInputElement>(null);
  const receipt = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isArchived) {
      receipt.current?.focus();
    }
  }, [isArchived]);

  function review(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();

    if (reason.trim().length === 0) {
      setInvalid(true);
      reasonInput.current?.focus();

      return;
    }

    setOpen(true);
  }

  async function archive() {
    const trimmedReason = reason.trim();

    if (trimmedReason.length === 0) {
      return;
    }

    await onArchive({ projectId, reason: trimmedReason });
    setIsArchived(true);
  }

  return (
    <WorkspacePage
      title="Archive project"
      body={{
        kind: 'single',
        bleed: 'reading',
        surface: (
          <>
            {isArchived ? (
              <div ref={receipt} tabIndex={-1}>
                <FormStatus status="success" message={`${project} archived.`} />
              </div>
            ) : (
              <form noValidate onSubmit={review}>
                <Stack>
                  <Field.Root name="reason" invalid={isInvalid}>
                    <Field.Label>Reason for archiving {project}</Field.Label>
                    <Input
                      ref={reasonInput}
                      required
                      value={reason}
                      onValueChange={(value) => {
                        setReason(value);

                        if (value.trim().length > 0) {
                          setInvalid(false);
                        }
                      }}
                    />
                    <Field.Error match={isInvalid}>Enter a reason.</Field.Error>
                  </Field.Root>
                  <FormActions>
                    <Button type="submit">Review archive</Button>
                  </FormActions>
                </Stack>
              </form>
            )}
            <ConfirmDialog
              isOpen={isOpen}
              onOpenChange={setOpen}
              title={`Archive ${project}?`}
              description="Members will lose write access to this project."
              cancelLabel="Keep project"
              confirmLabel="Archive project"
              tone="danger"
              onConfirm={archive}
            />
          </>
        ),
      }}
    />
  );
}
