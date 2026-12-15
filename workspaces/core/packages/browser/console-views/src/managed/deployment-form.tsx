import { FormField, formSurface } from '@mechane-ai/elements/forms';
import type { FormLifecycleState, FormSubmitResult } from '@mechane-ai/elements/forms';
import type { ReactNode } from 'react';

const CRON_FIELD_COUNT = 5;
const DEFAULT_CRON_EXPRESSION = '0 9 * * 1-5';
const DEFAULT_TIMEZONE = 'UTC';
const MIN_BUDGET_CENTS = 1;
const DIGITS_ONLY_PATTERN = /^\d+$/;

type DeploymentValues = {
  name: string;
  description: string;
  prompt: string;
  triggerMode: 'cron' | 'manual';
  expression: string;
  timezone: string;
  budgetCents: string;
};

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
  readonly recordKey?: string;
  readonly onLifecycleChange?: (state: FormLifecycleState) => void;
  readonly onCreate: (draft: DeploymentDraft) => Promise<FormSubmitResult<DeploymentValues>>;
  readonly onSaved: (name: string) => void;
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

export function deploymentFormSurface({
  mode = 'create',
  recordKey,
  initial,
  agentId,
  environmentId,
  agentPicker,
  environmentPicker,
  onLifecycleChange,
  onCancel,
  onSaved,
  onCreate,
}: DeploymentFormProps) {
  const isEditing = mode === 'edit';
  const isPromptOptional = isEditing && initial?.prompt === null;

  return formSurface<DeploymentValues>({
    recordKey,
    initialValue: {
      name: initial?.name ?? '',
      description: initial?.description ?? '',
      prompt: initial?.prompt ?? '',
      triggerMode: initial?.schedule === null ? 'manual' : 'cron',
      expression: initial?.schedule?.expression ?? DEFAULT_CRON_EXPRESSION,
      timezone: initial?.schedule?.timezone ?? resolveBrowserTimezone(),
      budgetCents: initial?.budgetCents ?? '',
    },
    submitLabel: isEditing ? 'Save changes' : 'Create deployment',
    pendingLabel: isEditing ? 'Saving changes…' : 'Creating deployment…',
    onLifecycleChange,
    onCancel,
    onSuccess: (values) => onSaved(values.name.trim()),
    onSubmit: async (values) => {
      if (agentId === null || environmentId === null) {
        return { status: 'error', message: 'Choose an agent and environment.' };
      }

      const name = values.name.trim();
      const prompt = values.prompt.trim();

      if (!name) {
        return { status: 'field-errors', fieldErrors: { name: 'Enter a deployment name.' } };
      }

      if (!isPromptOptional && !prompt) {
        return { status: 'field-errors', fieldErrors: { prompt: 'Enter an initial prompt.' } };
      }

      const schedule =
        values.triggerMode === 'manual'
          ? null
          : { expression: values.expression.trim(), timezone: values.timezone.trim() };

      if (schedule !== null && !isFiveFieldCron(schedule.expression)) {
        return { status: 'field-errors', fieldErrors: { expression: 'Enter a 5-field POSIX cron expression.' } };
      }

      if (schedule !== null && !schedule.timezone) {
        return { status: 'field-errors', fieldErrors: { timezone: 'Enter an IANA timezone.' } };
      }

      const budget = validateBudgetCents(values.budgetCents);

      if (!budget.isValid) {
        return {
          status: 'field-errors',
          fieldErrors: { budgetCents: 'Enter a positive whole number of USD cents or leave blank.' },
        };
      }

      return onCreate({
        name,
        description: values.description.trim() || undefined,
        agentId,
        environmentId,
        prompt,
        schedule,
        budgetCents: budget.value,
      });
    },
    children: ({ values }) => (
      <>
        <FormField.Text name="name" label="Deployment name" required />
        <FormField.Text name="description" label="Description (optional)" />
        {agentPicker}
        {environmentPicker}
        <FormField.Textarea
          name="prompt"
          isSensitive
          label={isPromptOptional ? 'Initial prompt (optional)' : 'Initial prompt'}
          required={!isPromptOptional}
          hint={
            isPromptOptional
              ? 'Leave blank to keep the existing initial events, or enter text to replace them.'
              : 'Each run starts a new session with this prompt as its first message.'
          }
        />
        <FormField.Select name="triggerMode" label="Trigger mode" items={TRIGGER_MODE_ITEMS} required />
        {values.triggerMode === 'cron' && (
          <>
            <FormField.Text
              name="expression"
              label="Cron expression"
              hint="Use five fields for minute, hour, day of month, month and day of week."
              required
            />
            <FormField.Text
              name="timezone"
              label="Timezone"
              hint="Use an IANA timezone such as America/Los_Angeles or UTC."
              required
            />
          </>
        )}
        <FormField.Text
          name="budgetCents"
          type="number"
          label="Spend limit per session in USD cents (optional)"
          hint="Leave blank for no per-session spend limit."
        />
      </>
    ),
  });
}
