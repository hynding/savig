# Plan: .fla import for agents (roadmap 18, 18/18)

Spec: `specs/2026-12-16-fla-import-design.md` (Agents).

1. services `xfl/animateSymbol.ts`: `importAnimate`, `importAnimateAsSymbol`, free "fla-" prefix.
2. core `animate.ts` (`openAnimate`, `importAnimateInto`) and core/node `animate.ts`
   (`readAnimateSource`, `isAnimatePath`, `animateName`).
3. CLI: load .fla / XFL folders everywhere, `import` writes a .savig; test.
4. MCP `import_animate` (document or symbol, sandboxed read); test.
