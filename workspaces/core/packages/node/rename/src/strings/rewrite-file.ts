import { contractLayout } from '@mechane/rule-shapes';
import { Effect, Option } from 'effect';
import { basename } from 'node:path';
import type { FileFailed } from '../errors.ts';
import { readText } from '../files/read-text.ts';
import { writeText } from '../files/write-text.ts';
import type { StringRename } from '../types.ts';
import { isApplied } from './is-applied.ts';
import { rewriteText } from './rewrite-text.ts';

/** A contract's file, whose text above its local adaptations a library pins, so only the adaptations change. */
const CONTRACT_FILE = 'CONTRACT.md';

/** A map's wire strings, and one file of the factory. */
type RewriteFileInput = { readonly renames: ReadonlyArray<StringRename>; readonly path: string };

/** A file of the factory, and its text. */
type RewriteRangeInput = { readonly path: string; readonly text: string };
type RewriteRange = { readonly start: number; readonly end: number };

/** Rewrites the wire strings that apply to one file, and writes it only when its text changes. */
export const rewriteFile = Effect.fn('rewriteFile')(function* ({
  renames,
  path,
}: RewriteFileInput): Effect.fn.Return<void, FileFailed> {
  const text = yield* readText({ path });
  const { start, end } = rewriteRange({ path, text });
  const applying = renames.filter((rename) => isApplied({ rename, path }));
  const body = rewriteText({ renames: applying, text: text.slice(start, end) });
  const rewritten = `${text.slice(0, start)}${body}${text.slice(end)}`;

  if (rewritten !== text) {
    yield* writeText({ path, text: rewritten });
  }
});

/** The offsets the rename pass may rewrite, before any independent native contract clauses. */
function rewriteRange({ path, text }: RewriteRangeInput): RewriteRange {
  if (basename(path) !== CONTRACT_FILE) {
    return { start: 0, end: text.length };
  }

  const layout = contractLayout({ text });

  if (Option.isNone(layout) || Option.isNone(layout.value.adaptationsStart)) {
    return { start: 0, end: 0 };
  }

  return { start: layout.value.adaptationsStart.value, end: layout.value.clauseStart };
}
