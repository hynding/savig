# Accessible published HTML (roadmap 19, 13/17)

## Goal

Published pages that screen readers and keyboards can use: names and descriptions for the picture
and its parts, keyboard focus and activation for buttons, and an opt-in pause for visitors who ask
for reduced motion.

## Model (FORMAT 13.13.0)

- `SceneObject.a11y?: { name?, description?, tabIndex?, hidden?: true }` on top-level objects
  (root or a scene timeline). Never drawn. `sanitizeA11y` keeps trimmed text (2,000 chars), a whole
  tab index 1..9999 and literal `hidden: true`.
- `HtmlPublishSettings.description` (page description) and `reducedMotion: 'play' | 'pause'`.
- Absent fields change nothing in any export (parity). A migration step stamps 13.13.0.

## Targets (`engine/a11y.ts`)

`accessibleTargets(project)`: clickable objects (button symbol instances, or objects with
click / pointerdown / pointerup behaviors) become buttons, named from `a11y.name`, else the object's
name, focusable in drawing order (tabindex 0) unless `tabIndex` orders them. Other objects are
labelled only when they carry `a11y` (role img; `hidden` = aria-hidden). Shared with validate.

## Runtime

`runtime/a11y.ts` `applyAccessibility` runs once at `create`. It wraps each target's nodes in a
plain `<g>` (it draws nothing) when they sit together, else uses the first node, and sets role,
aria-label, tabindex, aria-hidden and a `<desc>` + aria-describedby. Enter or Space on a focused
button fires pointerdown, pointerup and click on it, as a press would. With a page title or
description (published HTML with a description), the `<svg>` gets aria-label and a description;
when nothing on it can be pressed or focused it reads as one image (role img).

`reducedMotion: 'pause'` (runtime option from the publish settings): when
`prefers-reduced-motion: reduce` matches, start paused on the poster frame like autoplay off.

The bundle strips `publish` from the embedded project, so the page title and description go to the
runtime as options (`label`, `description`). The published page adds a focus-ring CSS rule only when
something on it can take focus.

## Editor and agents

Inspector "Accessibility" section (Name, Description, Tab order, Hide from screen readers) for
top-level objects; Export HTML dialog: Description and Reduced motion. Store `setAccessibility`.
Agents: core `setAccessibility`, DSL `a11y`, describe `a11y="…" tab=n` / `a11y=hidden`, validate
`unnamed-button` (warn), MCP `set_accessibility`, `set_publish_settings` description /
reducedMotion. Static SVG, SMIL, CSS and Lottie exports are not labelled (HTML only).
