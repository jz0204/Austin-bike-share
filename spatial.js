const SVG = 'http://www.w3.org/2000/svg';
const MONDAYS = ['2021-02-08', '2021-02-15', '2021-02-22'];
const COLORS = ['#7da9db', '#435e80', '#40483e', '#708d53', '#bddb79'];
const number = n => n.toLocaleString('en-US');
const signed = n => n < 0 ? '−' + number(Math.abs(n)) : n > 0 ? '+' + number(n) : '0';
const color = n => COLORS[n <= -10 ? 0 : n < 0 ? 1 : n === 0 ? 2 : n < 10 ? 3 : 4];

function svg(tag, attributes) {
  const element = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

export function mondayCounts(parent, values, selected) {
  const fragment = document.createDocumentFragment();
  values.forEach((value, i) => {
    const cell = document.createElement('div');
    const label = document.createElement('span');
    const count = document.createElement('strong');
    cell.classList.toggle('in-comparison', i === selected);
    label.textContent = ['Feb 8', 'Feb 15', 'Feb 22'][i];
    count.textContent = number(value);
    cell.append(label, count);
    fragment.append(cell);
  });
  parent.replaceChildren(fragment);
}

export function areaStatistics(boundaries, archive) {
  const records = new Map(boundaries.areas.map(area => [area.id, {
    ...area, stations: [], counts: [0, 0, 0], within: [0, 0, 0]
  }]));
  const assignments = archive.stations.map(station => boundaries.stationAreas[station.id] || 'unassigned');
  if (assignments.includes('unassigned')) {
    records.set('unassigned', {id:'unassigned', name:'Outside mapped areas', polygons:[], stations:[], counts:[0,0,0], within:[0,0,0]});
  }
  assignments.forEach((id, index) => records.get(id).stations.push(index));
  MONDAYS.forEach((date, monday) => {
    const day = archive.days.find(row => row.date === date);
    for (const [origin, destination, trips] of day.flows) {
      const area = records.get(assignments[origin]);
      area.counts[monday] += trips;
      if (assignments[destination] === area.id) area.within[monday] += trips;
    }
  });
  return records;
}

function drawAreas(map, records, stations, water, select) {
  // Preserve ground aspect at Austin's latitude. Frame the historical station network.
  const cosine = Math.cos(30.27 * Math.PI / 180);
  const lons = stations.map(s => s.lon), lats = stations.map(s => s.lat);
  const west = Math.min(...lons), east = Math.max(...lons);
  const south = Math.min(...lats), north = Math.max(...lats);
  const scale = Math.min(485 / ((east-west)*cosine), 266 / (north-south));
  const xy = ([lon,lat]) => [280 + (lon-(east+west)/2)*scale*cosine, 165 - (lat-(north+south)/2)*scale];
  const ringPath = ring => ring.map((p,i) => (i ? 'L' : 'M') + xy(p).map(n => n.toFixed(1)).join(' ')).join('') + 'Z';
  const outline = polygons => polygons.map(poly => poly.map(ringPath).join('')).join('');
  const shapes = new Map();
  for (const area of records.values()) {
    if (!area.polygons.length) continue;
    const path = svg('path', {d:outline(area.polygons), 'fill-rule':'evenodd', class:'area-shape', tabindex:0, role:'button'});
    path.addEventListener('click', () => select(area.id));
    path.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {e.preventDefault();select(area.id);}
    });
    map.append(path);
    shapes.set(area.id,path);
  }
  map.append(svg('path', {d:outline(water), class:'area-water', 'fill-rule':'evenodd'}));
  const dots = svg('g', {class:'area-stations', 'aria-hidden':'true'});
  stations.forEach(station => {
    const [cx,cy] = xy([station.lon,station.lat]);
    dots.append(svg('circle', {cx,cy,r:1.85}));
  });
  const northMark = svg('text', {x:539,y:26,'text-anchor':'end',class:'map-annotation'});
  northMark.textContent = 'N ↑';
  const kilometre = scale / 111.2;
  const scaleBar = svg('path', {d:'M19 305v4h'+kilometre.toFixed(1)+'v-4',class:'area-scale'});
  const scaleText = svg('text', {x:19,y:301,class:'map-annotation'});
  scaleText.textContent = '1 km';
  const label = svg('text', {'text-anchor':'middle',class:'area-label','aria-hidden':'true'});
  map.append(dots,northMark,scaleBar,scaleText,label);
  return (selected, monday) => {
    for (const [id,path] of shapes) {
      const area=records.get(id);
      const delta=area.counts[monday]-area.counts[0];
      path.setAttribute('fill',color(delta));
      path.setAttribute('aria-pressed',String(id===selected.id));
      path.setAttribute('aria-label',area.name+', change of '+signed(delta)+' departures');
    }
    const points = selected.stations.map(i => xy([stations[i].lon,stations[i].lat]));
    label.textContent = points.length && selected.polygons.length ? selected.name : '';
    label.setAttribute('x',String(Math.max(80,Math.min(480,points.reduce((n,p)=>n+p[0],0)/(points.length||1)))));
    label.setAttribute('y',String(Math.max(24,points.reduce((n,p)=>n+p[1],0)/(points.length||1)-12)));
  };
}

