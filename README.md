# Pebble

Spelling and grammar help while you type, plus AI rewrites on a held key.

| Folder | What |
| --- | --- |
| [`apps/extension`](apps/extension) | The Chrome extension ([its README](apps/extension/README.md)) |
| [`design`](design) | The logo and its sources |

[PRODUCT.md](PRODUCT.md) says who Pebble is for and how it should feel; [GLOSSARY.md](GLOSSARY.md) names its parts.

## Develop

```sh
pnpm install
pnpm dev      # the extension in Chrome, hot reload
pnpm check    # types, lint, format and unit tests in every package (Turborepo)
pnpm build    # every package
pnpm zip      # the extension's Chrome Web Store zip
```
