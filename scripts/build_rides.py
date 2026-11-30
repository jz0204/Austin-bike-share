"""Rebuild the February 2021 Austin MetroBike replay with public City data.

Run with Python 3 from any directory. Only grouped kiosk counts are requested.
The source trip catalog documents its exclusion of short and operations trips.
"""

import json
import re
import time
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


FIRST_DAY = date(2021, 2, 1)
END_DAY = date(2021, 3, 1)
TIME_ZONE = "America/Chicago"
TRIPS_ID = "tyfh-5r8s"
KIOSKS_ID = "qd73-bsdg"
PORTAL = "https://data.austintexas.gov"
STREETS = (
    "https://services.arcgis.com/0L95CJ0VTaxqcmED/arcgis/rest/services/"
    "TRANSPORTATION_street_segment/FeatureServer/0"
)
OUTPUT = Path(__file__).resolve().parents[1] / "data" / "rides.json"
TRIP_DATES = (
    f"checkout_datetime >= '{FIRST_DAY}T00:00:00' "
    f"AND checkout_datetime < '{END_DAY}T00:00:00'"
)


def get_json(url, params):
    request = Request(url + "?" + urlencode(params), headers={"User-Agent": "Austin-Freeze-Replay/1.0"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=35) as response:
                return json.load(response)
        except (HTTPError, URLError, TimeoutError) as error:
            retry = not isinstance(error, HTTPError) or error.code in (429, 500, 502, 503, 504)
            if not retry or attempt == 2:
                raise
            time.sleep(2 ** attempt)


def dataset(view, **query):
    # An explicit stable order also makes a future multi-page response repeatable.
    rows = []
    page_size = 50000
    while True:
        params = {"$" + field: value for field, value in query.items()}
        params.update({"$limit": page_size, "$offset": len(rows)})
        page = get_json(f"{PORTAL}/resource/{view}.json", params)
        if not isinstance(page, list):
            raise ValueError(f"Unexpected response for {view}: {page}")
        rows.extend(page)
        if len(page) < page_size:
            return rows


def historical_intersection():
    # The 2021 trip label is Rainey/Davis. The kiosk inventory now places that
    # ID at Rainey/Driskill. Use the center of the named 2021 intersection.
    response = get_json(STREETS + "/query", {
        "where": "FULL_STREET_NAME IN ('RAINEY ST','DAVIS ST')",
        "outFields": "FULL_STREET_NAME",
        "returnGeometry": "true",
        "geometry": "-97.7403,30.256,-97.7357,30.265",
        "geometryType": "esriGeometryEnvelope",
        "spatialRel": "esriSpatialRelIntersects",
        "inSR": 4326,
        "outSR": 4326,
        "f": "json",
    })
    endpoints = defaultdict(set)
    for feature in response["features"]:
        street = feature["attributes"]["FULL_STREET_NAME"]
        for path in feature["geometry"]["paths"]:
            for point in (path[0], path[-1]):
                endpoints[street].add(tuple(round(value, 6) for value in point[:2]))
    crossing = endpoints["RAINEY ST"] & endpoints["DAVIS ST"]
    if len(crossing) != 1:
        raise ValueError("The city's street geometry no longer yields one Rainey/Davis crossing")
    return crossing.pop()


def name_words(label):
    return sorted(re.findall(r"[a-z0-9]+", label.lower()))


def station_table(groups, inventory):
    by_id = {station["kiosk_id"]: station for station in inventory if station.get("kiosk_id")}
    if len(by_id) != len(inventory):
        raise ValueError("The city's kiosk inventory has missing or duplicate IDs")
    labels = defaultdict(set)
    for group in groups:
        for field in ("checkout", "return"):
            key = group.get(field + "_kiosk_id")
            if key:
                labels[key].add(group[field + "_kiosk"].strip())

    # These historical trip names match another City kiosk record. The change
    # affects map coordinates only; the station ID in the trip stays intact.
    historical_matches = {"2498": "3794", "3794": "2498", "3455": "2550"}
    stations = []
    for key in sorted(labels, key=int):
        if len(labels[key]) != 1:
            raise ValueError(f"Review multiple February site names for {key}: {labels[key]}")
        name = next(iter(labels[key]))
        station = {"id": key, "name": name}
        if key == "2563" and name == "Rainey/Davis":
            lon, lat = historical_intersection()
            station["locationNote"] = "Approximate dock location at the recorded street intersection."
        else:
            matched_id = historical_matches.get(key, key)
            reference = by_id.get(matched_id, {})
            if matched_id != key:
                if name_words(reference.get("kiosk_name", "")) != name_words(name):
                    raise ValueError(f"Review historical name match for {key}: {name}")
                station["locationNote"] = f"Historical name matches City kiosk location {matched_id}."
            point = reference.get("location", {})
            lon, lat = point.get("longitude"), point.get("latitude")
        station["lon"] = round(float(lon), 6) if lon is not None else None
        station["lat"] = round(float(lat), 6) if lat is not None else None
        stations.append(station)
    return stations


def compile_days(groups, stations):
    index = {station["id"]: i for i, station in enumerate(stations)}
    located = {i for i, s in enumerate(stations) if s["lon"] is not None and s["lat"] is not None}
    days = {}
    for offset in range((END_DAY - FIRST_DAY).days):
        when = (FIRST_DAY + timedelta(days=offset)).isoformat()
        days[when] = {
            "date": when, "total": 0, "hourly": [0] * 24,
            "origins": [0] * len(stations), "arrivals": [0] * len(stations),
            "flows": Counter(), "mapped": 0,
        }
    for group in groups:
        day = days[group["day"][:10]]
        hour, count = int(group["hour"]), int(group["trips"])
        origin = index.get(group.get("checkout_kiosk_id"))
        destination = index.get(group.get("return_kiosk_id"))
        day["total"] += count
        day["hourly"][hour] += count
        if origin is not None:
            day["origins"][origin] += count
        if destination is not None:
            day["arrivals"][destination] += count
        if origin in located and destination in located:
            day["flows"][(origin, destination)] += count
            day["mapped"] += count
    for day in days.values():
        day["flows"] = [[a, b, n] for (a, b), n in sorted(day["flows"].items())]
    return list(days.values())


def build():
    grouping = "day,hour,checkout_kiosk_id,checkout_kiosk,return_kiosk_id,return_kiosk"
    rows = dataset(
        TRIPS_ID,
        select=("date_trunc_ymd(checkout_datetime) AS day,date_extract_hh(checkout_datetime) AS hour,"
                "checkout_kiosk_id,checkout_kiosk,return_kiosk_id,return_kiosk,count(*) AS trips"),
        where=TRIP_DATES, group=grouping, order=grouping,
    )
    kiosks = dataset(KIOSKS_ID, select="kiosk_id,kiosk_name,location", order="kiosk_id")
    stations = station_table(rows, kiosks)
    days = compile_days(rows, stations)
    totals = dataset(
        TRIPS_ID, select="date_trunc_ymd(checkout_datetime) AS day,count(*) AS trips",
        where=TRIP_DATES, group="day", order="day",
    )
    independent = {day["day"][:10]: int(day["trips"]) for day in totals}
    for day in days:
        if day["total"] != independent.get(day["date"], 0):
            raise ValueError(f"Daily group total differs from source total on {day['date']}")

    trip_count = sum(day["total"] for day in days)
    mapped = sum(day["mapped"] for day in days)
    return {
        "timeZone": TIME_ZONE,
        "stations": stations,
        "days": days,
        "coverage": {
            "tripCount": trip_count,
            "mappedTrips": mapped,
            "unmappedTrips": trip_count - mapped,
            "sameStationTrips": sum(n for day in days for a, b, n in day["flows"] if a == b),
            "stationCount": len(stations),
            "locatedStationCount": sum(s["lon"] is not None and s["lat"] is not None for s in stations),
        },
        "sources": {
            "trips": {"title": "City of Austin · Austin MetroBike Trips", "url": f"{PORTAL}/d/{TRIPS_ID}"},
            "stations": {"title": "City of Austin · Austin MetroBike Kiosk Locations", "url": f"{PORTAL}/d/{KIOSKS_ID}"},
            "intersection": {"title": "City of Austin · Street Centerline", "url": STREETS},
        },
        "notes": [
            "All bins use the local checkout date and hour. Arrivals are grouped by their trip’s checkout day.",
            "The City excludes trips under two minutes, rebalancing, and maintenance. Counts describe recorded MetroBike use.",
            "Each flow joins the reported checkout and return kiosks. The dataset does not include ridden paths.",
            "Station coordinates use the City kiosk inventory, with historical name matches and the Rainey/Davis intersection detailed on affected stations.",
        ],
    }


if __name__ == "__main__":
    result = build()
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=OUTPUT.parent) as staging:
        temporary = Path(staging) / OUTPUT.name
        temporary.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        temporary.replace(OUTPUT)
    print(f"Wrote {result['coverage']['tripCount']:,} checkouts and {len(result['stations'])} stations to {OUTPUT}")
