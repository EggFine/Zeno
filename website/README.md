# Zeno website

Static Astro site using Bun, deployed on Cloudflare. Fonts are bundled locally. English lives at `/`, Simplified Chinese at `/zh-CN/`.

A visitor whose browser prefers Chinese is taken from an English address to the same page in Chinese, by a script in the head of `src/layouts/Base.astro`. The language link stores a choice (`zeno-language`), and that wins. An address with `/zh-CN/` in it is never changed.

`/docs/` says how to deploy Zeno. Its text is in `src/docs/`, one file for each language, with the same section ids and commands in both (a test compares them). The steps are those of the installers, `backend/src/setup.ts`, `backend/src/cloud.ts` and `deploy/cloudflare`: change it with them.

```sh
cd website
bun install --frozen-lockfile
bun run dev
bun run build
bun x playwright install chromium
bun run test
```

The site is built for https://zeno.eggfine.com. Set `SITE_URL` for another address, and `BASE_PATH` too when it is not at the root.

`.github/workflows/website.yml` builds and tests pull requests and `main`; Cloudflare deploys (below). The site is separate from `web/`, the page each owner's own Worker serves.

`public/install.sh`, `install.ps1`, `install-client.sh` and `install-client.ps1` are symlinks to the repository's installers, so the published installers always match `main`. `public/icon.png` is rendered from `assets/icon/icon.png`, and the ring in `src/layouts/Mark.astro` holds the paths of `assets/icon/icon.svg` and `tray.svg`. `public/signature.png` and `signature-dark.png` are the icon in the line under what Zeno posts on GitHub, for light and dark pages, drawn from `assets/icon/signature.svg` and `signature-dark.svg` at four times their size: every comment posted so far loads them from `/signature.png` and `/signature-dark.png`, so never move or remove them. `public/og.png` (link previews) is a picture of the hero, and `public/screenshot.png` (the Linux package, `nsh.json`) is the app's Today page: retake them when those change. `public/donate-*` are the author's own payment codes, the ones of HyperGO's site, shown by `src/layouts/Donate.astro`.

## Cloudflare

`bun run deploy` builds the site and uploads it as the Worker `zeno-website` (`wrangler.jsonc`), static files only. Log in once with `bunx wrangler login`.

To deploy on every push, connect the repository to the Worker in the Cloudflare dashboard:

| Setting | Value |
| --- | --- |
| Root directory | `website` |
| Build command | `bun run build:cloudflare` |
| Deploy command | `npx wrangler deploy` |
| Build variable | `SITE_URL`, only for an address other than https://zeno.eggfine.com |
| Preview builds | off, or the preview command `npx wrangler preview`: with `wrangler deploy` there, any branch replaces the live site |
| Build watch paths | `website/*, install.sh, install.ps1, install-client.sh, install-client.ps1` |

## Design

- Black on white, or white on black, with greys between them; no accent color, shadows or outlines. Panels are a light fill with large rounded corners.
- One typeface, Geist, large and tight for headings; JetBrains Mono only in commands.
- The product is drawn in HTML with made-up work, so it follows the page's language and colors. It is an illustration, not a browser implementation of Zeno: its layout, icons and words are those of the app's Today page, so change it with the app.
- Copy is in plain words, without jokes that need explaining.
- The row of bars halves exactly at each step. It illustrates the idea and shows no measured data, so it carries no numbers.
- The install command stays in the first screen at 1440×900 and 360×640.
- The site follows the system color scheme. The toggle stores a choice only while it differs from the system's.
