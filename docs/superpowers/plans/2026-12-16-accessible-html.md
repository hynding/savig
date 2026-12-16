# Plan: accessible published HTML (roadmap 19, 13/17)

1. engine: `ObjectAccessibility`, `SceneObject.a11y`, publish `description` / `reducedMotion`;
   `a11y.ts` (`accessibleTargets`, `isClickable`, `cleanAccessibility`, `unnamedButtons`).
2. services: `sanitizeA11y`, sanitizePublish fields, migration 13.13.0 + FORMAT_VERSION (and the
   format strings in tests); buildBundle passes `reducedMotion`, `label`, `description`, focus CSS.
3. runtime: `a11y.ts` `applyAccessibility`, keyboard activation, reduced motion; build:runtime.
4. editor: store `setAccessibility` (a11ySlice), ui-core `accessibilityVM`, Inspector
   `AccessibilitySection`, Export HTML dialog fields.
5. agents: core `a11y.ts`, DSL `a11y`, describe, validate `unnamed-button`, MCP
   `set_accessibility` + publish fields; build:schema.
6. Tests: runtime, buildBundle, sanitize, core, mcp, store; e2e `accessible-html.spec.ts`.
