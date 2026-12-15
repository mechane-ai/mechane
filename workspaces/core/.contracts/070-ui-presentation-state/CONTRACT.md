---
id: ui-presentation-state
kind: machine
owner: mechane
governs:
  - "packages/browser/console-views/src/**"
  - "packages/browser/console/src/screens/**"
  - "packages/browser/console/src/workspace.tsx"
---

# UI presentation state

Hold only ephemeral interaction state and unsaved drafts in presentation; receive application-owned state as inputs.

### Rules

Hold only ephemeral interaction state in presentation components: disclosure, unsaved drafts, focus, hover, and in-progress gestures.
Receive server data, persisted preferences, shareable view state, and any selection the application acts on as input values with change callbacks.
Derive displayed values from current input values, and keep a separate local value only for a distinct interaction state, such as a held selection, never as a copy of a supplied record.
Give each value one owner at a time; a component that can either hold a value or receive it as an input must not keep a second copy of a received value.

Render supplied collections in the supplied order.
Do not filter, sort, paginate, fetch, or mutate supplied records inside a component.
Report sorting, filtering, pagination, and search changes through callbacks, and let the application compute the resulting records.

Keep unsaved edits in a draft separate from the saved data, and show the saved data when no draft exists.
Keep an unedited form showing refreshed saved data, and never overwrite an edited draft when saved data refreshes.
Submit a draft only from an explicit save action or a declared autosave trigger; selection, focus, and hover never submit one.
Keep the draft when a save fails or is rejected, and clear it only after the save succeeds.
While a save is pending, disable conflicting edits or clear only the submitted part of the draft, so later edits survive.
Reset the draft when the record it edits changes, and never let a late save result clear or fill the draft of another record.

### Checks

Review each piece of local state in changed components: is it disclosure, draft, focus, or other ephemeral interaction state that the application never needs?
Change a supplied value from outside the component and confirm it shows the new value without a stale local copy.
Trigger sorting, filtering, and pagination, and confirm the callbacks change the application's query rather than reorder records inside the component.
Refresh saved data during an edit, fail a save, and switch records while a save is pending, and confirm the draft survives the first two and never appears on the other record.

### Local adaptations

Generic components and `console-views` render supplied records. Application screens own resource queries, shareable
selection, and save operations. The rules about drafts also apply to the application component that owns an editor.

The upstream clause "Do not filter, sort, paginate, fetch, or mutate supplied records inside a component." applies
to presentation components. Application owners may process their complete input domain before passing records to a view.
Selection controls may match their options. A DataTable explicitly supplied the complete authorized collection in local query mode may match its rows. Applications own remote filtering before pagination and pass the resulting page to the controlled table.

Contract 113 owns the API page boundary, session/workspace invalidation, and revision-conflict semantics.
Check draft behavior through create/edit screens, including refreshes, rejected saves, and a record switch during a save.

`SelectControl` composes one controlled choice from supplied labeled string values. Keep its supplied value when
options change, including a value absent from the latest options; opening or focusing cannot choose a replacement.
Use explicit `readOnly` to omit the change callback. The application owns permission filtering and any policy that
changes an unavailable selection. Inspect the unselected and read-only select stories, then replace their options
without changing the value and confirm no selection callback occurs.

Date and month pickers keep edits local until Apply. Their range callbacks accept complete intervals; partial inline
calendar selection never commits a query. Cancel, Escape and outside dismissal discard the draft, while a declared
preset commits its supplied complete interval. Reopening starts from the current supplied value. Set
`isClearable={false}` for a required period whose consumer cannot apply an empty value.
Review `forms/src/dates/calendar.stories.tsx`: select only a range start, cancel or press Escape, reopen, then apply a
complete interval. Confirm that only Apply or a preset changes the committed readout, and that focus returns to the trigger.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

No rule of the registry decides this contract; review does.

<!-- End of the generated block. -->

## A presentation component holds only ephemeral interaction state. {#ephemeral-state}

Derived from this contract’s Rules and Local adaptations.

## An application owns retained shared data and committed route state. {#retained-state}

Derived from this contract’s Rules and Local adaptations.
