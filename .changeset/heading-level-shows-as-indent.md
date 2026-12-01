---
'@skillre/dsh-plugin-sticky-wall': patch
---

Show a heading's level as an indent step in the preview.

All six heading levels used to render flush left, so a note with `#`–`######` read as six ordinary lines and the hierarchy was invisible. The type scale could not carry it: a note is a card, so the tags are capped at h6 and levels 4-6 all arrive as h6 with the same size — those three were literally identical.

The renderer now passes the author's own level through as `data-level`, and the stylesheet indents each level one step further than the one above (`.7em` per level, level 1 staying on the text edge as the outline's own left margin). `padding` rather than `margin`/`text-indent` so a wrapped heading keeps the step on every line, and the step is in `em` so it follows the card's font size; at the smallest width preset the deepest level still leaves more than half the text column.
