import { createContext, useContext } from 'react';

export const TabBarActionsContext = createContext<HTMLElement | null>(null);

export function useTabBarActionsSlot(): HTMLElement | null {
  return useContext(TabBarActionsContext);
}
