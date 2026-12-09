# Conversation and agent interfaces

Import the AI presentation parts from `@mechane-ai/elements/ai` and the package stylesheet from
`@mechane-ai/elements/styles.css`. These components render supplied records and commands. They do not import a model
SDK, start runs, store messages, or decide permissions. They use the same typography, borders, controls, and spacing as
the rest of Elements by Mechane.

## Conversations

`Conversation` owns scrolling through the UI SDK `scroll-area` primitive and its `stickToEnd` following. Compose `Root`,
`Viewport`, `Content`, and stable `Item` rows. Add `JumpToLatest` inside the root. Use `ConversationPlaceholder` and
`PromptInputPlaceholder` from `@mechane-ai/elements/ai` to reserve transcript and composer geometry during cold reads.
Give the viewport a descriptive label and each item a stable `messageId`. Key the root by conversation identity when
switching conversations. Mark the locally submitted user item with `shouldRevealOnAppend` to return to the live edge
when the user sends. Keep its ID through acknowledgement.

A height-constrained parent creates a scrolling transcript. Without that constraint, the content grows in ordinary
document flow. `initialPosition="start"` and `shouldFollow={false}` suit a historical page. Live conversations default
to the end and follow new content while the reader remains there. Scrolling up stops following, and reaching the end or
the jump action follows again. A conversation opened at the start or a saved offset stays in reading mode until the
reader reaches the end. Prepending older rows preserves the reader's position. The jump action returns focus to the
viewport. Updates and streamed text do not move focus. An agent reads each `Message` as a `message` component with its
author, kind and text.

Pass `isStreaming` to `Content` while a reply is incomplete. The transcript announces added records and waits for a busy
region to settle. It does not announce each text mutation. `Message` presents an author, metadata, content, attachments,
and actions. Render message text with `Markdown` from `/content/markdown`; use `MessageAttachment` for supplied file
records. Both attachments and sources use the content module's safe destination policy.

`Message` takes a `reactions` slot for a `MessageReactions` row: toggle chips with an emoji name, a formatted count and
the viewer's pressed state, and an add control that opens a menu of the emoji the application supplies. Reactions stay
visible where `actions` appear on hover. The application owns counts, who reacted, permission and failed writes.

Use `Message variant="chat"` for a compact conversation with end-aligned user messages and accessible authorship. The
assistant message reserves one control row while its waiting indicator gives way to a tool or text. Keeping that space
on the message itself preserves the viewport even when a browser measures between child replacements. `ReplyIndicator`
delays a supplied status label and gives it two short shimmer sweeps. Reduced motion keeps the label still. The
application chooses when delivery or generation is waiting and removes the indicator on real output. Pass `isStreaming`
only to the active Markdown message. Newly received prose fades briefly; completed renderers stay stable while later
messages grow. The AI Chat catalog includes a tool reply, an interrupted send, retry and Stop.

## Prompt composition

`PromptInput` receives `value`, `onValueChange`, and `onSubmit`. The application owns the draft, request identifier,
submission result, and retry policy. The component never clears text. A failed or uncertain request can therefore retain
both the draft and the application's original request identity. Drafts use a sensitive field. UI SDK's agent bridge
requires human authorization for Send and Stop.

Newline is the default Enter behavior. `enterBehavior="submit"` submits through the native form and its validation;
Shift+Enter adds a line. Command or Control with Enter submits in either mode, and the Send tooltip names the shortcut.
Composition input and held Enter do not submit. Pending blocks submission while retaining editing and keyboard focus for
the next draft. Explicitly disabled input retains normal disabled semantics.

Pass `history` with earlier prompts, oldest first. Arrow Up on the first line brings back the previous prompt, and Arrow
Down on the last line returns toward the draft, as a terminal does. The component asks for each change through
`onValueChange`, which receives the UI SDK change details after the text.

Use `isCompact` for a composer pinned below a conversation. Without additional controls or attachments it uses one
action row and grows with its text up to a bounded height. The default suits a larger standalone prompt.

