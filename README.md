# Spoke Atlas · When Austin stopped riding

An interactive atlas of Austin MetroBike during the February 2021 winter freeze. Play or scrub 28 days of trips, compare three Mondays, and select a station to explore its departures, returns and most frequent destination. The date and selected station are saved in the URL.

## Findings

| Monday | Recorded checkouts | Stations with departures |
| --- | ---: | ---: |
| February 8 | 365 | 70 |
| February 15 | 12 | 9 |
| February 22 | 380 | 68 |

February had 7,395 recorded checkouts across 75 stations. Of the 70 stations with departures on February 8, 33 had fewer departures on February 22. Riverside/South Lamar recorded 14, 0 and 5 departures across the three Mondays.

## Run locally

Serve the repository root with any static web server. For example, run `python3 -m http.server 3000` and open `http://localhost:3000/`. No keys, dependency installation, or build step are needed to view the atlas.

The browser draws a local street and water basemap onto a cached canvas and animates aggregate origin–destination curves over it. The station table provides a keyboard-accessible alternative to picking map points. Motion respects the operating system’s reduced-motion setting and can be paused independently from day playback.

## Data and interpretation

- The City of Austin supplies the trip and kiosk records. Days and hourly bins use local checkout time. A “return” for a day belongs to a trip that began that day. The city excludes trips under two minutes and staff maintenance and rebalancing trips. [MetroBike trips](https://data.austintexas.gov/d/tyfh-5r8s) · [Kiosk locations](https://data.austintexas.gov/d/qd73-bsdg)
- All recorded station pairs have mapped endpoints. Historic station names reconcile two conflicting kiosk IDs. Rainey/Davis is approximated at its recorded intersection. Each affected station has a location note in `data/rides.json`. Curves encode endpoints and volume. Moving dots indicate direction, and rings represent same-station returns.
- Streets and water come from the 2021 Census TIGER/Line files for Travis County. Park boundaries provide present-day geographic context. Source URLs are embedded in `data/basemap.json`. [Census TIGER/Line](https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.html) · [Austin parks](https://services.arcgis.com/0L95CJ0VTaxqcmED/arcgis/rest/services/BOUNDARIES_city_of_austin_parks/FeatureServer/0)
- The display uses February 1–10, 11–19 and 20–28 as editorial periods to explore the month. City bike-share checkouts measure one transportation mode. [Capital Metro’s after-action report](https://www.capmetro.org/docs/default-source/about-capital-metro-docs/media-center-docs/press-releases-and-news-archive/capmetro-feb21-winter-storm-after-action-report.pdf)

## Rebuild the data

Run `python3 scripts/build_rides.py` to refresh the aggregated trip snapshot using Python’s standard library. To rebuild the basemap, install the versions of `pyshp` and `shapely` listed in `scripts/build_basemap.py`, then run it. Both scripts write into `data/`.

## GitHub Pages

The root contains the complete static site and a `.nojekyll` file. GitHub Pages can publish it directly from `main` with the `/(root)` publishing source. All asset URLs are relative to the repository site.

DM Sans, Instrument Serif, and IBM Plex Mono are bundled locally under their accompanying SIL Open Font Licenses in `assets/fonts/`.
