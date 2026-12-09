import { ADOPTED, AST_GREP_DEFAULTS } from '@mechane/rule-shapes';
import type { ContractEnforcement } from '@mechane/rule-shapes';

/** Catalog review compares each public component with its source guidance. */
export const uiComponentUsageGuidance = {
  values: {},
  rules: [
    {
      ...AST_GREP_DEFAULTS,
      ...ADOPTED,
      name: 'ui-page-surface-nesting',
      standard: '074',
      violation: [
        "import { UnsafePageInset, UnsafePageSection } from '@mechane-ai/elements/unsafe'; const page = <UnsafePageInset reason='custom'><UnsafePageSection reason='custom' title='Rows'>{rows}</UnsafePageSection></UnsafePageInset>;",
        "import { ReadingColumn as Column } from '@mechane-ai/elements/layout'; import { CollectionPage as Records } from '@mechane-ai/elements/collections'; const page = <Column><Records {...query} /></Column>;",
        "import { ReadingColumn, RecordPage } from '@mechane-ai/elements/layout'; const page = <ReadingColumn><RecordPage.View backLabel='Runs' backHref='/runs' title='Run 1' body={{ kind: 'single', content }} /></ReadingColumn>;",
        "import { UnsafePageInset, UnsafeRecordPage } from '@mechane-ai/elements/unsafe'; const page = <UnsafePageInset reason='custom'><UnsafeRecordPage.Layout reason='custom' backLabel='Runs' backHref='/runs'>{body}</UnsafeRecordPage.Layout></UnsafePageInset>;",
        "import * as Layout from '@mechane-ai/elements/layout'; const page = <Layout.ReadingColumn><Layout.WorkspacePage title='Overview' body={body} /></Layout.ReadingColumn>;",
        "import * as Unsafe from '@mechane-ai/elements/unsafe'; import { CollectionSection } from '@mechane-ai/elements/collections'; const page = <Unsafe.UnsafePageInset reason='custom'><CollectionSection {...section} /></Unsafe.UnsafePageInset>;",
      ],
      allowed: [
        "import { UnsafePageInset, UnsafePageSection } from '@mechane-ai/elements/unsafe'; const page = <UnsafePageSection reason='custom' title='Profile'><UnsafePageInset reason='custom'>{form}</UnsafePageInset></UnsafePageSection>;",
        "import { WorkspacePage } from '@mechane-ai/elements/layout'; const page = <WorkspacePage title='Profile' body={{ kind: 'single', bleed: 'reading', surface: form }} />;",
        "import { ReadingColumn } from '@mechane-ai/elements/layout'; import { DataTable } from '@mechane-ai/elements/collections'; const article = <ReadingColumn>{prose}<DataTable {...reference} /></ReadingColumn>;",
        "import { UnsafePageInset } from './local'; import { UnsafePageLayout } from '@mechane-ai/elements/unsafe'; const fixture = <UnsafePageInset reason='test'><UnsafePageLayout reason='test' {...args} /></UnsafePageInset>;",
        "import { UnsafePageInset, UnsafePageSection as Band } from '@mechane-ai/elements/unsafe'; import { UnsafePageSection } from './local'; const inset = <UnsafePageInset reason='custom'><UnsafePageSection /></UnsafePageInset>;",
      ],
    },
    {
      ...AST_GREP_DEFAULTS,
      ...ADOPTED,
      name: 'ui-chart-caption-role',
      standard: '074',
      violation: [
        "import { SectionHeading } from '../../core/src/index.ts';",
        "import { SectionHeading as Caption } from '../../core/src/index.ts';",
        'const caption = <Core.SectionHeading title={title} />;',
      ],
      allowed: [
        "import { ChartHeading } from './chart-heading.tsx';",
        'const caption = <ChartHeading title={title} actions={actions} />;',
        'const caption = <Core.Subheading>{title}</Core.Subheading>;',
      ],
    },
  ],
} as const satisfies ContractEnforcement;
