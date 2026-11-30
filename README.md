# Spoke Atlas · When Austin stopped riding

An interactive 3D atlas of Austin MetroBike during the February 2021 winter freeze. Scrub 28 days of trips alongside observed weather, compare 14 city planning areas, or open a profile for any of the 75 stations. [Open the live atlas](https://jz0204.github.io/Austin-bike-share/)

[![An oblique map of Austin with station columns sized by checkouts, animated connections, and synchronized trip and temperature timelines.](./assets/preview.webp)](https://jz0204.github.io/Austin-bike-share/)

## Findings

| Monday | Recorded checkouts | Stations with departures |
| --- | ---: | ---: |
| February 8 | 365 | 70 |
| February 15 | 12 | 9 |
| February 22 | 380 | 68 |

February had 7,395 recorded checkouts across 75 stations. Of the 70 stations with departures on February 8, 33 had fewer departures on February 22. Riverside/South Lamar recorded 14, 0 and 5 departures across the three Mondays.

- West University and UT together rose from 128 to 174 departures between February 8 and 22. The other 12 areas fell from 237 to 206. Only five areas recorded departures on the freeze Monday. [Compare the planning areas](https://jz0204.github.io/Austin-bike-share/#patterns)
- Camp Mabry recorded a low of 8°F, a high of 25°F and 5.4 inches of new snow on February 15. Twelve bike-share trips started that day. [Replay February 15](https://jz0204.github.io/Austin-bike-share/?date=2021-02-15)
- The station picker includes docks with zero departures on the selected day. Each profile links to its 28-day history, returns, active days and three-Monday comparison. [Open Riverside/South Lamar](https://jz0204.github.io/Austin-bike-share/?date=2021-02-22&station=2575#station-profile)

## Run locally

Serve the repository root with any static web server. For example, run `python3 -m http.server 3000` and open `http://localhost:3000/`. No keys, dependency installation, or build step are needed to view the atlas.

The browser projects the basemap in two or three dimensions using Canvas. In 3D, column height is proportional to departures at a fixed zoom. Camera rotation and pan use the same projection as station picking. Animated arcs join checkout and return stations. The station picker, planning-area selector, date slider and station chart support keyboard navigation. Motion respects the operating system’s reduced-motion setting.

## Data and interpretation

- The City of Austin supplies the trip and kiosk records. Days and hourly bins use local checkout time. A “return” for a day belongs to a trip that began that day. The city excludes trips under two minutes and staff maintenance and rebalancing trips. [MetroBike trips](https://data.austintexas.gov/d/tyfh-5r8s) · [Kiosk locations](https://data.austintexas.gov/d/qd73-bsdg)
- All recorded station pairs have mapped endpoints. Historic station names reconcile two conflicting kiosk IDs. Rainey/Davis is approximated at its recorded intersection. Each affected station has a location note in `data/rides.json`. Curves encode endpoints and volume. Moving dots indicate direction, and rings represent same-station returns.
- Streets and water come from the 2021 Census TIGER/Line files for Travis County. Park boundaries provide present-day geographic context. Source URLs are embedded in `data/basemap.json`. [Census TIGER/Line](https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.html) · [Austin parks](https://services.arcgis.com/0L95CJ0VTaxqcmED/arcgis/rest/services/BOUNDARIES_city_of_austin_parks/FeatureServer/0)
- Station assignments use full-resolution City planning-area polygons before simplification for display. A departure belongs to the area containing its checkout station. The comparison uses changes in counts, and the return statistic includes trips ending at their origin dock. The City layer is a modern snapshot of named areas. The snapshot metadata, method and geometry fingerprint accompany the data. [Austin planning areas](https://www.arcgis.com/home/item.html?id=95022a0238fc49019d7d4c0d057c)
- The weather track aligns NOAA GHCN-Daily observations by date. Measured zeros, trace amounts and missing observations are distinct in the snapshot. Camp Mabry was 3.4–9.7 km from the docks. Weather and mobility are shown together for descriptive comparison. [NOAA station record](https://www.ncei.noaa.gov/cdo-web/datasets/GHCND/stations/GHCND:USW00013958/detail)
- The display uses February 1–10, 11–19 and 20–28 as editorial periods to explore the month. City bike-share checkouts measure one transportation mode. [Capital Metro’s after-action report](https://www.capmetro.org/docs/default-source/about-capital-metro-docs/media-center-docs/press-releases-and-news-archive/capmetro-feb21-winter-storm-after-action-report.pdf)

## Rebuild the data

Run `python3 scripts/build_rides.py` to refresh the aggregated trip snapshot using Python’s standard library. Run `python3 scripts/build_basemap.py` after installing the versions of `pyshp` and `shapely` listed in that script. Then run `python3 scripts/build_areas.py` and `python3 scripts/build_weather.py`. All four scripts write into `data/`. The area builder accepts `--save-snapshot FILE` and `--snapshot FILE` to reproduce the same City boundary release.

Run `node --test tests/atlas.test.mjs` with Node 22.7 or later to check the area totals, weather alignment, station coverage and camera geometry.

## GitHub Pages

GitHub Pages serves the root of the `gh-pages` branch. After testing a change on `main`, publish the same commit with `git push origin main:gh-pages`. The site uses relative asset URLs and a `.nojekyll` file. [Live site](https://jz0204.github.io/Austin-bike-share/)

DM Sans, Instrument Serif, and IBM Plex Mono are bundled locally under their accompanying SIL Open Font Licenses in `assets/fonts/`.
