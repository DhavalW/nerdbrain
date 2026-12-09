# site

The landing page for `nerdbrain.midhrami.com`. One self-contained `index.html` — no build
step, no dependencies, nothing to install. Fonts come from Google Fonts and degrade to a
system stack if they don't load.

Analytics come from the shared Midhrami kit, `midhrami-analytics.js` and its config beside
`index.html`. Copy the kit unchanged from the midhrami-website repo. It shows the "in active
development" bar and asks for consent only in the EEA, UK and Switzerland. Add `?notrack=1`
to any URL to keep a browser out of the numbers.

## Deploying

Any static host serves it as-is. Point the host at this directory:

- **Cloudflare Pages** — connect the repo, build command empty, output directory `site`.
- **GitHub Pages** — Settings → Pages → deploy from a branch, folder `/site`, then add
  `nerdbrain.midhrami.com` as the custom domain and a `CNAME` file beside `index.html`.
- **Netlify** — publish directory `site`, no build command.

## Editing

Colors are CSS custom properties on `:root`, with a light-mode override under
`prefers-color-scheme`. Change those and the whole page follows.

Keep the benefit cards ordered by impact on the reader — that order is the page's argument,
not a layout choice.
