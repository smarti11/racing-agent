#!/usr/bin/env python3
"""Fill Copper Hills card.json elevFt from USGS 3DEP so plays-like works.

Plays-like adds 1 yard per 3 ft uphill tee→green and subtracts 1 yard per 3 ft
downhill. Sample putting-surface elevation at each pin, and tee elevations at
named tee points in tees.geojson (Copper → Yellow). Fall back to walking the
hole line by scorecard yards when a tee point is missing.

Copper Hills has a tee named "green", so the putting-surface elevation cannot
live under elevFt.green (that key is the Green tee). Use elevFt.pin instead.
"""

from __future__ import annotations

import json
import math
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MAP = ROOT / "apps" / "copper-hills-course"
CARD = MAP / "card.json"
# EPQS is the USGS point-query API over 3DEP (returns feet directly). The
# ImageServer/identify endpoint 502s under load; EPQS is more reliable here.
EPQS = "https://epqs.nationalmap.gov/v1/json"
IDENTIFY = (
    "https://elevation.nationalmap.gov/arcgis/rest/services/"
    "3DEPElevation/ImageServer/identify"
)
# USGS NED 1/3-arc-second via OpenTopoData — reliable when EPQS hangs/502s.
# Same national elevation stack as 3DEP; plenty of precision for tee→green Δft.
OPENTOPO = "https://api.opentopodata.org/v1/ned10m"
UA = "copper-hills-map (smarti2006@gmail.com)"
# Longest → shortest (official Copper Hills scorecard order).
TEE_ORDER = ["copper", "blue", "white", "green", "yellow"]
# Putting surface — must not collide with the Green tee id.
GREEN_KEY = "pin"
M_TO_FT = 3.280839895
YD_TO_M = 0.9144

SOURCE = (
    "Official Copper Hills scorecard (copperhills.com Course Score Card modal): "
    "Hill, Marsh, Jungle nines; tees Copper→Yellow; 18-hole combo ratings/slopes for "
    "Hill&Marsh, Marsh&Jungle, Jungle&Hill. Plays-like uses USGS elevations "
    "(3DEP EPQS when available, else NED 1/3-arc-second): +1 yd per 3 ft uphill "
    "tee→green, −1 yd per 3 ft downhill. Putting-surface elev is elevFt.pin "
    "(Green is a tee name)."
)


def mercator(lon: float, lat: float) -> tuple[float, float]:
    x = lon * 20037508.342789244 / 180.0
    y = math.log(math.tan((90.0 + lat) * math.pi / 360.0)) * 20037508.342789244 / math.pi
    return x, y


def meters_between(lat1, lon1, lat2, lon2) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlon / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def point_back_from_end(coords, meters_back: float):
    """Walk from the green (last vertex) toward the tee by meters_back."""
    if meters_back <= 0 or len(coords) < 2:
        return coords[-1][0], coords[-1][1]
    remaining = meters_back
    for i in range(len(coords) - 1, 0, -1):
        a = coords[i - 1]  # toward tee
        b = coords[i]  # toward green
        seg = meters_between(a[1], a[0], b[1], b[0])
        if seg <= 0:
            continue
        if remaining <= seg:
            t = remaining / seg
            lon = b[0] + (a[0] - b[0]) * t
            lat = b[1] + (a[1] - b[1]) * t
            return lon, lat
        remaining -= seg
    return coords[0][0], coords[0][1]


def centroid(coords):
    xs = [c[0] for c in coords]
    ys = [c[1] for c in coords]
    return sum(xs) / len(xs), sum(ys) / len(ys)


def ring_of(feature):
    geom = feature["geometry"]
    if geom["type"] == "Polygon":
        return geom["coordinates"][0]
    if geom["type"] == "MultiPolygon":
        return geom["coordinates"][0][0]
    if geom["type"] == "Point":
        return [geom["coordinates"], geom["coordinates"]]
    if geom["type"] == "LineString":
        return geom["coordinates"]
    return geom["coordinates"]


def point_of(feature):
    geom = feature["geometry"]
    if geom["type"] == "Point":
        return geom["coordinates"][0], geom["coordinates"][1]
    ring = ring_of(feature)
    if len(ring) < 1:
        raise ValueError("empty geometry")
    if ring[0] == ring[-1] and len(ring) > 2:
        ring = ring[:-1]
    return centroid(ring)


_cache: dict[tuple[float, float], float] = {}
_epqs_ok = True  # flip false after a timeout so later holes skip EPQS quickly


