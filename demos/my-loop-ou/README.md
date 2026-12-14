# My Loop · Oakland University (demo hub)

Static hub published to
[collaborease.com/my-loop/oaklanduniversity/](https://collaborease.com/my-loop/oaklanduniversity/).

This folder is **S3/CloudFront only** — it is not a Cloudflare Worker. Never run
`wrangler deploy` from `demos/` or the repo root for this hub.

## Live workers (opened by hub CTAs)

- Course: https://tiny-thunder-291b.smarti2006.workers.dev/
- Outing: https://ou-outing.smarti2006.workers.dev/?event=GGGC
- Competition opt-in: https://tiny-thunder-291b.smarti2006.workers.dev/?compete=1

Hub CTAs beacon `/api/track` on the course/outing workers (`source=hub`). Club
blob is `ou`. With the `ANALYTICS` binding deployed, the first write auto-creates
dataset `myloop_mode_opens` (shared with Copper Hills). See `ou_golf_map/README.md`
and `apps/ou-outing/README.md`.

`course/` and `outing/` are thin redirects to those same workers (relative paths
kept for old links / home-screen bookmarks).

## What’s on the page

- OU grizzly branding + home-screen icons / webmanifest
- Hero CTAs → live Course / Outing (GGGC) / Competition workers
- How-to notes: Katke + Sharf, tees Black→Silver, GGGC, `?compete=1`
- QR → outing join with `GGGC`

## Local preview

```bash
cd demos/my-loop-ou
python3 -m http.server 8099 --bind 127.0.0.1
# open http://127.0.0.1:8099/
```

## Deploy — Mac Mini → collaborease (S3 only, no Workers)

From the Mac Mini (AWS CLI already configured for the `collaborease.com` bucket).
**Trailing slashes matter.** This sync touches only the static hub prefix — it
does **not** deploy or overwrite `tiny-thunder-291b` / `ou-outing` Workers.

```bash
cd ~/racing-agent
git fetch origin
git checkout cursor/ou-demo-hub-restore-44d0
git pull origin cursor/ou-demo-hub-restore-44d0

# Hub-only republish (do NOT wrangler from here)
aws s3 sync demos/my-loop-ou/ s3://collaborease.com/my-loop/oaklanduniversity/ \
  --delete \
  --cache-control "no-cache, max-age=0" \
  --exclude ".DS_Store"

# Optional: invalidate CloudFront if HTML looks stale
# aws cloudfront create-invalidation --distribution-id <DIST_ID> \
#   --paths "/my-loop/oaklanduniversity/*"
```

Public URL after sync: **https://collaborease.com/my-loop/oaklanduniversity/**

### Related worker deploys (separate — only when apps change)

```bash
cd ~/racing-agent/ou_golf_map && npx wrangler deploy
cd ~/racing-agent/apps/ou-outing && npx wrangler deploy
```
