---
id: code-conditional-expressions
kind: function
owner: mechane
governs:
  - "**/*.ts"
---

# Code conditional expressions

Choose values with statements, lookups, pattern matching, or named functions, and markup with extracted components, not conditional operators, complementary pairs, or immediately invoked functions, within a declared logical-operator maximum.

### Rules

Never write a conditional operator expression, such as `isReady ? total : 0` or `total if is_ready else 0`, whether it is nested or not and whether it spans one line or several.
Choose a value with an `if` statement, a lookup table keyed by a closed set of values, a `switch` or `match` statement, or a function that names the choice, such as `Math.min`.
Fill a lookup table only with values or functions, never with calls that run when the table is built.
A null-coalescing default, such as `name ?? 'anonymous'`, is not a conditional operator and is allowed.
Do not imitate a conditional operator with logical operators, such as `isReady && total || 0`.
In a language without a conditional operator, an `if` or `match` expression whose branches are braced blocks is allowed.

Choose between branches of markup in a component whose `if` statements, or `switch` cases for a closed set, each return one branch, extracted from any larger markup.
Never write sibling children on a condition and its negation, such as `{isPaid && <Receipt />}` beside `{!isPaid && <PaymentForm />}`.
Show one piece of markup or nothing with one `&&` child where it is rendered, such as `{isPaid && <Receipt />}`.
Give a component a visibility prop, such as `isVisible`, only when it stays mounted while hidden to keep its elements' state, such as scroll position, or to animate out.
That component hides itself with styles while it stays mounted.
Never return nothing from a component when a boolean prop alone, or its negation, decides it, such as `if (!isVisible) { return null; }`.

Never compute a value with an immediately invoked function, a function expression called where it is written, such as `const shippingDays = (() => { ... })()`.
A value that needs statements comes from a named function called by name, such as `const shippingDays = chooseShippingDays({ order })`.
When that function chooses the value, it only chooses and returns it.
A function written to replace an immediately invoked function is an independent operation under `code-module-structure-and-control-flow`, even when it has one caller.
A callback passed to an array method, a memoizing hook, or any other call is not an immediately invoked function, even when that call runs it at once.

Declare a maximum number of logical operators in one expression, counting `&&`, `||`, and `??`, or words such as `and` and `or`, together.
Count every logical operator nested inside a chain of logical operators with that chain, so `!(isPaid && isShipped) && isOpen` and `name ?? alias ?? 'anonymous'` each hold two.
A call's callee and arguments, an object literal's values, a `function` expression's body, and a named markup element's attributes and children start their own count.
An arrow function's body, a `new` expression's arguments, an array element, a template placeholder, and a markup fragment's children count with the chain around them.
Split a longer expression into named booleans, guard clauses, or a named predicate, never a call that only restarts the count, like `Boolean(isOpen && isShipped) && isPaid && isReady`.

Configure the repository's lint to reject the conditional operator, an immediately invoked function, and an expression over the logical-operator maximum, wherever the lint supports each rule.
Configure it also to reject sibling children on a condition and its negation, and a component that returns nothing when a boolean prop alone decides it.
Where the repository's lint can load a file in this contract's `assets/` folder, load it from the repository's own lint configuration, which may override the file's maximum.

