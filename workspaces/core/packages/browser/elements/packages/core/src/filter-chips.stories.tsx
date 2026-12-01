import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { chartToneColors } from '../../foundations/src/chart-tones.ts';
import { FilterChips } from './filter-chips.tsx';
import type { FilterChipOption } from './filter-chips.tsx';
import { Stack } from './surfaces.tsx';
import { Muted } from './text.tsx';

const meta = {
  title: 'Controls/FilterChips',
  component: FilterChips,
  parameters: {
    docs: {
      description: {
        component:
          'Supported. FilterChips presents a crisp single-select toggle-chip bar for filtering categories or facets. Chips support optional square color swatches and muted item counts. Clicking the active chip toggles back to null, or an optional All chip resets the filter explicitly.',
      },
    },
  },
} satisfies Meta;

export default meta;
type Story = StoryObj;

const spanCategories: ReadonlyArray<FilterChipOption> = [
  { id: 'model', label: 'Model', color: chartToneColors.series1, count: 4 },
  { id: 'tool', label: 'Tool', color: chartToneColors.series2, count: 9 },
  { id: 'http', label: 'External API', color: chartToneColors.series3, count: 3 },
  { id: 'worker', label: 'Worker', color: chartToneColors.series4, count: 2 },
  { id: 'judge', label: 'Judge', color: chartToneColors.series5, count: 1 },
];

const statusOptions: ReadonlyArray<FilterChipOption> = [
  { id: 'active', label: 'Active' },
  { id: 'pending', label: 'Pending' },
  { id: 'failed', label: 'Failed' },
];

function FilterChipsDemo({
  options,
  allLabel,
}: {
  readonly options: ReadonlyArray<FilterChipOption>;
  readonly allLabel?: string | undefined;
}): ReactNode {
  const [value, setValue] = useState<string | null>(null);

  return (
    <Stack isCompact>
      <FilterChips
        label="Filter by category"
        options={options}
        value={value}
        onValueChange={setValue}
        allLabel={allLabel}
      />
      <Muted>{value === null ? 'Showing all items.' : `Filtered to "${value}".`}</Muted>
    </Stack>
  );
}

export const Recommended: Story = { render: () => <FilterChipsDemo options={spanCategories} allLabel="All" /> };

export const ToggleWithoutAllChip: Story = { render: () => <FilterChipsDemo options={statusOptions} /> };
