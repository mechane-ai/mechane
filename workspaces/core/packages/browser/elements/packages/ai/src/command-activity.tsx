import * as stylex from '@stylexjs/stylex';
import { Terminal } from 'lucide-react';
import type { ReactNode } from 'react';
import { Collapsible } from '../../core/src/index.ts';
import { colors, spacing, typography } from '../../foundations/src/tokens.stylex.ts';
import { CommandDetails } from './command-details.tsx';
import type { CommandDetailsProps } from './command-details.tsx';

export type CommandStatus = 'pending' | 'running' | 'complete' | 'failed' | 'stopped' | 'unknown';

export type CommandActivityProps = Omit<CommandDetailsProps, 'isRunning'> & {
  readonly status: CommandStatus;
  /** Optional right-aligned duration readout shown on the collapsed header row, e.g. `"1.5s"` or `"556ms"`. */
  readonly duration?: string | undefined;
  /** Optional right-aligned metadata beside `duration`, e.g. `"↑ 20.9K ↓ 372"`. */
  readonly meta?: string | undefined;
};

const styles = stylex.create({
  triggerFull: { paddingBlock: 0, gap: spacing.xs, color: colors.muted, fontWeight: typography.regularWeight },
  summary: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: spacing.sm,
    minWidth: 0,
    color: colors.muted,
    fontWeight: typography.regularWeight,
  },
  summaryGrow: { display: 'flex', flex: '1 1 auto' },
  command: {
    fontFamily: typography.monoFamily,
    fontSize: typography.captionSize,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'pre',
  },
  icon: { flexShrink: 0 },
  status: { flexShrink: 0, fontSize: typography.captionSize, color: colors.muted },
  trailing: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: spacing.sm,
    marginInlineStart: 'auto',
    flexShrink: 0,
    fontSize: typography.captionSize,
    fontVariantNumeric: 'tabular-nums',
    color: colors.muted,
    whiteSpace: 'nowrap',
  },
  meta: { color: colors.muted },
  duration: { color: colors.muted },
});

const statusLabels: Record<CommandStatus, string> = {
  pending: 'Preparing',
  running: 'Running',
  complete: '',
  failed: 'Failed',
  stopped: 'Stopped',
  unknown: 'Outcome unknown',
};

const activeStatuses: ReadonlySet<CommandStatus> = new Set(['pending', 'running']);

export function CommandActivity({ status, duration, meta, ...details }: CommandActivityProps): ReactNode {
  const firstLine = details.command?.trim().split(/\r\n|\n|\r/u)[0];
  const label = firstLine === undefined || firstLine.length === 0 ? 'Command' : firstLine;
  const hasMeta = meta !== undefined && meta.length > 0;
  const hasDuration = duration !== undefined && duration.length > 0;
  const hasTrailing = hasMeta || hasDuration;

  const trailing = hasTrailing ? (
    <span {...stylex.props(styles.trailing)}>
      {hasMeta && <span {...stylex.props(styles.meta)}>{meta}</span>}
      {hasDuration && <span {...stylex.props(styles.duration)}>{duration}</span>}
    </span>
  ) : null;

  const summary = (
    <span {...stylex.props(styles.summary, hasTrailing && styles.summaryGrow)}>
      <Terminal size={14} aria-hidden {...stylex.props(styles.icon)} />
      <span {...stylex.props(styles.command)}>{label}</span>
      {statusLabels[status].length > 0 && <span {...stylex.props(styles.status)}>{statusLabels[status]}</span>}
      {trailing}
    </span>
  );

  return (
    <Collapsible.Root defaultOpen={false}>
      {hasTrailing ? (
        <Collapsible.Trigger {...stylex.props(styles.triggerFull)}>{summary}</Collapsible.Trigger>
      ) : (
        <Collapsible.Trigger variant="inline">{summary}</Collapsible.Trigger>
      )}
      <Collapsible.Panel>
        <CommandDetails {...details} isRunning={activeStatuses.has(status)} />
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
