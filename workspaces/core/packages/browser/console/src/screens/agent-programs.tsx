import { mapReadState, readAfter } from '@mechane-ai/elements/feedback';
import { readingSurface } from '@mechane-ai/elements/layout';
import type { ConsoleData, ManagedAgent } from '@mechane/console-data';
import { ProgramRecord, programListSurface } from '@mechane/console-views';
import { MembershipRole } from '@mechane/protocol';
import type { ProgramDetail, ProgramList, ProgramRunList } from '@mechane/protocol';
import { useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { managedDestination } from '../managed-navigation.ts';
import { useProgramRead } from '../reads.ts';
import { pageRead } from '../resource.tsx';
import type { ConsoleLocation } from '../types.ts';
import type { AgentRoute } from './agent-page.tsx';
import { AgentPage } from './agent-page.tsx';

type ProgramsProps = AgentRoute & { readonly data: ConsoleData; readonly sessionHref: (session: string) => string };
type ProgramsRoute = ProgramsProps & { readonly location: ConsoleLocation };

export function AgentPrograms({ location, ...route }: ProgramsRoute): ReactNode {
  if (route.data.workspace.role !== MembershipRole.Owner) {
    return (
      <AgentPage
        {...route}
        section="programs"
        body={{
          kind: 'single',
          surface: readingSurface({ sections: [{ body: 'Only workspace owners can view programs.' }] }),
        }}
      />
    );
  }

  if (location.program === undefined) {
    return <ProgramDirectory {...route} />;
  }

  return (
    <ProgramInspection
      key={JSON.stringify([location.program, location.revision])}
      {...route}
      name={location.program}
      revision={location.revision}
    />
  );
}

function useProgramLink({ data, agentId, navigate }: ProgramsProps) {
  const router = useRouter();

  return function link({ program, revision }: Pick<ConsoleLocation, 'program' | 'revision'>) {
    const target = {
      workspace: data.workspace.id,
      agent: agentId,
      view: 'programs',
      ...(program === undefined ? {} : { program }),
      ...(revision === undefined ? {} : { revision }),
    } as const;

    return { href: router.buildLocation(managedDestination(target)).publicHref, onNavigate: () => navigate(target) };
  };
}

function ProgramDirectory(route: ProgramsProps): ReactNode {
  const { data, agentId } = route;
  const link = useProgramLink(route);
  const request = data.reads.programs({ agentId });
  const programs = useProgramRead({ data, request });
  const read = pageRead(programs, request.id);
  const list = mapReadState(read, (page: ProgramList) => page.programs);

  return (
    <AgentPage
      {...route}
      section="programs"
      initialContent={read}
      body={{
        kind: 'single',
        tools: [{ kind: 'note', label: 'Recently updated' }],
        surface: programListSurface({ read: list, link }),
      }}
    />
  );
}

type InspectionProps = ProgramsProps & { readonly name: string; readonly revision: string | undefined };

function ProgramInspection({ name, revision, ...route }: InspectionProps): ReactNode {
  const { data, agentId, agentRead } = route;
  const [tab, setTab] = useState<ComponentProps<typeof ProgramRecord>['tab']>('source');
  const link = useProgramLink(route);
  const back = link({});
  const request = data.reads.program({ agentId, name, revision });
  const program = useProgramRead({ data, request });
  const read = readAfter<ManagedAgent, ProgramDetail>(agentRead, () => pageRead(program, request.id));
  const history = data.reads.programRuns({ agentId, name });
  const runs = useProgramRead({ data, request: tab === 'runs' && read.data !== undefined ? history : undefined });
  const permissions = data.reads.programAccess({ agentId, name });
  const access = useProgramRead({
    data,
    request: tab === 'access' && read.data !== undefined ? permissions : undefined,
  });

  function source(revisionId: string) {
    const target = link({ program: name, revision: revisionId });

    return {
      href: target.href,
      onNavigate: () => {
        if (revisionId === revision) {
          setTab('source');
        } else {
          target.onNavigate();
        }
      },
    };
  }

  return (
    <ProgramRecord
      read={{ ...read, resourceKey: request.id }}
      back={{ label: 'Programs', href: back.href, onBack: back.onNavigate }}
      tab={tab}
      onSelect={setTab}
      link={source}
      access={pageRead(access, permissions.id)}
      sessionHref={route.sessionHref}
      onOpenSession={(session) => route.navigate({ workspace: data.workspace.id, agent: agentId, session })}
      runs={mapReadState(pageRead(runs, history.id), (page: ProgramRunList) => page.runs)}
    />
  );
}
