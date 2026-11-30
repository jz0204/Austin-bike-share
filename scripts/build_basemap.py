"""Rebuild the offline Austin basemap. Run from any directory with Python 3.10+.

    python -m pip install pyshp==2.3.1 shapely==2.1.2
    python scripts/build_basemap.py

Roads and water come from the archived 2021 TIGER/Line release. The City's
park boundaries are reference cartography and refresh to its current release.
No geographic service or Python dependency is needed to run the finished site.
"""

import io
import json
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zipfile import ZipFile

import shapefile
from shapely import set_precision
from shapely.geometry import box, shape
from shapely.ops import unary_union
from shapely.validation import make_valid


ROOT = Path(__file__).resolve().parents[1]
BOUNDS = (-97.823, 30.205, -97.665, 30.339)
FRAME = box(*BOUNDS)
TIGER = 'https://www2.census.gov/geo/tiger/TIGER2021'
PARKS = ('https://services.arcgis.com/0L95CJ0VTaxqcmED/arcgis/rest/services/'
         'BOUNDARIES_city_of_austin_parks/FeatureServer/0')
ROAD_CLASSES = {'S1100': 'highway', 'S1200': 'major', 'S1400': 'minor',
                'S1630': 'minor', 'S1640': 'minor'}


def download(url):
    request = Request(url, headers={'User-Agent': 'Austin freeze replay basemap builder'})
    with urlopen(request, timeout=60) as response:
        return response.read()


def county_features(layer):
    filename = 'tl_2021_48453_' + layer.lower()
    archive = download(f'{TIGER}/{layer}/{filename}.zip')
    with ZipFile(io.BytesIO(archive)) as files:
        inputs = {ext: io.BytesIO(files.read(f'{filename}.{ext}')) for ext in ('shp', 'shx', 'dbf')}
        with shapefile.Reader(**inputs) as reader:
            for record in reader.iterShapeRecords(bbox=BOUNDS):
                yield record.record, shape(record.shape.__geo_interface__)


def parts(geometry, kind):
    if geometry.is_empty:
        return
    if geometry.geom_type == kind:
        yield geometry
    elif hasattr(geometry, 'geoms'):
        for item in geometry.geoms:
            yield from parts(item, kind)


def coordinates(line):
    # At this display scale, 5 decimal places retain roughly one metre.
    result = []
    for x, y in line.coords:
        point = (round(x, 5), round(y, 5))
        if not result or result[-1] != point:
            result.append(point)
    return tuple(result)


def cartographic_roads():
    roads = {name: set() for name in ('minor', 'major', 'highway')}
    for record, geom in county_features('ROADS'):
        road_class = ROAD_CLASSES.get(record.MTFCC)
        if road_class is None:
            continue
        for line in parts(geom.intersection(FRAME), 'LineString'):
            points = coordinates(line.simplify(0.000034))
            if len(points) >= 2:
                # The county file can list the same geometry under multiple road names.
                roads[road_class].add(min(points, tuple(reversed(points))))
    return {name: sorted(lines) for name, lines in roads.items()}


def cartographic_polygons(geometries):
    # Dissolving removes seams between neighboring water or park parcels.
    clipped = [make_valid(geom).intersection(FRAME) for geom in geometries]
    simplified = unary_union(clipped).simplify(0.000035, preserve_topology=True)
    polygons = set_precision(simplified, grid_size=0.00001)
    output = []
    for polygon in parts(polygons, 'Polygon'):
        if polygon.area < 0.00000005:
            continue
        rings = [coordinates(ring) for ring in [polygon.exterior, *polygon.interiors]]
        output.append([ring for ring in rings if len(ring) >= 4])
    return output


def municipal_parks():
    query = urlencode({'f': 'geojson', 'where': '1=1', 'outFields': 'OBJECTID',
                       'geometryType': 'esriGeometryEnvelope', 'inSR': 4326, 'outSR': 4326,
                       'geometry': ','.join(map(str, BOUNDS)), 'spatialRel': 'esriSpatialRelIntersects',
                       'returnGeometry': 'true', 'orderByFields': 'OBJECTID'})
    response = json.loads(download(f'{PARKS}/query?{query}'))
    if response.get('properties', {}).get('exceededTransferLimit') or response.get('exceededTransferLimit'):
        raise RuntimeError('The park query exceeds the service limit. Paginate before rebuilding.')
    return [shape(feature['geometry']) for feature in response['features'] if feature['geometry']]


def main():
    data = {
        'bounds': BOUNDS,
        'roads': cartographic_roads(),
        'water': cartographic_polygons(geom for _, geom in county_features('AREAWATER')),
        'parks': cartographic_polygons(municipal_parks()),
        'sources': {
            'roads': f'{TIGER}/ROADS/tl_2021_48453_roads.zip',
            'water': f'{TIGER}/AREAWATER/tl_2021_48453_areawater.zip',
            'parks': PARKS,
        },
    }
    target = ROOT / 'data' / 'basemap.json'
    target.parent.mkdir(exist_ok=True)
    temporary = target.with_suffix('.tmp')
    temporary.write_text(json.dumps(data, separators=(',', ':')) + '\n', encoding='utf-8')
    temporary.replace(target)
    print(f'{target.name}: {sum(map(len, data["roads"].values()))} road lines, '
          f'{len(data["water"])} water polygons, {len(data["parks"])} park polygons')


if __name__ == '__main__':
    main()
