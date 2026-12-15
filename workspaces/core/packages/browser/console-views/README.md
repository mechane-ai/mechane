# @mechane/console-views

Presentation components for the Console. The application supplies records, navigation targets, and action callbacks. The
data package owns HTTP, streaming, and cache admission.

`src/managed/` contains the agent and session lists, setup forms, thread picker, transcript, composer, and status
indicators. `managedSessionSurface` accepts the current execution owner separately from the public session status.
`SessionTranscript` renders projected, ordered events with their thread and tool attribution. An approval control
requires a pending event ID and a decision callback. `SessionComposer` accepts the application’s draft and send state.

The agent and session pages use links for return navigation. Selecting a file opens its download and delete actions.
Selecting a deployment opens the schedule, controls, and run history. The application supplies each command and handles
its result.

The managed evidence list and detail view show captures for the selected session. The detail view takes the
authenticated media URL and playback state from its host. Session, environment, work, generation, and action IDs come
from the capture’s installed-worker origin. Older receipts without that origin show its absence.
