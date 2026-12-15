import { Button, Muted, Row, Stack } from '@mechane-ai/elements';
import { Details, DetailsPlaceholder } from '@mechane-ai/elements/collections';
import { toast } from '@mechane-ai/elements/feedback';
import {
  Checkbox,
  Field,
  Fieldset,
  FormStatus,
  SelectControl,
  SettingsSection,
  Textarea,
} from '@mechane-ai/elements/forms';
import { WorkspacePage } from '@mechane-ai/elements/layout';
import type { ConsoleData } from '@mechane/console-data';
import { useNavigate } from '@tanstack/react-router';
import { Result, Schema } from 'effect';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useManagedCommand } from '../managed-command.ts';
import { useMcpConnections } from '../reads.ts';
import { ResourceView } from '../resource.tsx';
import type { ConsoleLocation } from '../types.ts';

type Connection = NonNullable<ReturnType<ConsoleData['mcp']['list']>>['connections'][number];
type ConnectionProps = { readonly data: ConsoleData; readonly connection: Connection };

const decodeArguments = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)));
const statusLabels = {
  available: 'Not connected',
  connected: 'Connected',
  unavailable: 'Configuration unavailable. You can still disconnect.',
};

export function PersonalConnections({
  data,
  location,
}: {
  readonly data: ConsoleData;
  readonly location: ConsoleLocation;
}): ReactNode {
  const connections = useMcpConnections(data);
  const [selected, select] = useState(location.provider);
  const navigate = useNavigate();
  const providers = connections.kind === 'ready' ? connections.value.connections : undefined;
  const { authorization, provider } = location;

  useEffect(() => {
    if (authorization === undefined || providers === undefined) {
      return;
    }

    const target = providers.find((item) => item.id === provider);

    if (authorization === 'success' && target?.status === 'connected') {
      toast.success({ title: `${target.label} connected` });
    } else {
      toast.error({ title: 'Could not confirm authorization', description: 'Review the connection and try again.' });
    }

    void navigate({ to: '/', replace: true, search: { view: 'connections', workspace: data.workspace.id } });
  }, [authorization, provider, providers, navigate, data.workspace.id]);

  return (
    <WorkspacePage
      title="Personal connections"
      body={{
        kind: 'single',
        bleed: 'reading',
        surface: (
          <Stack>
            <Muted>
              Only you can use these connections in {data.workspace.name}. Live reads stay out of agent conversations
              and workspace history.
            </Muted>
            <ResourceView state={connections} placeholder={<DetailsPlaceholder rows={4} label="Loading connections" />}>
              {({ connections: items }) => {
                const current = items.find((item) => item.id === selected) ?? items[0];

                if (current === undefined) {
                  return <Muted>No personal connections are configured.</Muted>;
                }

                return (
                  <Stack>
                    {items.length > 1 && (
                      <SelectControl
                        label="Provider"
                        placeholder="Choose a provider"
                        items={items.map((item) => ({ value: item.id, label: item.label }))}
                        value={current.id}
                        onValueChange={(value) => select(value ?? undefined)}
                      />
                    )}
                    <Provider key={JSON.stringify(current)} data={data} connection={current} />
                  </Stack>
                );
              }}
            </ResourceView>
          </Stack>
        ),
      }}
    />
  );
}

function Provider({ data, connection }: ConnectionProps): ReactNode {
  const { id, label, status, resource, scopes, allowedTools, tools } = connection;
  const [selected, select] = useState<ReadonlyArray<string>>([]);
  const [isDisconnected, setDisconnected] = useState(false);
  const command = useManagedCommand();
  const isPending = command.pending !== undefined;
  const [first, ...rest] = selected;

  function disconnect(): void {
    command.run(
      'disconnect',
      () => data.mcp.disconnect(id),
      ({ revoked }) => {
        setDisconnected(true);

        if (revoked) {
          toast.success({ title: 'Disconnected' });
        } else {
          toast.warning({
            title: 'Disconnected from mechane',
            description: 'Provider revocation was not confirmed. Remove access in your provider settings.',
          });
        }
      },
    );
  }

  if (isDisconnected) {
    return <Muted>Disconnected. Refresh to check available connections.</Muted>;
  }

  function authorize(): void {
    if (first === undefined) {
      return;
    }

    command.run(
      'authorize',
      () => data.mcp.authorize(id, [first, ...rest]),
      ({ authorizationUrl }) => {
        const destination = URL.parse(authorizationUrl);

        if (
          destination !== null &&
          destination.protocol === 'https:' &&
          !destination.username &&
          !destination.password
        ) {
          globalThis.location.assign(destination.href);
        } else {
          toast.error({ title: 'The provider authorization address is invalid.' });
        }
      },
    );
  }

  return (
    <SettingsSection title={label}>
      <Stack>
        <Details
          items={[
            { label: 'Status', value: statusLabels[status] },
            { label: 'Resource', value: resource || 'Unavailable' },
            { label: 'Requested scopes', value: scopes.join(', ') || 'None specified' },
            { label: 'Approved tools', value: allowedTools.join(', ') || 'None' },
          ]}
        />
        {status === 'connected' && (
          <Muted>
            Provider account identity is unverified. Disconnect before reconnecting to change accounts or tools.
          </Muted>
        )}
        {status === 'available' && (
          <Fieldset.Root>
            <Fieldset.Legend>Read-only tools to authorize</Fieldset.Legend>
            {tools.map((tool) => (
              <Field.Root key={tool} disabled={isPending}>
                <Field.Label>
                  <Row>
                    <Checkbox.Root
                      checked={selected.includes(tool)}
                      disabled={isPending}
                      onCheckedChange={(checked) =>
                        select(checked ? [...selected, tool] : selected.filter((name) => name !== tool))
                      }
                    >
                      <Checkbox.Indicator />
                    </Checkbox.Root>
                    {tool}
                  </Row>
                </Field.Label>
              </Field.Root>
            ))}
          </Fieldset.Root>
        )}
        <Row>
          {status === 'available' && (
            <Button
              variant="solid"
              disabled={isPending || first === undefined}
              isPending={command.pending === 'authorize'}
              pendingLabel="Connecting…"
              onClick={authorize}
            >
              Connect
            </Button>
          )}
          {status !== 'available' && (
            <Button
              disabled={isPending}
              isPending={command.pending === 'disconnect'}
              pendingLabel="Disconnecting…"
              onClick={disconnect}
            >
              Disconnect
            </Button>
          )}
        </Row>
        {command.error !== undefined && <FormStatus status="error" message={command.error} />}
        {status === 'connected' && !isPending && <LiveRead data={data} connection={connection} />}
      </Stack>
    </SettingsSection>
  );
}

