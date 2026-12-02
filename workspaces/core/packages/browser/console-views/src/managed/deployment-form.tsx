import { Button, Row, Stack } from '@mechane-ai/elements';
import { Field, FormStatus, Input, SelectControl, Textarea } from '@mechane-ai/elements/forms';
import { useState } from 'react';
import type { ReactNode, SubmitEvent } from 'react';

const CRON_FIELD_COUNT = 5;
const DEFAULT_CRON_EXPRESSION = '0 9 * * 1-5';
const DEFAULT_TIMEZONE = 'UTC';
const MIN_BUDGET_CENTS = 1;
const DIGITS_ONLY_PATTERN = /^\d+$/;

type TriggerMode = 'cron' | 'manual';

const TRIGGER_MODE_ITEMS = [
  { value: 'cron', label: 'Cron schedule' },
  { value: 'manual', label: 'Manual only' },
] as const;

type DeploymentScheduleDraft = { readonly expression: string; readonly timezone: string } | null;

type DeploymentDraft = {
  readonly name: string;
  readonly description: string | undefined;
  readonly agentId: string;
  readonly environmentId: string;
  readonly prompt: string;
  readonly schedule: DeploymentScheduleDraft;
  readonly budgetCents: string | null;
};

type DeploymentFormInitial = {
  readonly name: string;
  readonly description: string | null;
  readonly prompt: string | null;
  readonly schedule: DeploymentScheduleDraft;
  readonly budgetCents: string | null;
};

type DeploymentFormProps = {
  readonly mode?: 'create' | 'edit';
  readonly initial?: DeploymentFormInitial | undefined;
  readonly agentId: string | null;
  readonly agentPicker?: ReactNode;
  readonly environmentId: string | null;
  readonly environmentPicker: ReactNode;
  readonly isPending: boolean;
  readonly error: string | undefined;
  readonly onCreate: (draft: DeploymentDraft) => void;
  readonly onCancel: () => void;
};

function resolveBrowserTimezone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;

    return resolved.length > 0 ? resolved : DEFAULT_TIMEZONE;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

function validateBudgetCents(
  rawBudget: string,
): { readonly isValid: true; readonly value: string | null } | { readonly isValid: false } {
  const trimmed = rawBudget.trim();

  if (trimmed.length === 0) {
    return { isValid: true, value: null };
  }

  if (!DIGITS_ONLY_PATTERN.test(trimmed)) {
    return { isValid: false };
  }

  const parsed = Number(trimmed);

  if (!Number.isSafeInteger(parsed) || parsed < MIN_BUDGET_CENTS) {
    return { isValid: false };
  }

  return { isValid: true, value: String(parsed) };
}

function isFiveFieldCron(expression: string): boolean {
  if (expression.length === 0) {
    return false;
  }

  return expression.split(/\s+/).length === CRON_FIELD_COUNT;
}

