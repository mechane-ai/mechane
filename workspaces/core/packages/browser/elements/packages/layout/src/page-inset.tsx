import * as stylex from '@stylexjs/stylex';
import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { pageGeometry } from '../../foundations/src/tokens.stylex.ts';

const InsidePageInset = createContext(false);

const styles = stylex.create({
  content: {
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    gap: pageGeometry.sectionGap,
    minWidth: 0,
    padding: pageGeometry.inset,
  },
  nested: { padding: 0 },
});

export type PageInsetProps = { readonly children: ReactNode };

export function PageInset({ children }: PageInsetProps): ReactNode {
  const isNested = useContext(InsidePageInset);

  return (
    <InsidePageInset value={true}>
      <div {...stylex.props(styles.content, isNested && styles.nested)}>{children}</div>
    </InsidePageInset>
  );
}
