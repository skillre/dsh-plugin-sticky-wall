# Releasing @skillre/dsh-plugin-sticky-wall

A tag is the release; pushing to `main` runs CI and publishes nothing.

```sh
npm run check
npm version patch   # or minor / major — writes package.json and tags vX.Y.Z together
git push --follow-tags
```

`.github/workflows/release.yml` then runs, on the `v*` tag:

1. verifies the tag and `package.json` name the same version
2. builds, runs `npm run check` and packs the tarball
3. waits for **one** approval on the `npm-publish` environment
4. publishes with npm Trusted Publishing, then creates the tag's GitHub release

## Version numbers

| Change | Who moves it |
|---|---|
| fix | `npm version patch` |
| feature | `npm version minor` |
| breaking change | `npm version major` |

## First publish

Gated by the repository variable `NPM_TRUSTED_PUBLISHING_READY`. Set it to `true`
after the first manual publish and Trusted Publisher configuration.

## Rollback

```sh
npm deprecate @skillre/dsh-plugin-sticky-wall@x.y.z "broken: use x.y.(z-1)"
```

then publish a fixed patch.
