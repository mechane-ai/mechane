import type { StatusSpec } from '@mechane-ai/elements/layout';

export function sessionStatus({
  status,
  stopReason,
  isExecuting,
  queuePosition,
}: {
  readonly status: string;
  readonly isExecuting?: boolean;
  readonly queuePosition?: number | undefined;
  readonly stopReason?: string | null | undefined;
}): StatusSpec {
  if (isExecuting === true) {
    return { label: 'Working now', tone: 'positive' };
  }

  if (queuePosition !== undefined && queuePosition > 0) {
    return { label: `Queued (#${queuePosition})`, tone: 'neutral' };
  }

  switch (status) {
    case 'running':
      return { label: 'Running', tone: 'neutral' };
    case 'rescheduling':
      return { label: 'Rescheduling', tone: 'warning' };
    case 'terminated':
      return { label: 'Ended', tone: 'neutral' };
    case 'idle':
      switch (stopReason ?? '') {
        case 'requires_action':
          return { label: 'Needs action', tone: 'warning' };
        case 'budget_reached':
          return { label: 'Budget reached', tone: 'warning' };
        case 'refusal':
          return { label: 'Refused', tone: 'warning' };
        case 'retries_exhausted':
          return { label: 'Retries exhausted', tone: 'negative' };
        default:
          return { label: 'Idle', tone: 'neutral' };
      }
    default:
      return { label: status, tone: 'neutral' };
  }
}
