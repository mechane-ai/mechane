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
        "import { PageInset, PageSection } from '@mechane-ai/elements/layout'; const page = <PageInset><PageSection title='Rows'>{rows}</PageSection></PageInset>;",
        "import { ReadingColumn as Column } from '@mechane-ai/elements/layout'; import { CollectionPage as Records } from '@mechane-ai/elements/kits/research'; const page = <Column><Records {...query} /></Column>;",
        "import * as Layout from '@mechane-ai/elements/layout'; const page = <Layout.PageInset><Layout.Workbench>{rows}</Layout.Workbench></Layout.PageInset>;",
      ],
      allowed: [
        "import { PageInset, PageSection } from '@mechane-ai/elements/layout'; const page = <PageSection title='Profile'><PageInset>{form}</PageInset></PageSection>;",
        "import { ReadingColumn } from '@mechane-ai/elements/layout'; import { DataTable } from '@mechane-ai/elements/collections'; const article = <ReadingColumn>{prose}<DataTable {...reference} /></ReadingColumn>;",
        "import { PageInset } from './local'; import { PageLayout } from '@mechane-ai/elements/layout'; const fixture = <PageInset><PageLayout {...args} /></PageInset>;",
        "import { PageInset, PageSection as Band } from '@mechane-ai/elements/layout'; import { PageSection } from './local'; const inset = <PageInset><PageSection /></PageInset>;",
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
