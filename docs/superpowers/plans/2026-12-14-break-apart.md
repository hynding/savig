# Break Apart and Distribute to Layers: plan (roadmap 16, PR 8/12)

Spec: `specs/2026-12-14-break-apart-design.md`.

1. `@savig/interaction` `textMeasure.ts`: `TextCharMeasurer` / `TextOutliner` registries,
   `estimateCharStarts`, `charStarts`, `textOutlineKey`.
2. `@savig/interaction` `breakApart.ts`: `breakApart` (group, instance, text letters, letter
   outline) and `distributeToLayers`, with stacking and id remapping.
3. `@savig/core/node` `textMetrics.ts`: resvg char starts and outlines, `pathDToRings`,
   `installNodeTextMetrics`. Core `breakApart` / `distributeToLayers` (fail loud). Render-parity
   tests: an instance, a group, start / middle / animated text, letters to outlines and a
   distributed rotated group render the same before and after.
4. Store actions + labels; registry commands (Mod+B, Mod+Shift+D); `CommandHost.breakApart`.
5. React: `text/textOutline.ts` (DOM char starts registered in App, SVG-image + trace outlines,
   `breakApartWithOutlines` host).
6. MCP `break_apart`, `distribute_to_layers` (registers the resvg metrics at load).
7. E2E `e2e/break-apart.spec.ts`: letters cover the original box, a letter outlines, undo;
   distributing a group frees its children.
