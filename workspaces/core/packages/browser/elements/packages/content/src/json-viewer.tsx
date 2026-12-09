import * as stylex from '@stylexjs/stylex';
import * as SdkCollapsible from '@ui-sdk/react/collapsible';
import { ChevronDown } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, CopyValue } from '../../core/src/index.ts';
import { conditions } from '../../foundations/src/constants.stylex.ts';
import {
  colors,
  controls,
  motion,
  radii,
  spacing,
  syntaxColors,
  typography,
} from '../../foundations/src/tokens.stylex.ts';
import { useScrollTabIndex } from '../../foundations/src/use-scroll-tab-index.ts';
import { viewerStyles } from './viewer-styles.ts';
import { Viewer } from './viewer.tsx';

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | ReadonlyArray<JsonValue>
  | { readonly [key: string]: JsonValue };

export type JsonViewerProps = {
  readonly value: JsonValue;
  readonly label: string;
  readonly title?: string | undefined;
  readonly variant?: 'default' | 'embedded' | undefined;
  readonly defaultExpandedDepth?: number | undefined;
  readonly maxDepth?: number | undefined;
  readonly maxEntries?: number | undefined;
  readonly maxHeight?: number | 'none' | undefined;
  readonly allowRawToggle?: boolean | undefined;
  readonly defaultView?: 'tree' | 'code' | undefined;
};

type JsonEntryProps = {
  readonly value: JsonValue;
  readonly name: string;
  readonly path: string;
  readonly depth: number;
  readonly expandedDepth: number;
  readonly maxDepth: number;
  readonly maxEntries: number;
};

type ExpansionState = { readonly mode: 'default' | 'all' | 'none'; readonly generation: number };

const styles = stylex.create({
  body: {
    paddingBlock: spacing.sm,
    paddingInline: spacing.md,
    overflow: 'auto',
    fontFamily: typography.monoFamily,
    fontSize: typography.captionSize,
    lineHeight: typography.multilineLineHeight,
  },
  boundedHeight: (maxHeight: number) => ({ maxHeight }),
  code: {
    fontFamily: typography.monoFamily,
    fontSize: typography.captionSize,
    lineHeight: typography.multilineLineHeight,
  },
  viewToggle: { display: 'inline-flex', alignItems: 'center', gap: spacing.xxs },
  rawCode: { margin: 0, whiteSpace: 'pre' },
  entry: {
    minWidth: 0,
    minHeight: typography.sectionLineHeight,
    lineHeight: typography.multilineLineHeight,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
  },
  trigger: {
    'display': 'inline-flex',
    'alignItems': 'center',
    'gap': spacing.xs,
    'maxWidth': '100%',
    'minHeight': { default: typography.sectionLineHeight, [conditions.coarsePointer]: controls.coarseTarget },
    'paddingBlock': 0,
    'paddingInline': 0,
    'borderWidth': 0,
    'borderRadius': radii.sm,
    'backgroundColor': {
      'default': 'transparent',
      ':hover:not([data-disabled])': { default: null, [conditions.hoverPointer]: colors.canvas },
      ':active:not([data-disabled])': colors.canvas,
    },
    'fontFamily': typography.monoFamily,
    'fontSize': typography.captionSize,
    'lineHeight': typography.multilineLineHeight,
    'fontWeight': typography.regularWeight,
    'color': colors.ink,
    'textAlign': 'start',
    'overflowWrap': 'anywhere',
    'cursor': 'pointer',
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineStyle: 'solid',
      outlineColor: colors.focus,
      outlineOffset: 2,
    },
  },
  chevron: {
    flexShrink: 0,
    width: 12,
    height: 12,
    color: colors.muted,
    transform: { default: 'rotate(-90deg)', [stylex.when.ancestor('[aria-expanded="true"]')]: 'rotate(0deg)' },
    transitionProperty: 'transform',
    transitionDuration: { default: motion.duration, [conditions.reducedMotion]: '0ms' },
    transitionTimingFunction: motion.easing,
  },
  panel: { paddingBottom: 0, overflowWrap: 'anywhere' },
  children: {
    paddingInlineStart: spacing.md,
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: colors.line,
    marginInlineStart: spacing.xs,
  },
  key: { color: syntaxColors.type },
  string: { color: syntaxColors.string },
  number: { color: syntaxColors.number },
  keyword: { color: syntaxColors.keyword },
  punctuation: { color: colors.muted },
  truncated: { color: colors.muted, fontFamily: typography.fontFamily },
});

