# Plan: drag and drop (roadmap 20, 2/15)

Spec: `specs/2026-12-17-interactive-movie-clips-design.md` (slice 2).

1. Types: `drop` pointer event, `startDrag` / `stopDrag` actions.
2. SavigScript: comma token, `hitTest('a', 'b')`, `mouseX` / `mouseY`.
3. Session: pointer state, drag state, `pointerMove`, `dragging`, `endDrag` + `drop`, release rule.
4. `runtime/pointer.ts`: stage space, client point mapping, drawn bounds; runtime + preview wiring.
5. Behaviors section, sanitizer, validate (built-ins, two-id object refs), FORMAT 13.16.0.
6. E2E `drag-and-drop.spec.ts`: preview and published page.
