---
'@skillre/dsh-plugin-sticky-wall': patch
---

Make Enter and Tab keep the line's own kind of indentation, not just its width.

0.9.7 fixed the paint (a tab now renders at the editor's `tab-size` of 2, so
`\t\t` finally looks like the two levels it is measured as) but it also made
every new line come out in SPACES. On a tab-indented note that meant the line
after Enter had the right level and the wrong type: the writer asked for the
indent to match the line above and it visibly would not.

Enter now copies the previous line's prefix byte for byte — tabs stay tabs,
spaces stay spaces, mixed prefixes are left alone — and Tab/Shift+Tab re-emit one
level in the line's own unit (`\t\t` → `\t\t\t` → `\t`) instead of rewriting it
into spaces. The two directions are still exact inverses, and the earlier fix
that actually removed the misalignment — `tab-size` equal to `INDENT_WIDTH` —
stays in place, so a tab and a space-indented sibling still land on the same
column.
