import { Button, Row, Stack } from '@mechane-ai/elements';
import { Field, FormStatus, Input, Textarea } from '@mechane-ai/elements/forms';
import { RoutineInstructions, RoutineInterval, RoutineName } from '@mechane/protocol';
import { Schema } from 'effect';
import { useState } from 'react';
import type { ReactNode, SubmitEvent } from 'react';

type RoutineDraft = {
  readonly name: string;
  readonly sessionId: string;
  readonly instructions: string;
  readonly intervalMinutes: number;
};

type RoutineFormProps = {
  readonly sessionId: string | null;
  readonly sessionPicker: ReactNode;
  readonly isPending: boolean;
  readonly error: string | undefined;
  readonly onCreate: (draft: RoutineDraft) => void;
  readonly onCancel: () => void;
};

export function RoutineForm({
  sessionId,
  sessionPicker,
  isPending,
  error,
  onCreate,
  onCancel,
}: RoutineFormProps): ReactNode {
  const [name, setName] = useState('');
  const [interval, setInterval] = useState('60');
  const [instructions, setInstructions] = useState('');
  const [validation, setValidation] = useState<string>();

  function submit(event: SubmitEvent<HTMLFormElement>): void {
    event.preventDefault();

    if (isPending || sessionId === null) {
      return;
    }

    const intervalMinutes = Number(interval);
    const routineName = name.trim();
    const content = instructions.trim();

    if (
      !Schema.is(RoutineInterval)(intervalMinutes) ||
      !Schema.is(RoutineName)(routineName) ||
      !Schema.is(RoutineInstructions)(content)
    ) {
      setValidation('Enter a valid routine name, instructions, and an interval in whole minutes.');

      return;
    }

    setValidation(undefined);
    onCreate({ name: routineName, sessionId, instructions: content, intervalMinutes });
  }

  return (
    <form onSubmit={submit}>
      <Stack>
        <Field.Root name="routineName" disabled={isPending}>
          <Field.Label>Routine name</Field.Label>
          <Input required value={name} onChange={(event) => setName(event.currentTarget.value)} />
        </Field.Root>
        {sessionPicker}
        <Field.Root name="instructions" disabled={isPending}>
          <Field.Label>Instructions</Field.Label>
          <Textarea required value={instructions} onValueChange={setInstructions} />
          <Field.Description>
            Each wake sends these instructions to the same session. Use <code>{'{{occurrence_id}}'}</code> as the retry
            key.
          </Field.Description>
        </Field.Root>
        <Field.Root name="intervalMinutes" disabled={isPending}>
          <Field.Label>Run every (minutes)</Field.Label>
          <Input
            required
            type="number"
            min={1}
            step={1}
            value={interval}
            onChange={(event) => setInterval(event.currentTarget.value)}
          />
        </Field.Root>
        {validation !== undefined && <FormStatus status="error" message={validation} />}
        {error !== undefined && <FormStatus status="error" message={error} />}
        <Row>
          <Button
            type="submit"
            variant="solid"
            disabled={sessionId === null}
            isPending={isPending}
            pendingLabel="Creating…"
          >
            Create routine
          </Button>
          <Button type="button" disabled={isPending} onClick={onCancel}>
            Cancel
          </Button>
        </Row>
      </Stack>
    </form>
  );
}
