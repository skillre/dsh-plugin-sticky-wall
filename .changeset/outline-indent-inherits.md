---
'@skillre/dsh-plugin-sticky-wall': patch
---

Let a heading's indent carry down to what it contains, and open an existing note as a reader.

**The indent stopped at the heading.** 0.9.10 gave each heading level an indent step, but only on the heading's own line: the paragraph, list, quote or code block below it fell straight back to the card's left edge, so the hierarchy was gone by the second line. Blocks are now grouped into nested outline sections (`outlineOf`), the section carries the step, and everything inside it inherits — including deeper headings, whose own step is measured against the section that encloses them. A skipped level (`#` then `###`) still lands two steps in. The Host's height estimate tracks the same levels, because the tidy pass packs on it and indented text wraps sooner.

**The note sheet opened as an editor.** Opening a note to READ it put a textarea of Markdown in front of the reader, and the only exits were Save (which also closed the sheet) or Cancel. An existing note now opens in the rendered view with `编辑` in its footer; `预览` in the head goes back. Saving an edit keeps the sheet open and the text on screen — status reads "已保存", the unsaved baseline moves with the save — instead of closing the sheet and making a second thought cost a second round trip. Creating a note still closes, because the new card's arrival on the wall is the confirmation.
