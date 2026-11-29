---
'@skillre/dsh-plugin-sticky-wall': patch
---

Stop the build envelope from injecting two tabs into every line Enter creates.

The real cause of "after Enter the new line is two indent levels deeper than the one above", and of the tabs that have been accumulating in notes since the first release. It was never in the editor: it was in `scripts/build-client.mjs`.

esbuild prints a `\n` inside a template literal as a real newline, so a bundled line can be a line INSIDE a string the code builds at runtime. The envelope pass then prepended two tabs to every body line to make the wrapper read nicely — which put two tabs inside those strings. The Enter continuation template is `` `\n${marker}` ``, so the shipped code ran `` `\n\t\t${marker}` ``: every Enter inserted a newline plus two tabs before the marker, i.e. exactly two indent levels of drift. It also corrupted the blockquote join, the divider, the table skeleton and the code fence inserted by the toolbar.

The bundle is now embedded verbatim and the build fails if the body is rewritten. A new bundle test pins it from the shipped bytes: no factory-body line may start with a tab (esbuild indents with spaces), and the Enter template must still begin with a bare newline.

Verified in the real app (owned DSH profile, headless Chrome, 0.9.9 candidate tarball): Enter on a flush bullet now gives a flush item, Enter on a `\t\t` item keeps exactly `\t\t`, Shift+Tab on a flush line stays flush, and Enter-type-Enter stays on one level. None of the 444 unit tests could have caught this — they exercise the source, not the package.
