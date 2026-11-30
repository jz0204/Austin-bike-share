import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { areaStatistics } from '../spatial.js';
import { MobilityMap } from '../atlas-map.js';

const read = file => JSON.parse(readFileSync(new URL('../data/' + file + '.json', import.meta.url)));
const archive = read('rides');
const boundaries = read('areas');
const weather = read('weather');
const areas = areaStatistics(boundaries,archive);

test('all stations have one named area and each comparison reconciles with observed trips', () => {
  assert.equal(archive.stations.length,75);
  assert.equal(areas.size,14);
  const assigned = [...areas.values()].flatMap(a => a.stations);
  assert.equal(assigned.length,75);
  assert.equal(new Set(assigned).size,75);
  for (const [monday, day] of [7,14,21].entries()) {
    let total = 0;
    for (const area of areas.values()) {
      assert.equal(area.counts[monday],area.stations.reduce((n,i)=>n+archive.days[day].origins[i],0));
      const within = archive.days[day].flows
        .filter(([start,end]) => area.stations.includes(start) && area.stations.includes(end))
        .reduce((n,trip)=>n+trip[2],0);
      assert.equal(area.within[monday],within);
      total += area.counts[monday];
    }
    assert.equal(total,archive.days[day].total);
  }
  assert.deepEqual(areas.get('west-university').counts,[86,4,112]);
  assert.deepEqual(areas.get('ut').counts,[42,0,62]);
  assert.equal([...areas.values()].filter(a=>a.counts[1]>0).length,5);
});

test('the weather series aligns with every replay day and keeps trace distinct from zero', () => {
  assert.equal(weather.station.id,'USW00013958');
  assert.deepEqual(weather.days.map(d=>d.date),archive.days.map(d=>d.date));
  assert.equal(weather.days[14].minF,8);assert.equal(weather.days[14].maxF,25);
  assert.equal(weather.days[14].snowIn,5.4);
  assert.equal(weather.days[16].snowIn,null);assert.equal(weather.days[16].snowTrace,true);
  assert.equal(weather.days[7].snowIn,0);assert.equal(weather.days[7].snowTrace,false);
});

test('the oblique camera rotates ground points and picks the visible height of a station', () => {
  const map = Object.assign(Object.create(MobilityMap.prototype), {
    width:650,height:420,zoom:1,view:'3d',bearing:0,center:[-97.74,30.27],
    stations:[{lon:-97.74,lat:30.27},{lon:-97.73,lat:30.27}],
    canvas:{parentElement:{style:{setProperty(){}}}},paintBase(){},paintFlows(){}
  });
  map.reproject();
  const [x,y]=map.points[0];
  assert.ok(map.points[1][0]>x);
  assert.deepEqual(map.project(map.center,25),[x,y-25*map.lift]);
  map.towerHeights=[50,0];
  assert.equal(map.nearest(x,y-40),0);
  map.bearing=90;map.reproject();
  assert.ok(map.points[1][1]<y);
  map.view='2d';map.reproject();map.towerHeights=[0,0];
  assert.deepEqual(map.project(map.center,25),map.points[0]);
  assert.equal(map.nearest(map.points[0][0],map.points[0][1]-40),null);
});
