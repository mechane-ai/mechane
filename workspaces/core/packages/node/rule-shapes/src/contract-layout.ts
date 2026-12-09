import { Option } from 'effect';

/** The heading that starts a contract's local adaptations. */
export const ADAPTATIONS_HEADING = '### Local adaptations';

/** The own-line comments that enclose the generated enforcement block. */
export const ContractBlock = {
  Start: '<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->',
  End: '<!-- End of the generated block. -->',
} as const;

const FRONTMATTER = /^---[ \t]*\r?\n(?:[^\n]*\n)*?---[ \t]*(?:\r?\n|$)/u;
const CLAUSE_HEADING = /^##[ \t]+\S/u;
const FENCE_OPEN = /^ {0,3}(?<marker>`{3,}|~{3,})/u;

type ContractLayoutInput = { readonly text: string };

type BlockMarker = { readonly marker: (typeof ContractBlock)[keyof typeof ContractBlock]; readonly offset: number };

type ContractLayout = {
  readonly adaptationsStart: Option.Option<number>;
  readonly blockMarkers: ReadonlyArray<BlockMarker>;
  readonly clauseStart: Option.Option<number>;
};

/** Locates boundaries in the prose before the first native Tenet clause, outside frontmatter and fenced examples. */
export function contractLayout({ text }: ContractLayoutInput): ContractLayout {
  const frontmatter = FRONTMATTER.exec(text)?.[0];

  if (frontmatter === undefined) {
    return { adaptationsStart: Option.none(), blockMarkers: [], clauseStart: Option.none() };
  }

  const body = text.slice(frontmatter.length);
  const blockMarkers: Array<BlockMarker> = [];
  let adaptationsStart = Option.none<number>();
  let fence = '';

  for (const { 0: line, index } of body.matchAll(/[^\n]*(?:\n|$)/gu)) {
    if (fence.length > 0) {
      const trimmed = line.trim();

      if (trimmed.startsWith(fence) && trimmed === fence.charAt(0).repeat(trimmed.length)) {
        fence = '';
      }

      continue;
    }

    const offset = frontmatter.length + index;

    if (CLAUSE_HEADING.test(line)) {
      return { adaptationsStart, blockMarkers, clauseStart: Option.some(offset) };
    }

    const heading = line.trimEnd();

    if (Option.isNone(adaptationsStart) && heading === ADAPTATIONS_HEADING) {
      adaptationsStart = Option.some(offset);
    }

    if (heading === ContractBlock.Start || heading === ContractBlock.End) {
      blockMarkers.push({ marker: heading, offset });
    }

    fence = FENCE_OPEN.exec(line)?.groups?.['marker'] ?? '';
  }

  return { adaptationsStart, blockMarkers, clauseStart: Option.none() };
}
