# Plan: rotate view, Time Scrub, paste-motion agents (roadmap 19, 12/17)

1. store: `viewRotation` (DOCUMENT_KEYS) + `setViewRotation`; ToolMode `rotateView`, `timeScrub`
   (also allowed while editing a symbol).
2. ui-core: `tool.rotateView` (H), `tool.timeScrub` (Z), `view.resetRotation`.
3. React Stage: `useViewTools` (capture-phase press for both tools), content group rotate, reset
   chip, double-click reset.
4. Agents: core `motion.ts` (`copyMotion`, `pasteMotion`, `transferMotion`), MCP `paste_motion`,
   README.
5. Tests: store view rotation, core `motion.test.ts`, mcp `motionTools.test.ts`, e2e
   `view-rotation-time-scrub.spec.ts`.
