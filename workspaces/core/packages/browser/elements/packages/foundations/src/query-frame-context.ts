import { createContext } from 'react';

/**
 * Shared context indicating whether a table sits inside a framed collection query. Overlays reset this to `undefined`
 * so tables rendered inside dialogs or popovers are not affected by an ancestor page collection frame.
 */
export const QueryFrameContext = createContext<boolean | undefined>(undefined);
