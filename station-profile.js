import { mondayCounts } from './spatial.js';

export function setupStationProfile(archive, onDay) {
  const el = id => document.getElementById(id);
  const section = el('station-profile');
  const days = archive.days;
  const threeMondays = ['2021-02-08','2021-02-15','2021-02-22'].map(date=>days.findIndex(day=>day.date===date));
  const profiles = archive.stations.map((_,i) => {
    const starts = days.map(day=>day.origins[i]);
    return {starts, departures:starts.reduce((sum,n)=>sum+n,0),
      returns:days.reduce((sum,d)=>sum+d.arrivals[i],0), active:starts.filter(n=>n>0).length,
      max:Math.max(1,...starts), mondays:threeMondays.map(index=>starts[index])};
  });
  const buttons = days.map((d,i) => {
    const button=document.createElement('button');
    button.setAttribute('type','button');
    button.append(document.createElement('i'));
    button.addEventListener('click',()=>onDay(i));
    button.addEventListener('keydown',e=>{
      const options = {ArrowLeft:Math.max(0,i-1),ArrowRight:Math.min(days.length-1,i+1),Home:0,End:days.length-1};
      if (Object.hasOwn(options,e.key)) {e.preventDefault();const next=options[e.key];onDay(next);buttons[next].focus({preventScroll:true});}
    });
    return button;
  });
  el('profile-bars').append(...buttons);
  return (stationIndex,dayIndex,areaName) => {
    section.hidden=stationIndex===null;
    if (stationIndex===null) return;
    const station=archive.stations[stationIndex], profile=profiles[stationIndex];
    el('profile-title').textContent=station.name;
    el('profile-area').textContent=areaName ? areaName+' · Station profile' : 'Station profile';
    el('profile-departures').textContent=profile.departures.toLocaleString('en-US');
    el('profile-returns').textContent=profile.returns.toLocaleString('en-US');
    el('profile-days').textContent=profile.active+' / '+days.length;
    el('profile-chart-date').textContent='Feb '+(dayIndex+1)+' · '+profile.starts[dayIndex]+' starts';
    buttons.forEach((button,i)=>{
      button.firstChild.style.height=Math.max(3,100*profile.starts[i]/profile.max)+'%';
      button.classList.toggle('empty',profile.starts[i]===0);
      button.tabIndex=i===dayIndex?0:-1;
      button.setAttribute('aria-pressed',String(i===dayIndex));
      const text='Feb '+(i+1)+' · '+profile.starts[i]+' departures';
      button.setAttribute('aria-label',text);button.title=text;
    });
    mondayCounts(el('profile-counts'),profile.mondays,threeMondays.indexOf(dayIndex));
    el('profile-location').hidden=!station.locationNote;
    el('profile-location').textContent=station.locationNote || '';
  };
}
