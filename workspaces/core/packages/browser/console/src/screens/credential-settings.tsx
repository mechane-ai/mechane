import { Stack } from '@mechane-ai/elements';
import { Field, formSurface, Input } from '@mechane-ai/elements/forms';
import type { FormSubmitResult } from '@mechane-ai/elements/forms';
import type { WorkspaceTab } from '@mechane-ai/elements/layout';
import { credentialProblemMessage } from '@mechane/console-data';
import type { ConsoleData } from '@mechane/console-data';
import { CredentialValue, IntegrationSecretReference } from '@mechane/protocol';
import { Result, Schema } from 'effect';
import { useRef } from 'react';
import type { RefObject } from 'react';

type InputField = RefObject<HTMLInputElement | null>;

async function submitCredential(
  create: ConsoleData['createCredential'],
  referenceField: InputField,
  valueField: InputField,
): Promise<FormSubmitResult<Record<string, never>>> {
  const reference = referenceField.current;
  const input = valueField.current;

  if (input === null || input.value === '') {
    return { status: 'error', message: 'Enter a credential value.' };
  }

  if (reference?.value.includes(input.value)) {
    reference.value = '';
  }

  if (reference === null || !Schema.is(IntegrationSecretReference)(reference.value)) {
    input.value = '';

    return { status: 'error', message: 'Use a separate public name starting with a letter. Enter the value again.' };
  }

  const value = Schema.decodeUnknownResult(CredentialValue)(input.value);
  input.value = '';

  if (Result.isFailure(value)) {
    return { status: 'error', message: 'Enter a valid single-line credential.' };
  }

  try {
    await create(reference.value, value.success);

    return { status: 'ok', message: 'Credential created.' };
  } catch (error) {
    return { status: 'error', message: credentialProblemMessage(error) };
  }
}

export function useCredentialTab(data: ConsoleData): WorkspaceTab<void> {
  const reference = useRef<HTMLInputElement>(null);
  const value = useRef<HTMLInputElement>(null);
  const surface = formSurface({
    recordKey: data.scope,
    title: 'New workspace credential',
    initialValue: {},
    submitLabel: 'Create credential',
    pendingLabel: 'Creating…',
    actionsAlign: 'start',
    onSubmit: () => submitCredential(data.createCredential, reference, value),
    children: ({ isSubmitting }) => (
      <Stack key={data.scope}>
        <Field.Root isSensitive>
          <Field.Label>Reference</Field.Label>
          <Input ref={reference} isSensitive autoComplete="off" spellCheck={false} disabled={isSubmitting} required />
          <Field.Description>Use a public name. It appears in URLs and audit records.</Field.Description>
        </Field.Root>
        <Field.Root isSensitive>
          <Field.Label>Credential value</Field.Label>
          <Input
            ref={value}
            type="password"
            isSensitive
            autoComplete="off"
            spellCheck={false}
            disabled={isSubmitting}
            required
          />
          <Field.Description>
            Enter a single-line key. The field clears on submission. Existing credentials stay unchanged.
          </Field.Description>
        </Field.Root>
      </Stack>
    ),
  });

  return { id: 'credentials', label: 'Credentials', body: { kind: 'single', surface } };
}
