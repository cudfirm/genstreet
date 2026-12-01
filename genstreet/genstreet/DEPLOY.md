# GenStreet Media: Cloudflare Pages setup

Public site: **genstreet.pages.dev** (one Cloudflare Pages project; no separate Worker site).

```
public/       the website (HTML, CSS, JS, images)
functions/    Pages Functions = the API (/api/*) and share links (/s/*)
migrations/   D1 database schema (0001, 0002)
wrangler.jsonc  Pages config + D1/R2 bindings
```
Nothing is deployed or connected yet. The D1 id in `wrangler.jsonc` is a placeholder.

## 1. Create the database and media bucket (once)
```
npm install
npx wrangler login
npx wrangler d1 create genstreet-db       # copy the printed database_id into wrangler.jsonc
npx wrangler d1 migrations apply genstreet-db --remote
npx wrangler r2 bucket create genstreet-media
```
R2 must be enabled on your Cloudflare account first (Dashboard, R2). It asks for a payment method even on the free tier.

## 2. Create the Pages project and connect GitHub
1. Push this folder to a GitHub repository.
2. Cloudflare Dashboard, Workers & Pages, Create, Pages, Connect to Git, pick the repo.
3. Project name: `genstreet` (this gives you `genstreet.pages.dev`; if the name is taken, Cloudflare will tell you, and you pick another).
4. Framework preset: None. Build command: leave empty. Build output directory: `public`.
5. Deploy. Because `wrangler.jsonc` contains `pages_build_output_dir`, the D1 and R2 bindings (`DB`, `MEDIA`) come from that file. Check Settings, Bindings after the first deploy; if they are missing, add `DB` (D1 genstreet-db) and `MEDIA` (R2 genstreet-media) there and redeploy.

Or deploy by hand without GitHub: `npx wrangler pages deploy`.

## 3. Make your first admin
1. Open the site, tap the person icon, Create account.
2. Promote it (roles: `admin`, `editor`, `publisher`; everyone else is `user`):
```
npx wrangler d1 execute genstreet-db --remote --command "UPDATE users SET role='admin' WHERE username='YOUR_USERNAME'"
```
Publishers manage only their own items and cannot feature content or build collections. Editors and admins can do everything, including reports.

## 4. Publishing
Sidebar, GenStreet, Publish. Pick a type, upload media (max 50 MB per file; MP3, WAV, AAC, M4A, FLAC, OGG, MP4, WebM; artwork JPEG, PNG, WebP), save as draft or publish. A "go live at" time schedules it. Nothing is converted between formats and some browsers will not play every format, so use MP3/M4A for audio and MP4 for video.

Signature features and how to feed them:
- **Street Radio**: always has an "All Street Audio" station. Add curated stations in Publish, Mixtapes/radio/Street Mic/collections, type Radio station. It is curated audio on shuffle, not a live broadcast.
- **Mixtapes, Collections**: same form, type Mixtape or Collection. Items are references, so nothing is duplicated.
- **Street Mic**: same form, type Street Mic question. The title is the question; pick the answers (audio or video items).
- **Street Sounds**: when publishing audio, set Library to Street Sounds.
- **Street Certified**: tick it when publishing or use Feature in your content list. It feeds the home page, Street Wall ordering and the Archives filter.
- **Street Wall, Archives**: built automatically from published content (chants; dates, creators and types).
- **Street phrase of the day**: picked automatically from published chants. In your content list, press Phrase of the day on a chant to pin it for today.
- **Quote cards**: on any text chant, Save as image or Share card.

## Local test
```
npm run migrate:local
npm run dev        # wrangler pages dev, then open the printed localhost address
```

## Limits and notes
- Free-tier D1, R2 and Pages Functions have storage, request and bandwidth caps; video fills storage fast. Watch usage in the dashboard.
- Uploads pass through a Function, so 50 MB per file is the practical cap.
- Upload checks use the declared file type and size, not a virus scan.
- Link previews work for `/s/ID` and `/s/c/ID` links (WhatsApp and others). Plain `/#/...` links open the page but show a generic preview.
- Collection items can be chosen when a collection is created. To change a collection's items later, delete it and make it again (publish/unpublish and delete work in place).
- Not built: reactions, comments, favourites, creator pages, podcast series pages, public submissions.
- The rules and privacy text on the About page is a draft; have it reviewed before launch.