def _epqs_ft(lon: float, lat: float) -> float:
    query = urllib.parse.urlencode(
        {
            "x": f"{lon:.8f}",
            "y": f"{lat:.8f}",
            "units": "Feet",
            "wkid": "4326",
            "includeDate": "false",
        }
    )
    req = urllib.request.Request(EPQS + "?" + query, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=8) as resp:
        data = json.load(resp)
    value = data.get("value")
    if value is None or value in ("", "NoData"):
        raise ValueError(f"EPQS NoData at {lon},{lat}: {data}")
    return float(value)


def _opentopo_ft(points: list[tuple[float, float]]) -> list[float]:
    """Batch USGS NED10m query. points are (lon, lat); returns feet."""
    if not points:
        return []
    locs = "|".join(f"{lat:.8f},{lon:.8f}" for lon, lat in points)
    query = urllib.parse.urlencode({"locations": locs})
    req = urllib.request.Request(OPENTOPO + "?" + query, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = json.load(resp)
    if data.get("status") != "OK":
        raise ValueError(f"OpenTopoData error: {data}")
    out = []
    for row in data["results"]:
        elev_m = row.get("elevation")
        if elev_m is None:
            raise ValueError(f"OpenTopoData NoData: {row}")
        out.append(float(elev_m) * M_TO_FT)
    if len(out) != len(points):
        raise ValueError(f"OpenTopoData length mismatch: {len(out)} vs {len(points)}")
    return out


def _identify_ft(lon: float, lat: float) -> float:
    x, y = mercator(lon, lat)
    query = urllib.parse.urlencode(
        {
            "geometry": json.dumps({"x": x, "y": y, "spatialReference": {"wkid": 3857}}),
            "geometryType": "esriGeometryPoint",
            "returnGeometry": "false",
            "returnCatalogItems": "false",
            "f": "json",
        }
    )
    req = urllib.request.Request(IDENTIFY + "?" + query, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=20) as resp:
        data = json.load(resp)
    raw = data.get("value")
    if raw is None or raw in ("", "NoData"):
        raise ValueError(f"identify NoData at {lon},{lat}: {data}")
    return float(raw) * M_TO_FT


def elev_ft(lon: float, lat: float) -> float:
    """EPQS first (short timeout); OpenTopoData NED; identify last."""
    global _epqs_ok
    key = (round(lon, 6), round(lat, 6))
    if key in _cache:
        return _cache[key]
    last = None
    if _epqs_ok:
        try:
            value = round(_epqs_ft(lon, lat), 1)
            _cache[key] = value
            time.sleep(0.15)
            return value
        except Exception as err:
            last = err
            _epqs_ok = False
            print(f"  EPQS unavailable ({err}); using OpenTopoData NED for remaining points", flush=True)
    for attempt in range(5):
        try:
            value = round(_opentopo_ft([(lon, lat)])[0], 1)
            _cache[key] = value
            time.sleep(1.05)  # free OpenTopoData rate limit ≈1 req/s
            return value
        except Exception as err:
            last = err
            time.sleep(min(20.0, 1.5 * (2**attempt)))
    try:
        value = round(_identify_ft(lon, lat), 1)
        _cache[key] = value
        return value
    except Exception as err:
        last = err
    raise last


def elev_ft_many(points: list[tuple[float, float]]) -> list[float]:
    """Resolve many points, batching uncached ones through OpenTopoData."""
    global _epqs_ok
    out: list[float | None] = [None] * len(points)
    missing: list[tuple[int, float, float]] = []
    for i, (lon, lat) in enumerate(points):
        key = (round(lon, 6), round(lat, 6))
        if key in _cache:
            out[i] = _cache[key]
        else:
            missing.append((i, lon, lat))
    if not missing:
        return [float(v) for v in out]  # type: ignore[arg-type]

    # Try EPQS point-by-point only while it is still healthy.
    still: list[tuple[int, float, float]] = []
    for idx, (i, lon, lat) in enumerate(missing):
        if not _epqs_ok:
            still.extend(missing[idx:])
            break
        try:
            value = round(_epqs_ft(lon, lat), 1)
            _cache[(round(lon, 6), round(lat, 6))] = value
            out[i] = value
            time.sleep(0.15)
        except Exception as err:
            _epqs_ok = False
            print(f"  EPQS unavailable ({err}); using OpenTopoData NED for remaining points", flush=True)
            still.extend(missing[idx:])
            break

    # Batch the rest through OpenTopoData (chunks of 20).
    for start in range(0, len(still), 20):
        chunk = still[start : start + 20]
        coords = [(lon, lat) for _, lon, lat in chunk]
        done = False
        last: Exception | None = None
        for attempt in range(5):
            try:
                values = _opentopo_ft(coords)
                for (i, lon, lat), value in zip(chunk, values):
                    rounded = round(value, 1)
                    _cache[(round(lon, 6), round(lat, 6))] = rounded
                    out[i] = rounded
                time.sleep(1.05)
                done = True
                break
            except Exception as err:
                last = err
                time.sleep(min(20.0, 1.5 * (2**attempt)))
        if done:
            continue
        # Last resort: identify one-by-one.
        for i, lon, lat in chunk:
            if out[i] is not None:
                continue
            value = round(_identify_ft(lon, lat), 1)
            _cache[(round(lon, 6), round(lat, 6))] = value
            out[i] = value
        if last and any(out[i] is None for i, _, _ in chunk):
            raise last

    return [float(v) for v in out]  # type: ignore[arg-type]


def _is_stub(elev: dict | None) -> bool:
    if not elev:
        return True
    if elev.get(GREEN_KEY) is None:
        return True
    vals = [elev.get(k) for k in (*TEE_ORDER, GREEN_KEY) if elev.get(k) is not None]
    return not vals or all(v == 1000 for v in vals)


def _orient_tee_to_green(coords, pin_lon, pin_lat):
    """Ensure hole line runs tee → green (last vertex near pin)."""
    if len(coords) < 2:
        return coords
    start = coords[0]
    end = coords[-1]
    d_start = meters_between(pin_lat, pin_lon, start[1], start[0])
    d_end = meters_between(pin_lat, pin_lon, end[1], end[0])
    if d_start < d_end:
        return list(reversed(coords))
    return coords


def _write_card(card: dict) -> None:
    card["source"] = SOURCE
    CARD.write_text(json.dumps(card, indent=2) + "\n")


def main():
    card = json.loads(CARD.read_text())
    holes = json.loads((MAP / "holes.geojson").read_text())
    tees = json.loads((MAP / "tees.geojson").read_text())
    pins = json.loads((MAP / "pins.geojson").read_text())

    hole_lines = {
        (f["properties"]["course"], f["properties"]["hole"]): list(f["geometry"]["coordinates"])
        for f in holes["features"]
    }
    pin_pts = {
        (f["properties"]["course"], f["properties"]["hole"]): f["geometry"]["coordinates"]
        for f in pins["features"]
    }
    # Named tee points: (course, hole, tee_id) → (lon, lat)
    tee_pts: dict[tuple[str, int, str], tuple[float, float]] = {}
    for feature in tees["features"]:
        props = feature["properties"]
        tee_id = props.get("tee")
        if tee_id not in TEE_ORDER:
            continue
        lon, lat = point_of(feature)
        tee_pts[(props["course"], props["hole"], tee_id)] = (lon, lat)

    filled = skipped = 0
    for course, data in card["courses"].items():
        for hole in data["holes"]:
            n = hole["hole"]
            if not _is_stub(hole.get("elevFt")):
                skipped += 1
                print(f"{course:6} {n:2}  skip (already filled)")
                continue

            coords = list(hole_lines[(course, n)])
            pin = pin_pts.get((course, n))
            if pin:
                coords = _orient_tee_to_green(coords, pin[0], pin[1])
                green_lon, green_lat = pin[0], pin[1]
            else:
                green_lon, green_lat = coords[-1][0], coords[-1][1]

            samples: list[tuple[str, float, float, str]] = [
                (GREEN_KEY, green_lon, green_lat, "pin")
            ]
            for tee_id in TEE_ORDER:
                named = tee_pts.get((course, n, tee_id))
                if named:
                    lon, lat = named
                    samples.append((tee_id, lon, lat, "tee"))
                else:
                    yards = hole["yards"].get(tee_id)
                    if yards is None:
                        continue
                    lon, lat = point_back_from_end(coords, float(yards) * YD_TO_M)
                    samples.append((tee_id, lon, lat, "yards"))

            values = elev_ft_many([(lon, lat) for _, lon, lat, _ in samples])
            elev = {key: value for (key, _, _, _), value in zip(samples, values)}
            sources = {key: src for key, _, _, src in samples if key != GREEN_KEY}
            green_ft = elev[GREEN_KEY]

            hole["elevFt"] = elev
            filled += 1
            deltas = {
                tee_id: round(green_ft - elev[tee_id])
                for tee_id in TEE_ORDER
                if tee_id in elev
            }
            print(
                f"{course:6} {n:2}  pin {green_ft:6.1f} ft  "
                + "  ".join(
                    f"{t} {elev[t]:6.1f} (Δ{deltas[t]:+d}/{sources.get(t, '?')})"
                    for t in TEE_ORDER
                    if t in elev
                ),
                flush=True,
            )
            # Persist after each hole so a mid-run USGS flake can resume.
            _write_card(card)

    print(f"wrote {CARD} (filled {filled}, skipped {skipped})")


if __name__ == "__main__":
    main()