function LiveRead({ data, connection }: ConnectionProps): ReactNode {
  const [tool, select] = useState<string>();
  const approved = connection.allowedTools.filter((name) => connection.tools.includes(name));

  useEffect(() => {
    function clear(): void {
      select(undefined);
    }

    document.addEventListener('visibilitychange', clear);
    globalThis.addEventListener('pagehide', clear);

    return () => {
      clear();
      document.removeEventListener('visibilitychange', clear);
      globalThis.removeEventListener('pagehide', clear);
    };
  }, []);

  return (
    <SettingsSection title="Live read">
      <Stack>
        <Muted>
          The provider receives your arguments. mechane does not save the arguments or result. Switching tabs clears
          both.
        </Muted>
        <SelectControl
          label="Approved tool"
          placeholder="Choose an approved tool"
          value={tool ?? null}
          items={approved.map((name) => ({ value: name, label: name }))}
          onValueChange={(value) => select(value ?? undefined)}
        />
        {tool !== undefined && approved.includes(tool) && (
          <ToolRead key={tool} data={data} id={connection.id} tool={tool} onClear={() => select(undefined)} />
        )}
      </Stack>
    </SettingsSection>
  );
}

type ToolReadProps = {
  readonly data: ConsoleData;
  readonly id: string;
  readonly tool: string;
  readonly onClear: () => void;
};

function ToolRead({ data, id, tool, onClear }: ToolReadProps): ReactNode {
  const [draft, edit] = useState('{}');
  const [output, show] = useState<string>();
  const [isInvalid, setInvalid] = useState(false);
  const [lifetime] = useState(() => new AbortController());
  const command = useManagedCommand({
    onError: () => {
      edit('{}');
      void Promise.allSettled([data.refresh(data.reads.mcpConnections())]);
    },
  });
  const isPending = command.pending !== undefined;

  useEffect(() => () => lifetime.abort(), [lifetime]);

  function read(): void {
    const input = decodeArguments(draft);

    if (Result.isFailure(input)) {
      setInvalid(true);

      return;
    }

    show(undefined);
    command.run(
      'read',
      () => data.mcp.read(id, tool, input.success, lifetime.signal),
      ({ text }) => show(text),
    );
  }

  return (
    <Stack>
      <Field.Root isSensitive>
        <Field.Label>Arguments (JSON object)</Field.Label>
        <Textarea
          isSensitive
          autoComplete="off"
          spellCheck={false}
          value={draft}
          disabled={isPending}
          onValueChange={(value) => {
            edit(value);
            setInvalid(false);
            show(undefined);
          }}
        />
      </Field.Root>
      {isInvalid && <FormStatus status="error" message="Enter a JSON object. For a tool without arguments, use {}." />}
      <Row>
        <Button onClick={read} isPending={isPending} pendingLabel="Reading…">
          Run read
        </Button>
        <Button onClick={onClear}>Clear</Button>
      </Row>
      {command.error !== undefined && (
        <FormStatus
          status="error"
          message="The read failed. Check your connection and arguments. Reconnect if access has expired."
        />
      )}
      {output === '' && <Muted>The provider returned no text.</Muted>}
      {output !== undefined && output !== '' && (
        <Field.Root isSensitive>
          <Field.Label>Provider response</Field.Label>
          <Textarea isSensitive autoComplete="off" spellCheck={false} readOnly value={output} rows={10} />
        </Field.Root>
      )}
    </Stack>
  );
}
