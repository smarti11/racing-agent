# My Loop · Copper Hills demo hub

Static demonstration landing page for **Copper Hills Golf Club**, matching the
OU collaborease pattern at
[collaborease.com/my-loop/oaklanduniversity/](https://collaborease.com/my-loop/oaklanduniversity/).

## Live URL (after S3 sync)

**https://collaborease.com/my-loop/copperhills/**

## What’s on the page

- Copper Hills horse-crest branding (`crest.png`, `logo-lockup.png`)
- Hero CTAs → deployed workers:
  - Course: https://copper-hills-course.smarti2006.workers.dev/
  - Outing: https://copper-hills-outing.smarti2006.workers.dev/?event=CHGC
  - Competition opt-in: https://copper-hills-course.smarti2006.workers.dev/?compete=1
- How-to notes: Hill / Marsh / Jungle, tees Copper→Yellow, outing code **CHGC**, competition kill switch
- QR → outing join with `CHGC`
- `course/` and `outing/` stubs redirect to the same workers (OU-style relative paths)
- Hub CTAs still call `/api/track` on the course/outing workers (harmless no-op until Analytics Engine is re-enabled). For traffic volume today, use Worker Metrics on `copper-hills-course` vs `copper-hills-outing` — see `apps/copper-hills-course/README.md`

Repo source: `demos/my-loop-copperhills/` (this folder). The OU sibling lives in
`demos/my-loop-ou/` on the OU mock branch and is published only to S3/CloudFront
under `my-loop/oaklanduniversity/` — it is not a Cloudflare Worker.

## Local preview

```bash
cd demos/my-loop-copperhills
python3 -m http.server 8099 --bind 127.0.0.1
# open http://127.0.0.1:8099/
```

## Deploy — Mac Mini → collaborease (S3 / CloudFront)

Same path family as the OU demo. From the Mac Mini (AWS CLI already configured
for the `collaborease.com` bucket):

```bash
cd ~/racing-agent
git fetch origin
git checkout cursor/copper-hills-course-outing-44d0
git pull origin cursor/copper-hills-course-outing-44d0

# Sync the demo hub (trailing slashes matter)
aws s3 sync demos/my-loop-copperhills/ s3://collaborease.com/my-loop/copperhills/ \
  --delete \
  --cache-control "no-cache, max-age=0" \
  --exclude ".DS_Store"

# Optional: invalidate CloudFront if HTML looks stale
# aws cloudfront create-invalidation --distribution-id <DIST_ID> \
#   --paths "/my-loop/copperhills/*"
```

Public URL after sync: **https://collaborease.com/my-loop/copperhills/**

### Related worker deploys (apps, not this static hub)

```bash
cd ~/racing-agent/apps/copper-hills-course && npx wrangler deploy
cd ~/racing-agent/apps/copper-hills-outing && npx wrangler deploy
```

Never run `wrangler deploy` from `demos/` or the repo root for this hub — it is
static S3 content only.
