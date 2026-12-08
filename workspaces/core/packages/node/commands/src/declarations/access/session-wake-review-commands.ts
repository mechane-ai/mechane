import { ReviewClientDecision } from '@mechane/protocol';
import { ManagedSessionId, renamedWireStruct, RoutineId } from '@mechane/records';
import { Schema } from 'effect';
import { CommandShape, FlagKind } from '../../constants.ts';
import type { CommandDeclaration } from '../../types.ts';

const sessionArgument = { name: 'session-id', summary: 'the managed session assigned to this review client' } as const;
const requestArgument = { name: 'request-id', summary: 'the exact wake authorization request to review' } as const;

const reviewFileFlag = {
  kind: FlagKind.Text,
  summary: 'private review profile file (defaults to the session profile)',
} as const;

const reviewFields = {
  sessionId: ManagedSessionId,
  requestId: RoutineId,
  reviewFile: Schema.OptionFromOptionalKey(Schema.NonEmptyString),
} as const;

const ReviewDecision = Schema.Enum(ReviewClientDecision);

const reviewRenames = { sessionId: 'session-id', requestId: 'request-id', reviewFile: 'review-file' } as const;

export const SESSION_WAKE_REVIEW_COMMANDS = {
  'session wake-review-pair': {
    summary: 'pair this chat host with one managed session through browser approval',
    shape: CommandShape.Document,
    operations: ['listWorkspaces', 'startReviewClientPair', 'pollReviewClientPair'],
    arguments: [sessionArgument],
    flags: { 'review-file': reviewFileFlag },
    input: renamedWireStruct({
      fields: { sessionId: ManagedSessionId, reviewFile: reviewFields.reviewFile },
      renames: { sessionId: 'session-id', reviewFile: 'review-file' },
    }),
  },
  'session wake-review': {
    summary: 'read the exact wake request using the paired review profile',
    shape: CommandShape.Document,
    operations: ['getReviewClientRequest'],
    arguments: [sessionArgument, requestArgument],
    flags: { 'review-file': reviewFileFlag },
    input: renamedWireStruct({ fields: reviewFields, renames: reviewRenames }),
  },
  'session wake-decide': {
    summary: 'relay the owner’s explicit chat choice for the wake request using its review handle on stdin',
    shape: CommandShape.Document,
    operations: ['decideReviewClientRequest'],
    arguments: [sessionArgument, requestArgument],
    flags: {
      'review-file': reviewFileFlag,
      'decision': { kind: FlagKind.Text, summary: 'the owner’s choice (approve or deny)' },
    },
    input: renamedWireStruct({ fields: { ...reviewFields, decision: ReviewDecision }, renames: reviewRenames }),
  },
} as const satisfies Readonly<Record<string, CommandDeclaration>>;
