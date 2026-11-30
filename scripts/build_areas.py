"""Assign MetroBike station coordinates to City of Austin planning-area polygons.

    python -m pip install shapely==2.1.2
    python scripts/build_areas.py

Use --save-snapshot FILE to retain the exact upstream response for an audit.
Pass that file back with --snapshot FILE to rebuild from the same boundaries.
The published web app reads the small, precomputed data/areas.json.
"""

import argparse
from collections import defaultdict
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from shapely import make_valid, set_precision
from shapely.geometry import Point, box, shape
from shapely.ops import unary_union


ROOT = Path(__file__).resolve().parents[1]
ITEM = "https://www.arcgis.com/home/item.html?id=95022a0238fc49019d7d4c6f4c0d057c"
LAYER = (
    "https://services.arcgis.com/0L95CJ0VTaxqcmED/arcgis/rest/services/"
    "PLANNINGCADASTRE_neighborhood_planning_areas/FeatureServer/0"
)
QUERY = {
    "f": "geojson", "where": "1=1", "returnGeometry": "true", "outSR": "4326",
    "outFields": "OBJECTID,PLANNING_AREA_NAME,NEIGHBORHOOD_PLANNING_STATUS,MODIFIED_DATE",
    "orderByFields": "OBJECTID",
}


def fetch_json(url):
    request = Request(url, headers={"User-Agent": "Austin freeze replay planning-area builder"})
    with urlopen(request, timeout=45) as response:
        result = json.load(response)
    if "error" in result:
        raise RuntimeError(result["error"])
    return result


def read_boundaries():
    metadata = fetch_json(LAYER + "?f=json")
    collection = fetch_json(LAYER + "/query?" + urlencode(QUERY))
    count = fetch_json(LAYER + "/query?where=1%3D1&returnCountOnly=true&f=json")["count"]
    if len(collection["features"]) != count:
        raise RuntimeError("The feature query is incomplete. Paginate or retry the source.")
    return {"layerEdited": metadata["editingInfo"]["lastEditDate"], "featureCollection": collection}


def iso_date(timestamp):
    return datetime.fromtimestamp(timestamp / 1000, timezone.utc).date().isoformat()


def display_name(source_name):
    acronyms = {"UT", "MLK", "MLK-183", "RMMA"}
    return source_name if source_name in acronyms else source_name.title()


def polygon_parts(geometry):
    if geometry.is_empty:
        return
    if geometry.geom_type == "Polygon":
        yield geometry
    elif hasattr(geometry, "geoms"):
        for item in geometry.geoms:
            yield from polygon_parts(item)


def rings(polygon):
    return [
        [[round(x, 6), round(y, 6)] for x, y in ring.coords]
        for ring in [polygon.exterior, *polygon.interiors]
    ]


def build(snapshot, stations, map_bounds):
    grouped = defaultdict(list)
    statuses = defaultdict(set)
    edited = defaultdict(list)
    features = snapshot["featureCollection"]["features"]
    for feature in features:
        properties = feature["properties"]
        name = properties["PLANNING_AREA_NAME"]
        if not name or not feature["geometry"]:
            continue
        grouped[name].append(make_valid(shape(feature["geometry"])))
        statuses[name].add(properties["NEIGHBORHOOD_PLANNING_STATUS"])
        if properties["MODIFIED_DATE"]:
            edited[name].append(properties["MODIFIED_DATE"])

    # Multiple features can be subdistricts of a single named planning area.
    full = {name: unary_union(parts) for name, parts in grouped.items()}
    ids = {name: re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") for name in full}
    if len(set(ids.values())) != len(ids):
        raise ValueError("Different planning-area names produce the same ID.")
    assigned = {}
    selected = set()
    for station in stations:
        matches = []
        if station["lon"] is not None and station["lat"] is not None:
            point = Point(station["lon"], station["lat"])
            matches = [name for name, polygon in full.items() if polygon.covers(point)]
        name = matches[0] if len(matches) == 1 else None
        assigned[station["id"]] = ids[name] if name else None
        if name:
            selected.add(name)

    frame = box(*map_bounds)
    areas = []
    for name in sorted(selected):
        # Join to the full geometry above. Clip and simplify only the outlines being drawn.
        geometry = full[name].intersection(frame).simplify(0.00006, preserve_topology=True)
        geometry = set_precision(geometry, grid_size=0.000001)
        areas.append({
            "id": ids[name], "name": display_name(name),
            "status": ", ".join(sorted(value.lower() for value in statuses[name] if value)),
            "bounds": [round(value, 6) for value in geometry.bounds],
            "polygons": [rings(part) for part in polygon_parts(geometry)],
        })

    canonical = json.dumps(features, sort_keys=True, separators=(",", ":")).encode()
    latest_edit = max((timestamp for name in selected for timestamp in edited[name]), default=None)
    return {
        "areas": areas,
        "stationAreas": assigned,
        "source": {
            "title": "City of Austin Neighborhood Planning Areas",
            "publisher": "City of Austin, Communications and Technology Management / 9-1-1 Addressing",
            "url": ITEM, "layerUrl": LAYER,
            "layerEditDate": iso_date(snapshot["layerEdited"]),
            "latestRepresentedFeatureEdit": iso_date(latest_edit) if latest_edit is not None else None,
            "featureCount": len(features), "featureSha256": hashlib.sha256(canonical).hexdigest(),
            "mapBounds": map_bounds,
            "method": "Each recorded dock point is matched to full-resolution City polygons dissolved by planning-area name. Missing coordinates, no match, or multiple matches receive null.",
            "geometryNote": "The displayed outlines are clipped to the basemap, simplified to 0.00006 degrees and rounded to six decimals. Rings and station coordinates use longitude, latitude.",
            "timeNote": "This is a current City boundary release applied to February 2021 checkouts. The layer includes named areas with several planning statuses, including UT and Downtown. These are dock locations, not riders' homes.",
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--save-snapshot", type=Path)
    parser.add_argument("--snapshot", type=Path)
    args = parser.parse_args()
    snapshot = json.loads(args.snapshot.read_bytes()) if args.snapshot else read_boundaries()
    if args.save_snapshot:
        args.save_snapshot.write_text(json.dumps(snapshot, separators=(",", ":")) + "\n", encoding="utf-8")
    rides = json.loads((ROOT / "data/rides.json").read_bytes())
    basemap = json.loads((ROOT / "data/basemap.json").read_bytes())
    result = build(snapshot, rides["stations"], basemap["bounds"])
    target = ROOT / "data/areas.json"
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(result, separators=(",", ":")) + "\n", encoding="utf-8")
    temporary.replace(target)
    matches = sum(area_id is not None for area_id in result["stationAreas"].values())
    print(f"{matches}/{len(rides['stations'])} stations matched to {len(result['areas'])} named areas")


if __name__ == "__main__":
    main()