Supplying `onStop` shows Stop in place of Send. Enter cannot submit while Stop is visible. Pending, disabled, and
`isSubmitDisabled` also gate programmatic form submission. Model controls, suggestions, attachments, and context
capacity compose through the `controls` and `attachments` slots. Applications supply their availability and actions.

## Activity and sources

`Approval` accepts an identified pending request with approve and deny callbacks. Its `busy` state disables duplicate
decisions. A settled approval requires the application's acknowledged outcome and exposes no decision callbacks. UI
SDK's agent bridge requires human authorization for each decision. Clicking a button dispatches the request and the
application supplies its settled status.

`Sources` renders supplied source records in their supplied order. `InlineCitation` opens the same record in the shared
popover. It supports keyboard and touch and links to the real supplied destination. Source provenance and visibility
remain application decisions.

Use `Collapsible.Trigger variant="inline"` to keep a tool summary and its disclosure arrow together. Use the shared
`Trace` for recorded steps, `Collapsible` for supplied summaries, and content viewers for recorded input and output. A
supplied explanation is not evidence of a model's hidden reasoning. A recorded command is not a live terminal. Context
capacity uses `Meter` with `null` for unknown usage and an explicit display label.

## Recipe coverage

The catalog covers the current [shadcn AI Elements](https://ui.shadcn.com/docs/ai-elements) patterns through a small set
of behavior owners. A recipe composes supported parts rather than introducing another execution state machine.

| Reference pattern | Mechane composition                                                     | Catalog example                               |
| ----------------- | ----------------------------------------------------------------------- | --------------------------------------------- |
| Chat              | Conversation, Message, Markdown, PromptInput                            | AI / Conversation / Chat                      |
| Message           | Author, metadata, content, attachment and action slots                  | AI / Conversation / Message parts             |
| Prompt input      | Controlled native form with send or stop                                | AI / Prompt input / Composer, Stop and draft  |
| Model selector    | Controlled searchable Combobox                                          | AI / Prompt input / Composer                  |
| Suggestion        | Buttons that update the application draft                               | AI / Prompt input / Composer                  |
| Tool              | Trace with JsonViewer (`allowRawToggle`), CodeBlock and recorded output | AI / Activity recipes / Tool                  |
| Reasoning         | Disclosure containing a supplied summary                                | AI / Activity recipes / Supplied summary      |
| Chain of thought  | Ordered recorded steps, without invented reasoning                      | AI / Activity recipes / Supplied summary      |
| Plan              | Planned steps with supplied progress                                    | AI / Activity recipes / Plan and queue        |
| Task              | Recorded execution steps                                                | AI / Activity recipes / Plan and queue        |
| Queue             | Pending or cancelled follow-ups                                         | AI / Activity recipes / Plan and queue        |
| Subagent          | A supplied child run and nested steps                                   | AI / Activity recipes / Subagent              |
| Confirmation      | Identified Approval with acknowledged outcome                           | AI / Activity recipes / Confirmation          |
| Context           | Meter and Popover, with unknown distinct from zero                      | AI / Prompt input / Composer, Unknown context |
| Sources           | Ordered supplied source records                                         | AI / Sources / Citations                      |
| Inline citation   | Keyboard and touch source preview                                       | AI / Sources / Citations                      |
| Checkpoint        | Marker and application restore/fork commands                            | AI / Activity recipes / Checkpoint            |
| File tree         | Controlled FileTree and selected CodeBlock                              | AI / Workspace / Files                        |
| Terminal          | Recorded command, exit status and LogViewer                             | AI / Activity recipes / Recorded output       |
| Stack trace       | Supplied error and navigable frames                                     | AI / Activity recipes / Recorded output       |
| Test results      | Summary and recorded checks with output                                 | AI / Activity recipes / Test results          |

Stories use synthetic records and explicit local interactions. They make no external requests. Voice capture, workflow
editing, shell transport, and executable previews are outside this module. The
[public entry](https://github.com/mechane-ai/elements/blob/main/packages/ai/src/index.ts) and adjacent prop types define
the supported API.
