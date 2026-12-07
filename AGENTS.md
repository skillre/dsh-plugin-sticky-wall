# AGENTS.md — dsh-plugin-sticky-wall

## Identity

- GitHub: `skillre/dsh-plugin-sticky-wall`
- npm: `@skillre/dsh-plugin-sticky-wall`
- Row ID: `skillre-sticky-wall`
- Generated against DSH `0.2.2-rc.5` on `2026-12-03`

## How this plugin is built

Use the **official `dsh-doc` skill and live `cordis_inspect_*` tools** for every
DSH API fact — Service signatures, Event modes, Slot names, tool registration,
theme tokens, manifest fields. This file does not restate them and neither does
the fleet.

Never take an API from another plugin, from memory, or from an older README.

## Release

A tag is the release; pushing to `main` runs CI and publishes nothing.

1. `npm run check`.
2. `npm version patch|minor|major` — writes `package.json` and the tag together,
   so the two can never disagree.
3. `git push --follow-tags`.

`release.yml` then, on the `v*` tag: verifies the tag against `package.json`,
builds and packs the tarball, waits for **one** approval on the `npm-publish`
environment, publishes with npm Trusted Publishing, and creates the GitHub
release. Use `patch` for a fix, `minor` for a feature, `major` for a breaking
change. See `RELEASING.md`.

## Rules that actually matter

- No `file:` / `link:` / `workspace:` dependency specs, ever. They hide API drift
  between the plugin's own `node_modules` and the host's.
- Never test-install into the user's own DSH profile. Use a throwaway
  `DSH_HOME` and clean it up.
- Keep `package.json#files` honest: it must cover `lib/`, `cordis.patch.yml`,
  `locale/*.json` and `icon.svg`, or the package will not load after install.
- Do not edit the DSH installation or shipped presets.

## Local checks

```sh
npm install
npm run check      # typecheck + test + pack:check
```
