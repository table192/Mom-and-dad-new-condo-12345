# Mom & Dad's Condo Finder

A phone-first static site for reviewing condos along I-77 from Huntersville to Statesville, NC. It is meant to be bookmarked on a phone and hosted on **GitHub Pages** from the `main` branch, root folder. There is no build step.

## What is in this repo

- `index.html`, `styles.css`, `app.js` — the site
- `data/listings.json` — this week's verified matches, near misses, HOA notes, and conveniences
- `photos/` — local listing photos (4 per home)
- `.nojekyll` — tells GitHub Pages to serve the files as-is

Favorites, hidden listings (reasons and notes), and the weekly search note sync through Supabase for site slug `parents`. The phone still keeps a `localStorage` cache so the page can render immediately, then reconcile with the shared copy. A weekly refresh should update `data/listings.json` and `photos/` only, and keep those IDs the same.

## Enable GitHub Pages

This repository is currently **private**. On a free GitHub plan, Pages only publishes from a **public** repository. GitHub Pro, Team, or Enterprise can publish Pages from a private repo.

1. Merge this work into `main` (or push the site files to `main`).
2. If the parents need a link that opens without a GitHub login, make the repository public: **Settings → General → Danger Zone → Change visibility**. The listing addresses and photos will then be reachable by anyone with the URL.
3. Open **Settings → Pages**.
4. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
5. Set **Branch** to `main` and folder to `/ (root)`.
6. Save. After a minute or two, the site is at:

   `https://table192.github.io/Mom-and-dad-new-condo-12345/`

If the repo stays private, Pages still needs a paid plan, and visitors may be asked to sign in depending on GitHub's private-pages settings.

## Weekly refresh

1. Replace `data/listings.json`.
2. Replace or add files in `photos/`.
3. Keep each listing `id` unchanged so saved favorites and hidden homes stay attached.
4. Point `photo_files` at `photos/<filename>`. Keep `photo_urls` as a fallback if a local file is ever missing.
5. Commit and push to `main`. GitHub Pages updates automatically.

## Using the site

- **Matches** and **Near Misses** can be sorted by closest to Huntersville, lowest price, largest square footage, or lowest HOA.
- **Favorite** saves a home and syncs it to both phones.
- **Not for Us** hides a home, records quick reasons plus an optional note, and syncs that choice.
- **Ask for Changes in Your Weekly Search** saves a note used only for the Monday weekly condo checks.
