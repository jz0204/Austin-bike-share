export function setupWeather(source, days, onChoose) {
  const track = document.getElementById('weather-track');
  const plot = document.getElementById('weather-plot');
  const values = new Map(source.days.map(day => [day.date, day]));
  const series = days.map(day => values.get(day.date));
  const measured = series.filter(day => Number.isFinite(day?.minF) && Number.isFinite(day?.maxF));
  if (!measured.length) return () => {};
  const floor = Math.floor(Math.min(32, ...measured.map(d=>d.minF))/10)*10;
  const ceiling = Math.ceil(Math.max(32, ...measured.map(d=>d.maxF))/10)*10;
  const range = Math.max(1,ceiling-floor);
  const percent = value => 100*(value-floor)/range;
  plot.style.setProperty('--freezing',percent(32)+'%');
  const bars = series.map(day => {
    const slot = document.createElement('span');
    if (Number.isFinite(day?.minF) && Number.isFinite(day?.maxF)) {
      const bar=document.createElement('i');
      bar.style.bottom=percent(day.minF)+'%';
      bar.style.height=Math.max(3,(day.maxF-day.minF)*100/range)+'%';
      slot.title=day.date+' · '+day.minF+'–'+day.maxF+'°F';
      slot.classList.toggle('frozen',day.maxF<=32);
      slot.append(bar);
    }
    return slot;
  });
  document.getElementById('weather-bars').append(...bars);
  plot.addEventListener('click',e=>{
    const box=plot.getBoundingClientRect();
    onChoose(Math.min(days.length-1,Math.max(0,Math.floor((e.clientX-box.left)/box.width*days.length))));
  });
  track.hidden=false;
  return index => {
    const day=series[index];
    let label='Observation unavailable';
    if (Number.isFinite(day?.minF) && Number.isFinite(day?.maxF)) {
      label=day.minF+'–'+day.maxF+'°F';
      if (day.snowIn>0) label+=' · '+day.snowIn+' in snow';
      else if (day.snowTrace) label+=' · trace snow';
    }
    document.getElementById('weather-value').textContent=label;
    plot.setAttribute('aria-label','Austin Camp Mabry daily low and high temperatures. Freezing reference at 32 degrees Fahrenheit. '+days[index].date+', '+label+'. Choose a date with the replay slider.');
    bars.forEach((slot,i)=>slot.classList.toggle('current',i===index));
  };
}
