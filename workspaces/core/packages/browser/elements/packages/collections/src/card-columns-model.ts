import type { ReactNode } from 'react';

/** What a card shows. The application maps its own record onto this shape. */
export type CardSummary = {
  /** The card's name, which also names its move control. */
  readonly title: string;
  /** Makes the title a link to the record. Leave it out when the title is plain text. */
  readonly href?: string | undefined;
  /** An owner avatar or another small mark before the title. */
  readonly leading?: ReactNode;
  /** A `Badge` or `Status` for the record's state. */
  readonly status?: ReactNode;
  /** Quiet supporting text such as an owner name or a `Timestamp`. */
  readonly meta?: ReactNode;
  /** The record's own buttons or links, drawn in a row at the foot of the card. */
  readonly actions?: ReactNode;
  /** The column ids this card may move to. Left out offers every other column; an empty list offers none. */
  readonly moveTargets?: ReadonlyArray<string> | undefined;
};

/** One named column with its records in the order to show them. */
export type CardColumn<Item> = {
  readonly id: string;
  readonly title: string;
  readonly items: ReadonlyArray<Item>;
  /** Replaces the shared empty text for this column. */
  readonly empty?: string | undefined;
};

/** The request to move a card. Elements changes nothing: the application moves the record and supplies new columns. */
export type CardMoveDetails<Item> = { readonly item: Item; readonly fromColumnId: string; readonly toColumnId: string };

/** Whether the supplied columns are current. A pending or failed read never shows a false empty column. */
export type CardColumnsStatus = 'ready' | 'pending' | 'failed';

export type CardColumnsLabels = {
  /** Starts each card's move control name, followed by the card title. */
  readonly moveCard: string;
  /** Names the list of destination columns in a card's move menu. */
  readonly moveTo: string;
  readonly empty: string;
  readonly loading: string;
  readonly failed: string;
};

export const defaultLabels = {
  moveCard: 'Move',
  moveTo: 'Move to',
  empty: 'No cards',
  loading: 'Loading',
  failed: 'Could not load',
} as const satisfies CardColumnsLabels;
