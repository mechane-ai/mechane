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
import { useEffect, useRef, useState } from 'react';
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
  const [selected, select] = useState(location.provider ?? null);
  const command = useManagedCommand({
    onError: (message) => toast.error({ title: 'Could not update connection', description: message }),
  });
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
          <Stack isCompact>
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
                  <Stack isCompact>
                    {items.length > 1 && (
                      <SelectControl
                        label="Provider"
                        placeholder="Choose a provider"
                        items={items.map((item) => ({ value: item.id, label: item.label }))}
                        value={current.id}
                        disabled={command.pending !== undefined}
                        onValueChange={select}
                      />
                    )}
                    <Provider key={JSON.stringify(current)} data={data} connection={current} command={command} />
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

type ProviderProps = ConnectionProps & { readonly command: ReturnType<typeof useManagedCommand> };

function Provider({ data, connection, command }: ProviderProps): ReactNode {
  const { id, label, status, resource, scopes, allowedTools, tools } = connection;
  const [selected, select] = useState<ReadonlyArray<string>>([]);
  const isPending = command.pending !== undefined;
  const [first, ...rest] = selected;

  function disconnect(): void {
    command.run(
      'disconnect',
      () => data.mcp.disconnect(id),
      ({ revoked }) => {
        if (revoked) {
          toast.success({ title: `Disconnected from ${label}` });
        } else {
          toast.warning({
            title: 'Disconnected from mechane',
            description: `Revocation unconfirmed. Remove access in ${label} settings.`,
          });
        }
      },
    );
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
      <Stack isCompact>
        <Details
          items={[
            { label: 'Status', value: statusLabels[status] },
            { label: 'Resource', value: resource || 'Unavailable' },
            { label: 'Requested scopes', value: scopes.join(', ') || 'None specified' },
            { label: 'Approved tools', value: allowedTools.join(', ') || 'None' },
          ]}
        />
        {status === 'connected' && (
          <Muted>mechane can’t verify your provider account. Disconnect first to change accounts or tools.</Muted>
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
              disabled={first === undefined}
              isPending={command.pending === 'authorize'}
              pendingLabel="Connecting…"
              onClick={authorize}
            >
              Connect
            </Button>
          )}
          {status !== 'available' && (
            <Button isPending={command.pending === 'disconnect'} pendingLabel="Disconnecting…" onClick={disconnect}>
              Disconnect
            </Button>
          )}
        </Row>
        {status === 'connected' && !isPending && <LiveRead data={data} connection={connection} />}
      </Stack>
    </SettingsSection>
  );
}

function LiveRead({ data, connection }: ConnectionProps): ReactNode {
  const [tool, select] = useState<string | null>(null);
  const approved = connection.allowedTools.filter((name) => connection.tools.includes(name));

  useEffect(() => {
    function clear(): void {
      select(null);
    }

    document.addEventListener('visibilitychange', clear);
    globalThis.addEventListener('pagehide', clear);

    return () => {
      document.removeEventListener('visibilitychange', clear);
      globalThis.removeEventListener('pagehide', clear);
    };
  }, []);

  return (
    <SettingsSection title="Live read">
      <Stack isCompact>
        <Muted>
          The provider receives your arguments. mechane doesn’t save your arguments or the result. Hiding this tab
          clears both.
        </Muted>
        <SelectControl
          label="Approved tool"
          placeholder="Choose an approved tool"
          value={tool}
          items={approved.map((name) => ({ value: name, label: name }))}
          onValueChange={select}
        />
        {tool !== null && approved.includes(tool) && (
          <ToolRead key={tool} data={data} id={connection.id} tool={tool} onClear={() => select(null)} />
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
  const request = useRef<AbortController | undefined>(undefined);
  const command = useManagedCommand({
    onError: () => {
      edit('{}');
      void Promise.allSettled([data.refresh(data.reads.mcpConnections())]);
    },
  });
  const isPending = command.pending !== undefined;

  useEffect(() => () => request.current?.abort(), []);

  function read(): void {
    const input = decodeArguments(draft);

    if (Result.isFailure(input)) {
      setInvalid(true);

      return;
    }

    show(undefined);
    command.run(
      'read',
      () => {
        request.current = new AbortController();

        return data.mcp.read(id, tool, input.success, request.current.signal);
      },
      ({ text }) => show(text),
    );
  }

  return (
    <Stack isCompact>
      <Field.Root isSensitive>
        <Field.Label>Arguments (JSON object)</Field.Label>
        <Textarea
          isCompact
          rows={3}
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
        <Button variant="solid" onClick={read} isPending={isPending} pendingLabel="Reading…">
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
