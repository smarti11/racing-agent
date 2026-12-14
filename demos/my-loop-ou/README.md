# My Loop · Oakland University (static demo hub)

Static hub published to
[collaborease.com/my-loop/oaklanduniversity/](https://collaborease.com/my-loop/oaklanduniversity/).

This folder is **S3/CloudFront only** — it is not a Cloudflare Worker. Never run
`wrangler deploy` from `demos/` or the repo root for this hub.

## Structure

| Path | What it is |
|------|------------|
| `index.html` | Brand-first landing; CTAs open **in-demo** screens |
| `course/` | Interactive phone mock — Course Mode (GPS + personal card) |
| `outing/` | Interactive phone mock — Outing Mode (GGGC shotgun) |
| `competition/` | Interactive phone mock — Competition (join + daily gross board) |
| `one-pager/` | Printable AD leave-behind (US Letter → PDF) with Course + Outing QRs |

Primary hub CTAs use relative paths (`course/`, `outing/`, `competition/`). They do
**not** meta-refresh or deep-link to Workers. A discreet “live app” footer on the
landing page is optional and secondary.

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
git checkout cursor/ou-demo-static-screens-44d0
git pull origin cursor/ou-demo-static-screens-44d0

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

Do **not** run those from `demos/my-loop-ou/`.
