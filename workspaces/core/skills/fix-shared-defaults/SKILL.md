---
name: fix-shared-defaults
description:
  Investigate a recurring mistake, choose a design across consumers, and correct the shared default and contributor
  guidance.
---

# Fix a recurring mistake

1. Reproduce the reported behavior through a real caller. Try the shortest documented use of the shared primitive. Trace
   the default, example or instruction that led a reasonable contributor there. Check other callers for the same
   workaround.
2. Aim for the global maximum. Given today's feature set and the requested change, what would we build from scratch?
   Identify who would own each decision in that design and the smallest coherent set of changes that gets there. Change
   the API, remove options, or reorganize packages when that yields a better design across consumers.
3. Treat backwards compatibility as a requirement only when explicitly requested. Move maintained callers to the chosen
   design together and remove obsolete paths. For a change to stored data, account for actual records, permissions and
   active writers through the repository's cutover process.
4. Make the ordinary call express the intended behavior. Name a semantic slot for a recurring role such as a workspace
   selector. Make an exceptional inset or reading width visible in the component name. Use a discriminated type when
   modes require different inputs. Remove flags that ask callers to reconstruct those rules and check a legitimate
   exception alongside the default.
5. Find the example, recipe or skill another agent would follow to reintroduce the defect. Correct it with the code. Put
   the observable invariant in the owning contract. Use a focused check that would fail on the old behavior, or record
   the concrete review action when a human must judge the result.
6. Follow the correction into the original consumer. Record which package version it resolved and which example a
   developer would find for the original task. Exercise that example through the consumer's normal entry point. If the
   failure recurs, locate the first divergence between published API, installed guidance and actual composition.

For example, when several apps add or cancel the same spacing, render a section with a table and a form using the
library defaults. Compare the outer edges and the text positions separately. Move the shared geometry to its owner and
remove the compensating wrappers in the apps.
