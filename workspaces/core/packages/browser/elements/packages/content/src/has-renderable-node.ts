import type { ReactNode } from 'react';

export function hasRenderableNode(node: ReactNode): boolean {
  return node !== undefined && node !== null && typeof node !== 'boolean';
}
