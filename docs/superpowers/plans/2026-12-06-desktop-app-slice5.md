# Desktop app — slice 5: native menu bar

Spec: `specs/2026-12-06-desktop-app-design.md`

- [ ] `ui-core` `nativeMenuVM`: File / Edit / View / Modify (Arrange, Symbols, Boolean, Path,
      Effects) / Animation (+ Scenes) / Tools from the command registry; `enabled` from `when`,
      hidden commands left out; `chordToAccelerator`. Accelerators only for chords the page
      claims with `preventDefault`, so the page always sees a key first and the menu only catches
      what it lets through (no double runs). Other shortcuts show in the label ("Select tool (V)").
- [ ] `runCommandById` (visible + `when`, history label) and `textEditActionFor` (Undo / Redo /
      Cut / Copy / Paste / Select All act on a focused text field via `execCommand`).
- [ ] `useDesktopMenu(host, blocked)`: publishes the menu (100 ms debounce, only on change) and
      runs chosen items; ignored while an overlay owns input, like the keyboard.
- [ ] Main `menu.ts`: sanitizes the page's menu data and wraps it with the macOS app menu, Open
      Recent (after Open, with Clear Menu), Close / Quit, Window and Help (Keyboard Shortcuts,
      Command Palette, Toggle DevTools). Electron's default menu (Reload) is replaced at startup.
- [ ] Main `windowState.ts`: bounds + maximized saved to `userData/window-state.json`; restored
      only when the title bar lands on a display (trusted when no display geometry is reported).
- [ ] Tests: VM, template, sanitizer and window-state unit tests; `e2e/desktop/desktop-menu.spec.ts`.
