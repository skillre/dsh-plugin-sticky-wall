---
'@skillre/dsh-plugin-sticky-wall': patch
---

Make a tab paint as one indent level, so tab-indented notes stop drifting out of alignment.

The editor measured a tab as `INDENT_WIDTH` (2) columns but the browser painted it at its default `tab-size: 8`. A `\t\t` prefix therefore LOOKED sixteen columns deep while Enter, Tab, Shift+Tab and the parser all called it four, so:

- Enter continued such a line at sixteen columns, and the new item never lined up with a space-indented sibling;
- the next Tab rewrote it to six columns — a ten-column jump to the LEFT, which is the "the indent unit is inconsistent" report.

The editor now declares `tab-size` equal to its own step, measures a tab to the next tab stop (matching the paint), and emits every line it creates — after Enter, after Tab/Shift+Tab, and from the toolbar — as spaces at the same column. Existing tab-indented notes keep their nesting level and converge onto the space grid on the next edit, so nothing has to be migrated by hand.
