# Find and Replace (roadmap 17, item 2)

Edit > Find and replace (Mod+F) searches the document and changes what it finds, like Animate's
Find and Replace panel. Compared against AniCraft ADR 0058.

## What it searches

One kind at a time:

- **Text**: the content of text objects (static, dynamic and input fields alike).
- **Font**: a text's font family and the font of each styled run.
- **Color**: vector fills and strokes, gradient stops, text fills and strokes, styled-run fills, and
  animated colors (color keys and gradient-key stops on objects). A tolerance (0 to 255 per
  red/green/blue channel) widens the match. Only hex colors take part.
- **Name**: object names (including objects inside symbols), Library item names and scene names.

Options: match case, whole word, regular expression (text, font, name); scope "all scenes" (or the
whole document, Library-only items included) or "this scene" (what the scene shows, through any
symbols it places).

## Behavior

- The panel lists every hit with what it is ("Fill of "Box"", "Text "Hello…"") and how many matches
  it holds. The status line says "2 of 5 places, 7 matches".
- Enter / F3 / the arrow buttons go to the next or previous hit: the editor switches scene, enters
  the symbols that hold it (outermost first) and selects the object. Clicking a row goes there.
  Library-only items are listed but have nothing to select.
- Replace changes the current hit and moves on; the first press only goes to a hit, so the user
  sees what will change. Replace All changes every hit in scope as one undo step.
- Text replacements go match by match so per-character styles stay on their characters. With
  regular expressions `$1`, `$<name>`, `$&` and `$$` work. Names never become empty.
- A color painted from a live global swatch is listed (dimmed, "swatch Brand red") and never
  replaced, so the swatch link survives; the user recolors the swatch instead.

## Design

`engine/src/findReplace.ts` is pure: `findInProject(project, query)` and
`replaceInProject(project, query, replacement, onlyIds?)`. Each searchable value is a site with a
getter and setter; replace clones the project and writes the same sites. The editor store's
`findSlice` holds the panel state (`find`: open, query, replacement, current hit, focus request)
and navigation; `ui-core` `findViewModel` / `findIntents` drive the React `FindPanel`. Agents get the
same engine functions in slice 8 (`find_replace`).