Violation: `const text = typeof content === 'string' ? content : content.map((part) => readText({ part })).join('\n')` puts a call chain in one branch of a conditional operator.
Violation: `{isPaid && <Receipt />}` beside `{!isPaid && <PaymentForm />}` chooses between two branches of markup with sibling children on a condition and its negation.
Violation: `function ShippingBanner({ isVisible, carrier }: ShippingBannerProps)` declares the framework's node type and starts with `if (!isVisible) { return null; }`, so the component decides whether its caller shows it.
Violation: `const shippingDays = (() => { ... })()` holds `if (order.isRush) { return RUSH_DAYS; }`, a blank line, and `return STANDARD_DAYS;`, so it computes a value with an immediately invoked function.
Violation: `if (order.isPaid && order.isShipped && order.isOpen && !order.isRefunded)` holds three logical operators against a declared maximum of two.
Allowed: `if (typeof content === 'string') { return content; }`, a blank line, and `return content.map((part) => readText({ part })).join('\n');` make each branch its own statement.
Allowed: `function InvoiceAction({ isPaid }: InvoiceActionProps)` holds `if (isPaid) { return <Receipt />; }`, a blank line, and `return <PaymentForm />;`, and the invoice's markup renders `<InvoiceAction isPaid={invoice.isPaid} />`.
Allowed: a caller writes `{isVisible && <ShippingBanner carrier={carrier} />}`, and a document preview that keeps its scroll position while hidden takes `isVisible` and hides itself with styles.
Allowed: `const shippingDays = chooseShippingDays({ order })` calls a named function that only chooses and returns the shipping days.
Allowed: `const isDeliverable = order.isPaid && order.isShipped` and `if (isDeliverable && order.isOpen && !order.isRefunded)` each hold at most two logical operators.

### Checks

Where the lint supports each rule, run it from the repository root to confirm it rejects each form that this contract configures it to reject.
Search the change for conditional operator expressions and for `&&` followed by `||` in one expression.
For each value a change chooses by condition, is the choice made by a statement, a lookup, a `switch` or `match`, a named function, or a null-coalescing default?
For each change to the lint configuration, does it keep the logical-operator maximum at its declared value?
For each expression a change adds that the lint does not count, such as in a language without the rule, does it stay within the declared maximum?
For each call a change wraps around part of a condition, does the call do more than restart the logical-operator count?
Is each markup choice in a change one `&&` child, a branch an extracted component returns, or a component mounted while hidden to keep element state or animate out?

### Local adaptations

`mise -C workspaces/core run lint` runs oxlint with `no-ternary`.
ast-grep `logical-conditional` rejects an `||` or `??` whose left operand is an `&&`, which the `logicalOperators` maximum alone allows.

`logicalOperators` is the most logical operators one expression holds, counted as this contract counts them.
The owned `logical-operators` check of `mise -C workspaces/core run checks` rejects an expression that holds more.
Its fix binds part of the expression to a named boolean or a guard clause.
It also reports a `Boolean(…)` call whose argument is a logical chain inside another chain, the one way to restart the count that needs no judgment.
Review holds any other call that only restarts the count, as this contract's check asks.

Deviation (SC-01, the accepted code standard in contract 111): a typed const's IIFE of guards, `const` bindings and one final return chooses a value, and ast-grep `iife-form` rejects every other IIFE.
This replaces "Never compute a value with an immediately invoked function, a function expression called where it is written".
It replaces "A value that needs statements comes from a named function called by name" too, and the immediately invoked function in the lint sentence.
It also replaces "A function written to replace an immediately invoked function is an independent operation under `code-module-structure-and-control-flow`, even when it has one caller", and the IIFE Violation.
SC-01 still moves a choice into a named function in a `case` or `Match` arm, when two functions make the same choice, and past `functionLines`.

Deviation (§5.2): the lint loads neither file this contract ships under `assets/`.
The oxlint file needs `eslint-plugin-sonarjs` through `jsPlugins`, which the standard declines, and the ast-grep rules reject SC-01's IIFE.
This replaces "Where the repository's lint can load a file in this contract's `assets/` folder, load it from the repository's own lint configuration, which may override the file's maximum".

The native SDK role in contract 111 permits optional chaining and nullish defaults for values whose declared type
includes absence. This replaces the Effect Option-only form in that role; it does not turn failures into defaults.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

Values: `logicalOperators` 2.
- ast-grep `logical-conditional` (EF-21): enforced

<!-- End of the generated block. -->

## A multi-branch decision is expressed through explicit branches. {#explicit-branches}

Derived from this contract’s Rules and Local adaptations.
