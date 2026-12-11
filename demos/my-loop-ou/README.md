# My Loop · Oakland University (demo hub)

Static hub published to
[collaborease.com/my-loop/oaklanduniversity/](https://collaborease.com/my-loop/oaklanduniversity/).

## Live workers

- Course: https://tiny-thunder-291b.smarti2006.workers.dev/
- Outing: https://ou-outing.smarti2006.workers.dev/?event=GGGC
- Competition opt-in: https://tiny-thunder-291b.smarti2006.workers.dev/?compete=1

Hub CTAs beacon `/api/track` on the course/outing workers (`source=hub`). Club
blob is `ou`. With the `ANALYTICS` binding deployed, the first write auto-creates
dataset `myloop_mode_opens` (shared with Copper Hills). See `ou_golf_map/README.md`
and `apps/ou-outing/README.md`.

The `course/` and `outing/` folders keep the older embedded phone mockups for
offline browsing; the hero CTAs open the live Cloudflare workers.
