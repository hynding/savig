# Plan: timers, links, looks and Code Snippets (roadmap 20, 3/15)

Spec: `specs/2026-12-17-interactive-movie-clips-design.md` (slice 3).

1. Types: `timer` event, six actions, `ObjectOverride` look fields.
2. Session: timers on the wall clock (`pollTimers` from `tickTo`, `animating`), `openUrl` with
   `isSafeScriptUrl`, rotation / scale with a kept pivot, `setFill` with `isSafeScriptColor`.
3. Runtime `overrideTransformPrefix`, `applyFillOverride`, `restoreFillOverrides`; both override
   passes; player `openUrl`; preview loop ticks; preview restores fills.
4. Behaviors section args and the timer-name field; sanitizer; validate codes; FORMAT 13.17.0.
5. ui-core `codeSnippets.ts`, command `view.codeSnippets`, React `CodeSnippetsDialog`.
6. Tests: session, frame helpers, snippets, validate, sanitizer; e2e `code-snippets.spec.ts`.