const STRING_PREVIEW_CHARACTERS = 500;

function hasNestedContainers(value: JsonValue, maxDepth: number, maxEntries: number): boolean {
  if (value === null || typeof value !== 'object' || maxDepth <= 1) {
    return false;
  }

  return Object.values(value)
    .slice(0, maxEntries)
    .some((entry) => entry !== null && typeof entry === 'object');
}

function primitiveStyle(value: null | boolean | number | string): stylex.StyleXStyles {
  if (typeof value === 'string') {
    return styles.string;
  }

  if (typeof value === 'number') {
    return styles.number;
  }

  return styles.keyword;
}

function JsonEntry({ value, name, path, depth, expandedDepth, maxDepth, maxEntries }: JsonEntryProps): ReactNode {
  if (value === null || typeof value !== 'object') {
    const text = JSON.stringify(value);
    const isTruncated = text.length > STRING_PREVIEW_CHARACTERS;

    return (
      <div {...stylex.props(styles.entry)}>
        <span {...stylex.props(styles.key)}>{name}</span>
        <span {...stylex.props(styles.punctuation)}>: </span>
        <span {...stylex.props(primitiveStyle(value))}>{text.slice(0, STRING_PREVIEW_CHARACTERS)}</span>
        {isTruncated && <span {...stylex.props(styles.truncated)}>… (value truncated)</span>}
      </div>
    );
  }

  const entries = Object.entries(value);
  const summary = Array.isArray(value) ? `${entries.length} items` : `${entries.length} fields`;
  const brackets = Array.isArray(value) ? '[]' : '{}';

  if (depth >= maxDepth) {
    return (
      <div {...stylex.props(styles.entry)}>
        <span {...stylex.props(styles.key)}>{name}</span>
        <span {...stylex.props(styles.punctuation)}>: </span>
        <span {...stylex.props(styles.truncated)}>{summary} · depth limit</span>
      </div>
    );
  }

  return (
    <SdkCollapsible.Collapsible defaultOpen={depth < expandedDepth} {...stylex.props(styles.entry)}>
      <SdkCollapsible.CollapsibleTrigger {...stylex.props(styles.trigger, stylex.defaultMarker())}>
        <ChevronDown aria-hidden {...stylex.props(styles.chevron)} />
        <span {...stylex.props(styles.code)}>
          <span {...stylex.props(styles.key)}>{name}</span>
          <span {...stylex.props(styles.punctuation)}>: {brackets} </span>
          <span {...stylex.props(styles.truncated)}>{summary}</span>
        </span>
      </SdkCollapsible.CollapsibleTrigger>
      <SdkCollapsible.CollapsiblePanel {...stylex.props(styles.panel)}>
        <div {...stylex.props(styles.children, styles.code)}>
          {entries.slice(0, maxEntries).map(([key, entry]) => {
            const entryPath = `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`;

            return (
              <JsonEntry
                key={entryPath}
                name={JSON.stringify(key)}
                path={entryPath}
                value={entry}
                depth={depth + 1}
                expandedDepth={expandedDepth}
                maxDepth={maxDepth}
                maxEntries={maxEntries}
              />
            );
          })}
          {entries.length > maxEntries && (
            <div {...stylex.props(styles.truncated)}>
              {entries.length - maxEntries} more entries · copy to inspect the complete value
            </div>
          )}
        </div>
      </SdkCollapsible.CollapsiblePanel>
    </SdkCollapsible.Collapsible>
  );
}

