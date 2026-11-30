"""Build the atlas's February 2021 weather observations from NOAA GHCN-Daily."""

import json
from datetime import date, timedelta
from math import asin, cos, radians, sin, sqrt
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlencode
from urllib.request import Request, urlopen


DATA = Path(__file__).resolve().parents[1] / "data"
FIRST_DATE = date(2021, 2, 1)
LAST_DATE = date(2021, 2, 28)
STATION_ID = "USW00013958"
STATION_NAME = "AUSTIN CAMP MABRY, TX US"
API = "https://www.ncei.noaa.gov/access/services/data/v1"
QUERY = {
    "dataset": "daily-summaries",
    "stations": STATION_ID,
    "startDate": FIRST_DATE.isoformat(),
    "endDate": LAST_DATE.isoformat(),
    "dataTypes": "TMAX,TMIN,PRCP,SNOW",
    "units": "standard",
    "format": "json",
    "includeAttributes": "true",
    "includeStationName": "true",
    "includeStationLocation": "1",
}
OBSERVATIONS = API + "?" + urlencode(QUERY)


def amount(row, element):
    """Return (amount, is_trace); a missing or QC-flagged value is (None, False)."""
    value = row.get(element)
    if value in (None, ""):
        return None, False
    # GHCN attributes are measurement flag, quality flag, source flag and
    # optional observation time. The service encodes trace amounts as zero.
    measurement, quality, *_ = row[element + "_ATTRIBUTES"].split(",")
    if quality.strip():
        return None, False
    if measurement.strip() == "T":
        return None, True
    return float(value), False


def distance_km(lat, lon, other_lat, other_lon):
    phi, other_phi = radians(lat), radians(other_lat)
    a = sin((other_phi - phi) / 2) ** 2
    a += cos(phi) * cos(other_phi) * sin(radians(other_lon - lon) / 2) ** 2
    return 6371.0088 * 2 * asin(sqrt(a))


def build():
    request = Request(OBSERVATIONS, headers={"User-Agent": "Austin-Freeze-Replay/1.0"})
    with urlopen(request, timeout=40) as response:
        rows = json.load(response)
    rows.sort(key=lambda row: row["DATE"])
    expected = [
        (FIRST_DATE + timedelta(days=offset)).isoformat()
        for offset in range((LAST_DATE - FIRST_DATE).days + 1)
    ]
    if [row["DATE"] for row in rows] != expected:
        raise ValueError("Expected exactly one observation per February date")
    if any((row["STATION"], row["NAME"]) != (STATION_ID, STATION_NAME) for row in rows):
        raise ValueError("Unexpected NOAA station in the response")

    coordinates = {(float(row["LATITUDE"]), float(row["LONGITUDE"])) for row in rows}
    if len(coordinates) != 1:
        raise ValueError("Review station coordinates for this date range")
    lat, lon = coordinates.pop()
    rides = json.loads((DATA / "rides.json").read_text(encoding="utf-8"))
    if [day["date"] for day in rides["days"]] != expected:
        raise ValueError("Ride and weather dates do not align")
    distances = [
        distance_km(lat, lon, kiosk["lat"], kiosk["lon"])
        for kiosk in rides["stations"] if kiosk["lat"] is not None and kiosk["lon"] is not None
    ]

    days = []
    for row in rows:
        low, _ = amount(row, "TMIN")
        high, _ = amount(row, "TMAX")
        if low is None or high is None or low > high:
            raise ValueError(f"Unusable minimum or maximum temperature on {row['DATE']}")
        snow, snow_trace = amount(row, "SNOW")
        precip, precip_trace = amount(row, "PRCP")
        days.append({
            "date": row["DATE"], "minF": low, "maxF": high,
            "snowIn": snow, "snowTrace": snow_trace,
            "precipIn": precip, "precipTrace": precip_trace,
        })

    return {
        "station": {
            "id": STATION_ID, "name": "Austin Camp Mabry", "lat": lat, "lon": lon,
            "nearestKioskKm": round(min(distances), 1), "farthestKioskKm": round(max(distances), 1),
        },
        "units": {"temperature": "°F", "precipitation": "inches", "snowfall": "inches"},
        "sources": {
            "observations": {"title": "NOAA NCEI · GHCN-Daily observations", "url": OBSERVATIONS},
            "station": {
                "title": "NOAA NCEI · Austin Camp Mabry station details",
                "url": "https://www.ncei.noaa.gov/cdo-web/datasets/GHCND/stations/GHCND:" + STATION_ID + "/detail",
            },
            "documentation": {
                "title": "NOAA · GHCN-Daily field and flag definitions",
                "url": "https://www.ncei.noaa.gov/pub/data/ghcn/daily/readme.txt",
            },
        },
        "notes": [
            "NOAA's local station dates are paired with the Austin checkout dates. Values are observed daily extrema and totals.",
            "Camp Mabry is one observing site north of the bike-share network. Temperature, snow and ice conditions can differ at individual docks.",
            "The API was queried in standard units. Snowfall measures newly fallen snow. Precipitation includes the liquid equivalent of frozen precipitation.",
            "A trace has a null amount and a true trace flag. A missing or quality-flagged amount is null with a false trace flag. Zero is reported as a measured zero.",
        ],
        "days": days,
    }


if __name__ == "__main__":
    weather = build()
    target = DATA / "weather.json"
    with TemporaryDirectory(dir=DATA) as directory:
        temporary = Path(directory) / target.name
        temporary.write_text(json.dumps(weather, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        temporary.replace(target)
    print(f"Wrote {len(weather['days'])} daily {weather['station']['name']} observations to {target}")
