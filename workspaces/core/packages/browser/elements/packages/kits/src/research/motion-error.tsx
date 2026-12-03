import type { ReactNode } from 'react';
import { FigureInvalid } from '../../../charts/src/plot/index.ts';

export function invalidMotion(reason: string): never {
  throw new Error(reason);
}

export function InvalidTick({
  title,
  locale,
  first,
  last,
}: {
  readonly title: string;
  readonly locale: string;
  readonly first: number;
  readonly last: number;
}): ReactNode {
  return (
    <FigureInvalid title={title} locale={locale} message={`Choose an integer tick from ${first} through ${last}.`} />
  );
}
