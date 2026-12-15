import { FormDialog, FormField, formSurface } from '@mechane-ai/elements/forms';
import type { FormDialogProps, FormSurfaceProps } from '@mechane-ai/elements/forms';
import type { ReactNode } from 'react';
import { SessionPagination } from './lists.tsx';

type CreateProps<Values extends Record<string, unknown>> = Pick<
  FormSurfaceProps<Values>,
  'recordKey' | 'onSubmit' | 'onCancel' | 'onSuccess'
>;
type AgentInput = { name: string; model: string; system: string };
type SessionInput = { environmentId: string; title: string; firstMessage: string };

export function NewAgentDialog(
  props: Pick<FormDialogProps<AgentInput>, 'recordKey' | 'isOpen' | 'onOpenChange' | 'onSubmit'>,
): ReactNode {
  return (
    <FormDialog<AgentInput>
      {...props}
      title="New agent"
      submitLabel="Create agent"
      pendingLabel="Creating…"
      initialValue={{ name: '', model: '', system: '' }}
      validate={({ name, model }) => ({
        ...(!name.trim() && { name: 'Enter an agent name.' }),
        ...(!model.trim() && { model: 'Enter a model ID.' }),
      })}
    >
      <FormField.Text name="name" label="Agent name" required />
      <FormField.Text name="model" label="Model ID" required hint="Use a model available on this installation." />
      <FormField.Textarea name="system" label="Instructions (optional)" isSensitive />
    </FormDialog>
  );
}

export function environmentFormSurface(props: CreateProps<{ name: string }>) {
  return formSurface({
    ...props,
    submitLabel: 'Create environment',
    pendingLabel: 'Creating…',
    initialValue: { name: '' },
    validate: ({ name }) => (name.trim() ? undefined : { name: 'Enter an environment name.' }),
    children: <FormField.Text name="name" label="Environment name" required />,
  });
}

export function sessionFormSurface({
  environments,
  environmentPicker,
  previous,
  next,
  ...props
}: CreateProps<SessionInput> & {
  readonly environments: ReadonlyArray<{ readonly id: string }>;
  readonly environmentPicker: ReactNode;
  readonly isDisabled: boolean;
  readonly previous: (() => void) | undefined;
  readonly next: (() => void) | undefined;
}) {
  return formSurface<SessionInput>({
    ...props,
    submitLabel: 'Start session',
    pendingLabel: 'Starting…',
    initialValue: {
      environmentId: environments.length === 1 ? (environments[0]?.id ?? '') : '',
      title: '',
      firstMessage: '',
    },
    validate: ({ environmentId }) =>
      environments.some((item) => item.id === environmentId) ? undefined : { environmentId: 'Choose an environment.' },
    children: ({ isSubmitting }) => (
      <>
        {environmentPicker}
        {!isSubmitting && <SessionPagination onPrevious={previous} onNext={next} />}
        <FormField.Text name="title" label="Title (optional)" />
        <FormField.Textarea name="firstMessage" label="First message (optional)" isSensitive />
      </>
    ),
  });
}
