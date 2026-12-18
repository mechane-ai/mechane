import { Schema } from 'effect';
import type { FileDigest } from '../types.ts';

export const CatalogSummary = Schema.Struct({
  count: Schema.Int.check(Schema.isGreaterThan(0)),
  guarantees: Schema.Array(Schema.NonEmptyString),
});

export type CatalogSummary = typeof CatalogSummary.Type;

type Tool = FileDigest & { readonly version: string };
export type QualificationTools = { readonly node: Tool; readonly celld?: Tool };
export type CandidateLog = { readonly name: string; readonly contents: string };

export type CandidateChecks = {
  readonly logs: ReadonlyArray<CandidateLog>;
  readonly catalog: CatalogSummary;
  readonly coverage: 'package' | 'full';
  readonly guestImage: string;
  readonly cli: string;
  readonly tools: QualificationTools;
};
