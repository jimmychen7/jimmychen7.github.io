# jmychn.com

Personal site for Jimmy Chen — <https://jmychn.com/> (served by GitHub Pages, also at <https://jimmychen7.github.io/>).

Plain HTML and CSS: edit the files and push. The one exception is the three.js scene, which is bundled from
`src/ambient.js` into `js/ambient.js` — after changing it, run `npm install` once and then `npm run build`, and commit
the result.

```
index.html      the page
404.html        not-found page (GitHub Pages serves it automatically)
css/style.css   all styles
src/ambient.js  three.js scene: liquid surface and glass card (source)
js/ambient.js   the built bundle (includes three.js — MIT)
fonts/          Inter, self-hosted (SIL Open Font License — see fonts/OFL.txt)
img/            favicon, touch icon and link-preview image
```

To preview locally, serve the folder from its root (paths are root-relative):

```bash
python3 -m http.server 8000
```

## Principles

- **Content first, enhancement second.** The name and links are in the HTML. The LinkedIn badge is loaded by a
  third-party script that content blockers often stop, so it is treated as an upgrade: when it renders it replaces the
  native fallback; when it can't, the page still says who it belongs to.
- **Theme by time of day.** Light from 07:00 to 19:00 on the visitor's own clock, dark otherwise; it switches over if
  the page is left open. The hours are in the small script in each page's `<head>`. Without scripting, the system
  preference decides.
- **Respect the visitor's settings.** Motion only runs when
  `prefers-reduced-motion` allows it. Reduced transparency, increased contrast, forced colours and print are handled.
- **Accessible by default.** One `<h1>`, landmark elements, visible keyboard focus, labelled new-tab links, 44px+ tap
  targets.
- **Fast and self-contained.** One stylesheet, one self-hosted variable font, inline SVG icons. The only third-party
  request is the LinkedIn badge.
- **Liquid glass, as an enhancement.** three.js draws a rolling liquid surface and, in front of it, the card as a
  slab of glass that refracts the surface at its rounded rim. The slab is positioned from the HTML card's own box, so
  text and links stay real HTML on top. It loads after the page has rendered. Without WebGL the CSS glass and
  background stay; with reduced motion it draws a single still frame; it pauses when the tab is hidden.
- **Modern CSS, no tooling.** Cascade layers, nesting, design tokens with `light-dark()` and `oklch()`, logical
  properties, fluid sizing with `clamp()`. Everything used is Baseline Widely Available.

## Components

All in `css/style.css`, under `@layer components`:

| Class        | What it is                                                              |
| ------------ | ----------------------------------------------------------------------- |
| `.ambient`   | three.js scene (liquid surface + glass slab), CSS fallback, film grain |
| `.card`      | The glass card: 3D slab with WebGL, CSS frosted glass without           |
| `.identity`  | Monogram, name and profile link, with the LinkedIn badge as enhancement |
| `.avatar`    | Monogram disc                                                           |
| `.actions`   | Stack of full-width buttons                                             |
| `.button`    | Glass button; `.button--primary` is the filled variant                  |
| `.message`   | Heading and supporting line (404 page)                                  |

Colours, radii and spacing are custom properties in `@layer tokens` — change them there.
