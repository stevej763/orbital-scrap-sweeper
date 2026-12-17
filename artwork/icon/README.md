# App icon and favicon

The icon shows a low-poly colony planet with a hazard-taped orbit ring and an orange scrap nut riding the ring, drawn in the Public Works palette. The board is on the design canvas, on the **Icon** page.

| File | What it's for |
|---|---|
| `favicon.svg` | Browser tab icon. It's a simplified version, with a solid ring and a bigger nut, so it still reads at 16 px. |
| `favicon.ico` | Fallback for older browsers, with 16, 32 and 48 px sizes inside. |
| `apple-touch-icon.png` | iPhone and iPad home screen icon, 180 × 180, square and opaque. iOS rounds the corners itself. |
| `icon-192.png`, `icon-512.png` | Android and web-app install icons. |
| `icon-maskable-512.png` | Android adaptive icon: the art is shrunk into the safe zone. |
| `site.webmanifest` | Web-app manifest that lists the icons. |
| `icon-source.svg` | Full-detail source artwork, for future edits. |

## For the coding agent

> Create `public/` at the project root if it doesn't exist, then copy every file from `artwork/icon/` into it except `README.md` and `icon-source.svg`. In `index.html`, replace `<link rel="icon" href="data:," />` with:
>
> ```html
> <link rel="icon" href="/favicon.ico" sizes="48x48" />
> <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
> <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
> <link rel="manifest" href="/site.webmanifest" />
> ```
>
> Check that `vite build` copies the files into `dist/`, and that nginx serves `.webmanifest` (add `application/manifest+json webmanifest;` to its MIME types if not). On an iPhone, the icon only updates after you remove the old home screen shortcut and add it again.
