import { FormField, formSurface } from '@mechane-ai/elements/forms';
import type { FormSubmitResult } from '@mechane-ai/elements/forms';
import { RoutineInstructions, RoutineInterval, RoutineName } from '@mechane/protocol';
import { Schema } from 'effect';
import type { ReactNode } from 'react';

type RoutineValues = {
  readonly name: string;
  readonly sessionId: string;
  readonly instructions: string;
  readonly intervalMinutes: string;
};

type RoutineDraft = Omit<RoutineValues, 'intervalMinutes'> & { readonly intervalMinutes: number };

type RoutineFormProps = {
  readonly recordKey: string;
  readonly sessionIds: ReadonlyArray<string>;
  readonly sessionPicker: (isSubmitting: boolean) => ReactNode;
  readonly onCreate: (draft: RoutineDraft) => Promise<FormSubmitResult<RoutineValues>>;
  readonly onSuccess?: () => void;
  readonly onCancel: () => void;
};

export function routineFormSurface({
  recordKey,
  sessionIds,
  sessionPicker,
  onCreate,
  onSuccess,
  onCancel,
}: RoutineFormProps) {
  return formSurface<RoutineValues>({
    title: 'New routine',
    recordKey,
    initialValue: { name: '', sessionId: '', instructions: '', intervalMinutes: '60' },
    submitLabel: 'Create routine',
    pendingLabel: 'Creating…',
    validate: ({ name, sessionId, instructions, intervalMinutes }) => {
      if (!Schema.is(RoutineName)(name.trim())) {
        return { name: 'Enter a valid routine name.' };
      }

      if (!sessionIds.includes(sessionId)) {
        return { sessionId: 'Choose an active session on this page.' };
      }

      if (!Schema.is(RoutineInstructions)(instructions.trim())) {
        return { instructions: 'Enter valid instructions.' };
      }

      if (!Schema.is(RoutineInterval)(Number(intervalMinutes))) {
        return { intervalMinutes: 'Enter an interval in whole minutes.' };
      }

      return null;
    },
    onSubmit: ({ name, sessionId, instructions, intervalMinutes }) =>
      onCreate({
        name: name.trim(),
        sessionId,
        instructions: instructions.trim(),
        intervalMinutes: Number(intervalMinutes),
      }),
    onSuccess,
    onCancel,
    children: ({ isSubmitting }) => (
      <>
        <FormField.Text name="name" label="Routine name" required />
        {sessionPicker(isSubmitting)}
        <FormField.Textarea
          name="instructions"
          label="Instructions"
          isSensitive
          hint="Each wake sends these instructions to the same session. Use {{occurrence_id}} as the retry key."
          required
        />
        <FormField.Text name="intervalMinutes" type="number" inputMode="numeric" label="Run every (minutes)" required />
      </>
    ),
  });
}
