# My Loop · OU AD leave-behind (one-pager)

Printable US Letter sheet for the Oakland University Athletic Director meeting
(Nick Pumworth / OU Golf).

## Files

| File | Purpose |
|---|---|
| `index.html` | Print-ready one-pager |
| `grizzly.png` | Real OU Golden Grizzlies mark (from `demos/my-loop-ou/`) |
| `qr-course.png` | QR → Course Mode |
| `qr-outing.png` | QR → Outing Mode (GGGC) |

## QR targets

1. **Course mode** → `https://tiny-thunder-291b.smarti2006.workers.dev/`
2. **Outing mode** → `https://ou-outing.smarti2006.workers.dev/?event=GGGC`

Regenerate QRs if URLs change:

```bash
python3 - <<'PY'
import qrcode
from pathlib import Path
out = Path('demos/my-loop-ou/one-pager')
qrcode.make('https://tiny-thunder-291b.smarti2006.workers.dev/', border=2, box_size=10).save(out/'qr-course.png')
qrcode.make('https://ou-outing.smarti2006.workers.dev/?event=GGGC', border=2, box_size=10).save(out/'qr-outing.png')
PY
```

## Print to PDF (Mac)

1. Open `index.html` in Safari or Chrome (double-click, or drag onto browser).
2. **File → Print…** (⌘P).
3. Set **Paper Size** to **US Letter**.
4. Scale **100%** (do not “Fit to Page”).
5. Enable **Background graphics** / **Print backgrounds**.
6. **PDF → Save as PDF**.

Chrome tip: in the print dialog, open **More settings** and turn on **Background graphics**.