export function JsonViewer({
  value,
  label,
  title,
  variant = 'default',
  defaultExpandedDepth = 1,
  maxDepth = 6,
  maxEntries = 50,
  maxHeight = 400,
  allowRawToggle = false,
  defaultView = 'tree',
}: JsonViewerProps): ReactNode {
  const scroll = useScrollTabIndex<HTMLDivElement>();
  const copyValue = useCallback(() => JSON.stringify(value, null, 2), [value]);
  const [view, setView] = useState<'tree' | 'code'>(defaultView);
  const [expansion, setExpansion] = useState<ExpansionState>({ mode: 'default', generation: 0 });
  const boundedMaxDepth = Math.max(1, maxDepth);
  const boundedMaxEntries = Math.max(1, maxEntries);
  const isEmbedded = variant === 'embedded';
  const heading = title ?? label;
  const canToggleAll = hasNestedContainers(value, boundedMaxDepth, boundedMaxEntries);
  const formattedJson = useMemo(() => (view === 'code' ? JSON.stringify(value, null, 2) : null), [value, view]);

  const expandedDepth =
    expansion.mode === 'all' ? boundedMaxDepth : expansion.mode === 'none' ? 0 : Math.max(0, defaultExpandedDepth);

  return (
    <Viewer kind="json" aria-label={label} {...stylex.props(viewerStyles.root, isEmbedded && viewerStyles.embedded)}>
      <div {...stylex.props(viewerStyles.header, isEmbedded && viewerStyles.embeddedHeader)}>
        <span {...stylex.props(viewerStyles.label)}>{heading}</span>
        <div {...stylex.props(viewerStyles.actions)}>
          {allowRawToggle && (
            <div role="group" aria-label={`${label} view`} {...stylex.props(styles.viewToggle)}>
              <Button
                type="button"
                variant={view === 'tree' ? 'outline' : 'ghost'}
                density="compact"
                aria-pressed={view === 'tree'}
                onClick={() => setView('tree')}
              >
                Tree
              </Button>
              <Button
                type="button"
                variant={view === 'code' ? 'outline' : 'ghost'}
                density="compact"
                aria-pressed={view === 'code'}
                onClick={() => setView('code')}
              >
                JSON
              </Button>
            </div>
          )}
          {view === 'tree' && canToggleAll && (
            <>
              <Button
                type="button"
                variant="ghost"
                density="compact"
                onClick={() => setExpansion((current) => ({ mode: 'all', generation: current.generation + 1 }))}
              >
                Expand all
              </Button>
              <Button
                type="button"
                variant="ghost"
                density="compact"
                onClick={() => setExpansion((current) => ({ mode: 'none', generation: current.generation + 1 }))}
              >
                Collapse all
              </Button>
            </>
          )}
          <CopyValue label={label} value={copyValue} display={isEmbedded ? 'icon' : 'value'}>
            Copy JSON
          </CopyValue>
        </div>
      </div>
      <div
        ref={scroll.ref}
        role="region"
        aria-label={view === 'code' ? `${label} JSON` : `${label} fields`}
        tabIndex={scroll.tabIndex}
        {...stylex.props(
          viewerStyles.scrollRegion,
          styles.body,
          typeof maxHeight === 'number' && styles.boundedHeight(maxHeight),
        )}
      >
        {view === 'code' ? (
          <pre {...stylex.props(styles.code, styles.rawCode)}>{formattedJson}</pre>
        ) : (
          <JsonEntry
            key={`${expansion.generation}:${expandedDepth}`}
            name={title ?? 'root'}
            path=""
            value={value}
            depth={0}
            expandedDepth={expandedDepth}
            maxDepth={boundedMaxDepth}
            maxEntries={boundedMaxEntries}
          />
        )}
      </div>
    </Viewer>
  );
}
