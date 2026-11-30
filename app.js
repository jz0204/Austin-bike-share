import { MobilityMap } from './atlas-map.js';
import { setupSpatialComparison } from './spatial.js';
import { setupStationProfile } from './station-profile.js';
import { setupWeather } from './weather.js';

const $ = id => document.getElementById(id);
const SVG_NS = 'http://www.w3.org/2000/svg';
const pageSize = 5;
const shortDate = new Intl.DateTimeFormat('en-US', {month:'short', day:'numeric', timeZone:'UTC'});
const weekdayDate = new Intl.DateTimeFormat('en-US', {weekday:'long', month:'short', day:'numeric', timeZone:'UTC'});
const longDate = new Intl.DateTimeFormat('en-US', {dateStyle:'full', timeZone:'UTC'});
const hourFormat = hour => (hour % 12 || 12) + (hour < 12 ? 'am' : 'pm');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function shape(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
  return el;
}
function seriesPath(values, width, height) {
  const max = Math.max(1, ...values);
  return values.map((n,i) => (i ? 'L' : 'M') + (i * width / (values.length - 1)).toFixed(2) + ' ' + (height - n * height / max).toFixed(2)).join(' ');
}
async function getJSON(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Data unavailable (' + response.status + ')');
  return response.json();
}

async function start() {
  const [archive, geography, boundaries, observations] = await Promise.all([
    getJSON('./data/rides.json'), getJSON('./data/basemap.json'),
    getJSON('./data/areas.json').catch(()=>null), getJSON('./data/weather.json').catch(()=>null)
  ]);
  const {stations,days} = archive;
  const dates = days.map(d => new Date(d.date + 'T12:00:00Z'));
  const stationDays = stations.map((_,i) => days.map(d=>d.origins[i]));
  const params = new URLSearchParams(location.search);
  let dayIndex = days.findIndex(d=>d.date===params.get('date'));
  if (dayIndex < 0) dayIndex = 7;
  const savedStation = stations.findIndex(s => String(s.id) === params.get('station'));
  let selected = savedStation < 0 ? null : savedStation;
  let tablePage = 0;
  let timer = null;
  let atlas;
  let tableArea = null;
  let areas = new Map();
  const picker = $('station-picker');
  picker.options[0].textContent='Citywide · all '+stations.length+' stations';
  [...stations].sort((a,b)=>a.name.localeCompare(b.name)).forEach(station=>picker.add(new Option(station.name,station.id)));
  const showProfile = setupStationProfile(archive,goDay);
  const showWeather = observations ? setupWeather(observations,days,goDay) : () => {};
  const slider = $('day-slider');
  const phaseButtons = [...document.querySelectorAll('[data-jump]')];
  const dailyBars = [];
  const hourBars = [];
  const dayPeak = Math.max(...days.map(d=>d.total));

  days.forEach((d,i) => {
    const bar = document.createElement('i');
    if (i >= 10 && i <= 18) bar.classList.add('freeze');
    bar.style.height = Math.max(2, 100 * d.total/dayPeak) + '%';
    $('date-bars').append(bar);dailyBars.push(bar);
  });
  for (let i=0; i<24; i++) {
    const bar=document.createElement('i');
    $('hour-chart').append(bar);hourBars.push(bar);
  }
  $('hero-trace').setAttribute('d',seriesPath(days.map(d=>d.total),108,33));
  slider.max = days.length-1;

  function updateUrl() {
    const url=new URL(location.href);
    url.searchParams.set('date',days[dayIndex].date);
    if (selected===null) url.searchParams.delete('station');
    else url.searchParams.set('station',stations[selected].id);
    if (atlas.view==='2d') url.searchParams.set('view','2d'); else url.searchParams.delete('view');
    if (atlas.view==='3d' && atlas.bearing!==-15 && atlas.bearing!==345) url.searchParams.set('bearing',atlas.bearing); else url.searchParams.delete('bearing');
    if (selected===null && url.hash==='#station-profile') url.hash='replay';
    history.replaceState(null,'',url);
    if (selected!==null) {
      url.hash='station-profile';
      $('profile-link').href=url.href;
    }
  }
  function renderTable() {
    const query=$('station-search').value.trim().toLocaleLowerCase();
    const day=days[dayIndex];
    const visible=tableArea ? tableArea.stations : stations.map((_,i)=>i);
    const sorted=visible.filter(i=>stations[i].name.toLocaleLowerCase().includes(query))
      .sort((a,b)=>day.origins[b]-day.origins[a] || stations[a].name.localeCompare(stations[b].name));
    const pages=Math.max(1,Math.ceil(sorted.length/pageSize));
    tablePage=Math.min(tablePage,pages-1);
    const start=tablePage*pageSize;
    const fragment=document.createDocumentFragment();
    for (const i of sorted.slice(start,start+pageSize)) {
      const tr=document.createElement('tr');
      tr.className='station-row'+(i===selected?' selected':'');
      const name=tr.insertCell();
      const button=document.createElement('button');
      button.type='button';button.className='station-link';button.textContent=stations[i].name;
      button.setAttribute('aria-label','Explore '+stations[i].name);
      name.append(button);
      const trend=tr.insertCell();
      const svg=shape('svg',{viewBox:'-2 -2 94 20',class:'trend-line',role:'img','aria-label':'Daily departures in February, maximum '+Math.max(...stationDays[i])});
      const max=Math.max(1,...stationDays[i]);
      svg.append(shape('path',{d:seriesPath(stationDays[i],90,16)}),shape('circle',{cx:90*dayIndex/27,cy:16-day.origins[i]*16/max,r:1.8}));
      trend.append(svg);
      tr.insertCell().textContent=day.origins[i];
      const end=tr.insertCell();end.className='row-arrow';end.textContent='↗';end.setAttribute('aria-hidden','true');
      tr.addEventListener('click',()=>chooseStation(i,true));
      fragment.append(tr);
    }
    if (!sorted.length) {
      const tr=document.createElement('tr');const td=tr.insertCell();td.colSpan=4;td.className='empty-row';
      td.textContent='No stations match “'+$('station-search').value.trim()+'”.';fragment.append(tr);
    }
    $('station-rows').replaceChildren(fragment);
    $('table-date').textContent='Stations on '+shortDate.format(dates[dayIndex]);
    $('list-range').textContent=sorted.length?(start+1)+'–'+Math.min(start+pageSize,sorted.length)+' of '+sorted.length+' stations':'0 stations';
    $('prev-page').disabled=tablePage===0;
    $('next-page').disabled=tablePage===pages-1;
    $('area-filter').hidden=tableArea===null;
    if (tableArea) $('area-filter').querySelector('span').textContent=tableArea.name+' · '+tableArea.stations.length+' stations';
  }
  function paint() {
    const day=days[dayIndex],date=dates[dayIndex];
    const phase=dayIndex<10?'before':dayIndex<19?'freeze':'recovery';
    document.querySelector('.day-panel').dataset.phase=phase;
    $('phase-tag').textContent={before:'Before the freeze',freeze:'Storm period',recovery:'Recovery period'}[phase];
    $('day-title').textContent=weekdayDate.format(date);
    $('trip-total').textContent=(selected===null?day.total:day.origins[selected]).toLocaleString('en-US');
    $('metric-label').textContent=selected===null?'recorded checkouts':'checkouts from this station';
    $('city-detail').hidden=selected!==null;
    $('station-detail').hidden=selected===null;
    if (selected===null) {
      const max=Math.max(...day.hourly,1);
      day.hourly.forEach((v,i)=>{
        hourBars[i].style.height=(v?Math.max(4,v*100/max):0)+'%';
        hourBars[i].classList.toggle('peak',v===max);
        hourBars[i].title=hourFormat(i)+' · '+v+' checkouts';
      });
      const peaks=day.hourly.flatMap((v,i)=>v===max?[hourFormat(i)]:[]);
      $('hour-chart').setAttribute('aria-label','Hourly checkouts. Peak of '+max+' at '+peaks.join(', ')+'.');
      $('active-count').textContent=day.origins.filter(n=>n>0).length+' / '+stations.length;
    } else {
      $('selected-name').textContent=stations[selected].name;
      $('selected-arrivals').textContent=day.arrivals[selected];
      const outbound=day.flows.filter(f=>f[0]===selected);
      const top=outbound.sort((a,b)=>b[2]-a[2]||stations[a[1]].name.localeCompare(stations[b[1]].name))[0];
      $('selected-destination').textContent=top?(top[1]===selected?'Same station':stations[top[1]].name)+' ('+top[2]+')':'No departures';
    }
    $('day-readout').textContent=shortDate.format(date);
    slider.value=dayIndex;slider.setAttribute('aria-valuetext',longDate.format(date));
    dailyBars.forEach((bar,i)=>bar.classList.toggle('selected',i===dayIndex));
    phaseButtons.forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.jump)===dayIndex));
    $('prev-day').disabled=dayIndex===0;$('next-day').disabled=dayIndex===days.length-1;
    atlas.setDay(day,selected);
    picker.value=selected===null?'':String(stations[selected].id);
    showWeather(dayIndex);
    renderTable();
    updateUrl();
    const areaId=selected===null?null:boundaries?.stationAreas[stations[selected].id];
    showProfile(selected,dayIndex,areas.get(areaId)?.name);
  }
  function syncPlay() {
    const playing=timer!==null;
    const label=playing?'Pause day-by-day replay':'Play day-by-day replay';
    $('play').setAttribute('aria-label',label);$('play').title=label;
    $('play').querySelector('use').setAttribute('href',playing?'#i-pause':'#i-play');
    $('play').querySelector('span').textContent=playing?'Pause':'Play';
  }
  function stop() {
    if (timer!==null) clearInterval(timer);
    timer=null;syncPlay();
  }
  function goDay(i) {
    stop();dayIndex=Math.min(days.length-1,Math.max(0,i));tablePage=0;paint();
  }
  function chooseStation(i,scroll) {
    stop();selected=i;
    if (i!==null && tableArea && !tableArea.stations.includes(i)) {tableArea=null;tablePage=0;}
    paint();
    if (i!==null) atlas.focusStation(i);
    if (scroll && i!==null) {
      $('station-profile').scrollIntoView({behavior:reducedMotion.matches?'instant':'smooth',block:'center'});
      $('station-profile').focus({preventScroll:true});
    }
  }
  function syncMotion() {
    const label=atlas.motion?'Pause flow animation':'Enable flow animation';
    $('flow-motion').setAttribute('aria-label',label);
    $('flow-motion').title=label;
    $('flow-motion').querySelector('span').textContent=atlas.motion?'Motion on':'Motion off';
  }
  const savedBearing = params.has('bearing') ? Number(params.get('bearing')) : -15;
  atlas=new MobilityMap($('map'),geography,stations,i=>chooseStation(i,false),
    params.get('view')==='2d'?'2d':'3d', Number.isFinite(savedBearing)?savedBearing%360:-15);
  function updateCamera() {
    const depth = atlas.view==='3d';
    $('view-3d').setAttribute('aria-pressed',String(depth));
    $('view-2d').setAttribute('aria-pressed',String(!depth));
    $('rotate-map').hidden=!depth;
    $('map-box').dataset.view=atlas.view;
    $('map-encoding').textContent=depth?'Height = checkouts':'Stations';
    $('map-reading').textContent=(depth?'Columns count departures. ':'Dots mark stations. ')+'Curves connect trip endpoints. Moving dots show direction.';
  }
  for (const mode of ['2d','3d']) {
    $('view-'+mode).addEventListener('click',()=>{atlas.setView(mode);updateCamera();updateUrl();});
  }
  $('rotate-map').addEventListener('click',()=>{atlas.rotate();updateUrl();});
  picker.addEventListener('change',()=>{
    const i=stations.findIndex(station=>String(station.id)===picker.value);
    chooseStation(i<0?null:i,false);
  });
  if (boundaries) {
    areas=setupSpatialComparison(boundaries,archive,geography.water,(area,date)=>{
      tableArea=area;selected=null;$('station-search').value='';
      goDay(days.findIndex(d=>d.date===date));
      $('stations').scrollIntoView({behavior:reducedMotion.matches?'instant':'smooth',block:'start'});
      $('station-search').focus({preventScroll:true});
    }, {area:params.get('area'),compare:params.get('compare')});
  } else {
    $('comparison-workbench').hidden=true;$('area-failure').hidden=false;
  }
  $('area-filter').querySelector('button').addEventListener('click',()=>{
    tableArea=null;tablePage=0;renderTable();$('station-search').focus();
  });
  updateCamera();
  $('map-status').hidden=true;
  phaseButtons.forEach(b=>b.addEventListener('click',()=>goDay(Number(b.dataset.jump))));
  $('play').addEventListener('click',()=>{
    if (timer!==null) {stop();return;}
    if (dayIndex===days.length-1) {dayIndex=0;paint();}
    timer=setInterval(()=>{
      dayIndex++;tablePage=0;paint();
      if (dayIndex===days.length-1) stop();
    },1250);
    syncPlay();
  });
  $('prev-day').addEventListener('click',()=>goDay(dayIndex-1));
  $('next-day').addEventListener('click',()=>goDay(dayIndex+1));
  slider.addEventListener('input',()=>goDay(Number(slider.value)));
  $('zoom-in').addEventListener('click',()=>atlas.setZoom(1.35));
  $('zoom-out').addEventListener('click',()=>atlas.setZoom(1/1.35));
  $('recenter').addEventListener('click',()=>{atlas.reset();updateUrl();});
  $('clear-station').addEventListener('click',()=>{chooseStation(null,false);$('day-slider').focus({preventScroll:true});});
  $('flow-motion').addEventListener('click',()=>{atlas.setMotion(!atlas.motion);syncMotion();});
  reducedMotion.addEventListener('change',e=>{atlas.setMotion(!e.matches);if(e.matches)stop();syncMotion();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
  $('station-search').addEventListener('input',()=>{tablePage=0;renderTable();});
  $('prev-page').addEventListener('click',()=>{tablePage=Math.max(0,tablePage-1);renderTable();});
  $('next-page').addEventListener('click',()=>{tablePage++;renderTable();});
  const example=stations.findIndex(s=>s.name==='Riverside/South Lamar');
  if (example>=0) $('spotlight').addEventListener('click',()=>{dayIndex=21;chooseStation(example,true);});
  else $('spotlight').hidden=true;
  syncMotion();paint();
  if (selected!==null) atlas.focusStation(selected);
  if (selected!==null && location.hash==='#station-profile') $('station-profile').scrollIntoView({behavior:'instant'});
  document.fonts?.ready.then(()=>atlas.reproject());
}

const navLinks=[...document.querySelectorAll('.nav-shell nav a')];
function updateNav() {
  const active=[...navLinks].reverse().find(a=>document.querySelector(a.hash).getBoundingClientRect().top<window.innerHeight*.38)||navLinks[0];
  navLinks.forEach(a=>{a.classList.toggle('current',a===active);if(a===active)a.setAttribute('aria-current','location');else a.removeAttribute('aria-current');});
}
addEventListener('scroll',updateNav,{passive:true});updateNav();
start().catch(error=>{
  $('map-status').hidden=false;
  $('map-status').textContent='The local data could not be loaded. Refresh the page to try again.';
  document.querySelectorAll('.replay button, .replay input, .station-section button, .station-section input').forEach(el=>el.disabled=true);
  console.error(error);
});
