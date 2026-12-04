import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../../../core/src/index.ts';
import { Menu } from '../../../overlays/src/index.ts';
import { streamWindowSpan } from './stream-viewport.ts';
import type { StreamWindowPreset } from './stream-viewport.ts';

const presets = [
  { value: 'hours', label: 'Hours' },
  { value: 'days', label: 'Days' },
  { value: 'weeks', label: 'Weeks' },
] as const;

export function StreamZoomControls({
  span,
  onSpan,
  onFit,
  onLatest,
  isCompact,
}: {
  readonly span: number;
  readonly isCompact: boolean;
  readonly onSpan: (span: number) => void;
  readonly onFit: () => void;
  readonly onLatest: (() => void) | undefined;
}): ReactNode {
  const label = span <= streamWindowSpan('hours') ? 'Hours' : span <= streamWindowSpan('days') ? 'Days' : 'Weeks';
  const selected = presets.find((preset) => streamWindowSpan(preset.value) === span);

  return (
    <>
      {!isCompact && onLatest !== undefined && (
        <Button variant="ghost" onClick={onLatest}>
          Latest
        </Button>
      )}
      <Menu.Root>
        <Menu.Trigger render={<Button variant="ghost" aria-label="Timeline zoom" title="Timeline zoom" />}>
          {label}
          <ChevronDown size={14} aria-hidden />
        </Menu.Trigger>
        <Menu.Popup align="end">
          <Menu.RadioGroup<StreamWindowPreset | ''>
            value={selected?.value ?? ''}
            onValueChange={(value) => {
              if (value !== '') {
                onSpan(streamWindowSpan(value));
              }
            }}
          >
            {presets.map((preset) => (
              <Menu.RadioItem key={preset.value} value={preset.value}>
                {preset.label}
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
          <Menu.Separator />
          {isCompact && onLatest !== undefined && <Menu.Item onSelect={onLatest}>Latest</Menu.Item>}
          <Menu.Item onSelect={onFit}>Fit results</Menu.Item>
        </Menu.Popup>
      </Menu.Root>
    </>
  );
}