export function DeploymentForm({
  mode = 'create',
  initial,
  agentId,
  agentPicker,
  environmentId,
  environmentPicker,
  isPending,
  error,
  onCreate,
  onCancel,
}: DeploymentFormProps): ReactNode {
  const isEditing = mode === 'edit';
  const isPromptOptional = isEditing && initial?.prompt === null;

  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [prompt, setPrompt] = useState(initial?.prompt ?? '');

  const [triggerMode, setTriggerMode] = useState<TriggerMode>(() => {
    if (initial === undefined) {
      return 'cron';
    }

    return initial.schedule === null ? 'manual' : 'cron';
  });

  const [expression, setExpression] = useState(initial?.schedule?.expression ?? DEFAULT_CRON_EXPRESSION);
  const [timezone, setTimezone] = useState(() => initial?.schedule?.timezone ?? resolveBrowserTimezone());
  const [budgetCentsInput, setBudgetCentsInput] = useState(initial?.budgetCents ?? '');
  const [validation, setValidation] = useState<string>();

  function submit(event: SubmitEvent<HTMLFormElement>): void {
    event.preventDefault();

    if (isPending || agentId === null || environmentId === null) {
      return;
    }

    const trimmedName = name.trim();
    const trimmedPrompt = prompt.trim();

    if (trimmedName.length === 0 || (!isPromptOptional && trimmedPrompt.length === 0)) {
      setValidation(isPromptOptional ? 'Enter a deployment name.' : 'Enter a deployment name and an initial prompt.');

      return;
    }

    let schedule: DeploymentScheduleDraft = null;

    if (triggerMode === 'cron') {
      const trimmedExpression = expression.trim();
      const trimmedTimezone = timezone.trim();

      if (!isFiveFieldCron(trimmedExpression) || trimmedTimezone.length === 0) {
        setValidation('Enter a 5-field POSIX cron expression and a non-empty IANA timezone.');

        return;
      }

      schedule = { expression: trimmedExpression, timezone: trimmedTimezone };
    }

    const budgetResult = validateBudgetCents(budgetCentsInput);

    if (!budgetResult.isValid) {
      setValidation('Spend limit must be a positive whole number of USD cents, or left blank.');

      return;
    }

    const trimmedDescription = description.trim();

    setValidation(undefined);
    onCreate({
      name: trimmedName,
      description: trimmedDescription.length > 0 ? trimmedDescription : undefined,
      agentId,
      environmentId,
      prompt: trimmedPrompt,
      schedule,
      budgetCents: budgetResult.value,
    });
  }

  const feedbackMessage = validation ?? error;
  const isSubmitDisabled = agentId === null || environmentId === null;

  return (
    <form onSubmit={submit}>
      <Stack>
        <Field.Root name="deploymentName" disabled={isPending}>
          <Field.Label>Deployment name</Field.Label>
          <Input required value={name} onChange={(event) => setName(event.currentTarget.value)} />
        </Field.Root>
        <Field.Root name="deploymentDescription" disabled={isPending}>
          <Field.Label>Description (optional)</Field.Label>
          <Input value={description} onChange={(event) => setDescription(event.currentTarget.value)} />
        </Field.Root>
        {agentPicker}
        {environmentPicker}
        <Field.Root name="initialPrompt" disabled={isPending}>
          <Field.Label>{isPromptOptional ? 'Initial prompt (optional)' : 'Initial prompt'}</Field.Label>
          <Textarea required={!isPromptOptional} value={prompt} onValueChange={setPrompt} />
          <Field.Description>
            {isPromptOptional
              ? 'Leave blank to keep the existing initial events, or enter text to replace them.'
              : 'Each run starts a new session with this prompt as its first message.'}
          </Field.Description>
        </Field.Root>
        <Field.Root name="triggerMode" disabled={isPending}>
          <Field.Label>Trigger mode</Field.Label>
          <SelectControl<TriggerMode>
            label="Trigger mode"
            name="triggerMode"
            value={triggerMode}
            items={TRIGGER_MODE_ITEMS}
            onValueChange={(nextValue) => {
              if (nextValue !== null) {
                setTriggerMode(nextValue);
              }
            }}
            disabled={isPending}
            required
          />
        </Field.Root>
        {triggerMode === 'cron' && (
          <>
            <Field.Root name="cronExpression" disabled={isPending}>
              <Field.Label>Cron expression</Field.Label>
              <Input required value={expression} onChange={(event) => setExpression(event.currentTarget.value)} />
              <Field.Description>5-field POSIX cron: minute hour day-of-month month day-of-week.</Field.Description>
            </Field.Root>
            <Field.Root name="scheduleTimezone" disabled={isPending}>
              <Field.Label>Timezone</Field.Label>
              <Input required value={timezone} onChange={(event) => setTimezone(event.currentTarget.value)} />
              <Field.Description>IANA timezone identifier, such as America/Los_Angeles or UTC.</Field.Description>
            </Field.Root>
          </>
        )}
        <Field.Root name="budgetCents" disabled={isPending}>
          <Field.Label>Spend limit per session in USD cents (optional)</Field.Label>
          <Input
            type="number"
            min={MIN_BUDGET_CENTS}
            step={MIN_BUDGET_CENTS}
            value={budgetCentsInput}
            onChange={(event) => setBudgetCentsInput(event.currentTarget.value)}
          />
          <Field.Description>Leave blank for no per-session spend limit.</Field.Description>
        </Field.Root>
        {feedbackMessage !== undefined && <FormStatus status="error" message={feedbackMessage} />}
        <Row>
          <Button
            type="submit"
            variant="solid"
            disabled={isSubmitDisabled}
            isPending={isPending}
            pendingLabel={isEditing ? 'Saving changes…' : 'Creating deployment…'}
          >
            {isEditing ? 'Save changes' : 'Create deployment'}
          </Button>
          <Button type="button" disabled={isPending} onClick={onCancel}>
            Cancel
          </Button>
        </Row>
      </Stack>
    </form>
  );
}
