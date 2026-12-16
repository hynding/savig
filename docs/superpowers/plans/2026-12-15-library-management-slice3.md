# Library agents, slice 3 (roadmap 17, 17/17)

Spec: `specs/2026-12-15-library-management-design.md` (Agents).

1. core `library.ts` (wrappers that fail loud with `savig/core:`), `images.ts` exports
   `imageAssetFrom`; describe unused line; ShortDoc `image.smoothing`; `pnpm build:schema`; tests.
2. MCP `list_library`, `delete_unused_items`, `duplicate_symbol`, `new_symbol`, `set_bitmap`,
   `swap_bitmap`, `import_library_items`; `libraryTools.test.ts`.
3. README, INDEX.