export function setupSpatialComparison(boundaries, archive, water, onBrowse, saved) {
  const el = id => document.getElementById(id);
  const records = areaStatistics(boundaries,archive);
  const picker = el('area-picker');
  for (const r of [...records.values()].sort((a,b) => a.name.localeCompare(b.name))) picker.add(new Option(r.name,r.id));
  let selected = records.get(saved.area) || records.get('west-university') || records.values().next().value;
  let monday = saved.compare === 'freeze' ? 1 : 2;
  const buttons = [...document.querySelectorAll('[data-compare]')];
  const recolor = drawAreas(el('district-map'),records,archive.stations,water,choose);
  const updateQuery = () => {
    const url = new URL(location.href);
    if (selected.id === 'west-university') url.searchParams.delete('area'); else url.searchParams.set('area',selected.id);
    if (monday === 2) url.searchParams.delete('compare'); else url.searchParams.set('compare','freeze');
    history.replaceState(null,'',url);
  };
  function choose(id) {
    selected = records.get(id);
    render();
    updateQuery();
  }
  function render() {
    picker.value=selected.id;
    const count = selected.counts[monday], delta = count-selected.counts[0];
    const change = el('area-delta');
    change.textContent=signed(delta);
    change.dataset.sign=delta < 0 ? 'negative' : delta > 0 ? 'positive' : 'even';
    mondayCounts(el('area-counts'),selected.counts,monday);
    const within = selected.within[monday];
    el('area-connections').textContent = count
      ? number(within)+' of '+number(count)+' trips starting here returned to a station in the same area on Feb '+(monday===1?'15.':'22.')
      : 'No trips started at these stations on Feb '+(monday===1?'15.':'22.');
    el('area-stations').firstChild.nodeValue='Browse '+selected.stations.length+' '+(selected.stations.length===1?'station':'stations')+' in this area ';
    buttons.forEach(b => b.setAttribute('aria-pressed',String(b.dataset.compare===(monday===1?'freeze':'recovery'))));
    recolor(selected,monday);
    const ranked=[...records.values()].map(area => ({area,delta:area.counts[monday]-area.counts[0]}))
      .sort((a,b) => Math.abs(b.delta)-Math.abs(a.delta) || a.area.name.localeCompare(b.area.name)).slice(0,3);
    const rows=ranked.map(({area,delta}) => {
      const button=document.createElement('button');
      const name=document.createElement('span'), value=document.createElement('strong');
      const track=document.createElement('i');
      name.textContent=area.name;value.textContent=signed(delta);
      button.dataset.sign=delta < 0 ? 'negative' : 'positive';
      button.style.setProperty('--bar',Math.abs(delta)/Math.max(1,Math.abs(ranked[0].delta))*48+'%');
      button.setAttribute('aria-label','Compare '+area.name+', change of '+signed(delta)+' departures');
      button.setAttribute('aria-pressed',String(area.id===selected.id));
      button.append(name,track,value);
      button.addEventListener('click',()=>{choose(area.id);picker.focus({preventScroll:true});});
      return button;
    });
    el('area-ranks').replaceChildren(...rows);
  }
  picker.addEventListener('change',()=>choose(picker.value));
  buttons.forEach(button=>button.addEventListener('click',()=>{
    monday=button.dataset.compare==='freeze'?1:2;render();updateQuery();
  }));
  el('area-stations').addEventListener('click',()=>onBrowse(selected,MONDAYS[monday]));
  el('area-source').href=boundaries.source.url;
  render();
  return records;
}
