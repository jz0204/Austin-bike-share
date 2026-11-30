// Local equirectangular projection centred on Austin. Coordinates are longitude, latitude.
const COS_LAT = Math.cos(30.27 * Math.PI / 180);
const HOME = [-97.7425, 30.2687];
const PLACE_LABELS = [
  ['DOWNTOWN', -97.7448, 30.2672], ['EAST AUSTIN', -97.7135, 30.2665],
  ['UNIVERSITY OF TEXAS', -97.7354, 30.2865], ['ZILKER', -97.7733, 30.2633],
  ['OLD WEST AUSTIN', -97.7658, 30.2944], ['BOULDIN CREEK', -97.7569, 30.2419],
  ['CLARKSVILLE', -97.7648, 30.2801], ['HOLLY', -97.7104, 30.2533],
  ['HYDE PARK', -97.7295, 30.3068], ['BARTON HILLS', -97.7852, 30.2484],
  ['SOUTH CONGRESS', -97.7484, 30.2315]
];

function offscreen() {
  return document.createElement('canvas');
}
function makePath(lines, project, close = false) {
  const path = new Path2D();
  for (const line of lines) {
    line.forEach((position, i) => {
      const [x, y] = project(position);
      if (i === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    });
    if (close) path.closePath();
  }
  return path;
}
function at(flow, t) {
  if (flow.loop) {
    const a = 2 * Math.PI * t;
    return [flow.x + flow.r * Math.sin(a), flow.y - flow.r + flow.r * Math.cos(a)];
  }
  const u = 1 - t;
  return [u * u * flow.x + 2 * u * t * flow.cx + t * t * flow.tx,
    u * u * flow.y + 2 * u * t * flow.cy + t * t * flow.ty];
}
function trim(value, lo, hi) { return Math.min(hi, Math.max(lo, value)); }

export class MobilityMap {
  constructor(canvas, geography, stations, onSelect) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.base = offscreen();
    this.overlay = offscreen();
    this.geography = geography;
    this.stations = stations;
    this.onSelect = onSelect;
    this.center = [...HOME];
    this.zoom = 1;
    this.selection = null;
    this.frame = null;
    this.motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.visible = true;
    this.tip = document.getElementById('map-tip');
    this.drawFrame = this.drawFrame.bind(this);
    this.project = this.project.bind(this);
    this.bindGestures();
    new ResizeObserver(() => this.resize()).observe(canvas);
    new IntersectionObserver(entries => {
      this.visible = entries[0].isIntersecting;
      this.schedule();
    }).observe(canvas);
    document.addEventListener('visibilitychange', () => this.schedule());
    this.resize();
  }
  resize() {
    const box = this.canvas.getBoundingClientRect();
    this.width = Math.round(box.width);
    this.height = Math.round(box.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (!this.width || !this.height) return;
    for (const layer of [this.canvas, this.base, this.overlay]) {
      layer.width = Math.round(this.width * this.dpr);
      layer.height = Math.round(this.height * this.dpr);
    }
    this.reproject();
  }
  project([lon, lat]) {
    return [(lon - this.center[0]) * this.scale * COS_LAT + this.width / 2,
      (this.center[1] - lat) * this.scale + this.height / 2];
  }
  reproject() {
    if (!this.width || !this.height) return;
    this.scale = Math.min(this.width / (.095 * COS_LAT), this.height / .058) * this.zoom;
    this.points = this.stations.map(s => this.project([s.lon, s.lat]));
    this.paintBase();
    this.paintFlows();
  }
  paintBase() {
    const ctx = this.base.getContext('2d');
    const { width:w, height:h, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#1c231f';
    ctx.fillRect(0, 0, w, h);
    const drawPolygons = (polys, fill, stroke) => {
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = .7;
      for (const poly of polys) {
        const p = makePath(poly, this.project, true);
        ctx.fill(p, 'evenodd');
        ctx.stroke(p);
      }
    };
    drawPolygons(this.geography.parks, '#263b2d', '#344735');
    drawPolygons(this.geography.water, '#2d4d55', '#4a676b');
    const roads = this.geography.roads;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const [lines, color, weight] of [[roads.minor, '#39423b', .66], [roads.major, '#586055', 1.05], [roads.highway, '#6d705a', 1.55]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = weight * Math.sqrt(this.zoom);
      ctx.stroke(makePath(lines, this.project));
    }
    const vignette = ctx.createRadialGradient(w * .50, h * .52, w * .15, w * .50, h * .52, w * .70);
    vignette.addColorStop(0, 'rgba(10,15,11,0)');
    vignette.addColorStop(1, 'rgba(8,13,9,.43)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = (w < 420 ? '8' : '10') + 'px "IBM Plex Mono", monospace';
    if ('letterSpacing' in ctx) ctx.letterSpacing = w < 420 ? '.7px' : '1.1px';
    const labels = [];
    for (const [label, lon, lat] of PLACE_LABELS) {
      const [x, y] = this.project([lon, lat]);
      const half = ctx.measureText(label).width / 2 + 5;
      if (x - half < 1 || x + half > w - 1 || y < 16 || y > h - 18) continue;
      if (labels.some(l => Math.abs(y - l.y) < 15 && Math.abs(x - l.x) < half + l.half)) continue;
      labels.push({x, y, half});
      ctx.strokeStyle = '#202821';ctx.lineWidth = 3;
      ctx.strokeText(label, x, y);
      ctx.fillStyle = '#a0ada2';ctx.fillText(label, x, y);
    }
    const [rx, ry] = this.project([-97.7295, 30.2517]);
    ctx.save();ctx.translate(rx, ry);ctx.rotate(.30);
    ctx.font = 'italic 13px Georgia, serif';if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    ctx.fillStyle = '#8bafb7';ctx.fillText('Lady Bird Lake', 0, 0);ctx.restore();
  }
  setDay(day, selected = null) {
    this.day = day;
    this.selection = selected;
    this.hideTip();
    this.paintFlows();
  }
  paintFlows() {
    if (!this.points) return;
    const ctx = this.overlay.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.traces = [];
    if (!this.day) {this.schedule();return;}
    const filtered = this.selection !== null;
    const active = new Set();
    for (const [a, b, count] of this.day.flows) {
      if (filtered && a !== this.selection && b !== this.selection) continue;
      const [x, y] = this.points[a], [tx, ty] = this.points[b];
      if (Math.max(x, tx) < -60 || Math.min(x, tx) > this.width + 60 || Math.max(y, ty) < -90 || Math.min(y, ty) > this.height + 90) continue;
      const dx = tx - x, dy = ty - y;
      const dist = Math.hypot(dx, dy);
      const offset = Math.min(63, dist * .20);
      const cx = (x + tx) / 2 + dy * offset / (dist || 1);
      const cy = (y + ty) / 2 - dx * offset / (dist || 1);
      const loop = a === b || dist < 1;
      const r = Math.min(11, 3.2 + Math.log2(1 + count) * 1.35);
      const f = {x,y,tx,ty,cx,cy,loop,r,count,phase:((a * 137 + b * 53 + 17) % 251) / 251,
        speed:1 / (3.6 + Math.min(4.8, dist / 75))};
      this.traces.push(f);
      active.add(a);active.add(b);
      ctx.beginPath();
      if (loop) ctx.arc(x, y - r, r, 0, Math.PI * 2);
      else {ctx.moveTo(x,y);ctx.quadraticCurveTo(cx,cy,tx,ty);}
      const alpha = Math.min(.80, .20 + Math.log2(count + 1) * .12 + (filtered ? .19 : 0));
      ctx.strokeStyle = 'rgba(184,235,124,' + alpha + ')';
      ctx.lineWidth = (filtered ? 1 : .64) + Math.log2(count + 1) * .34;
      ctx.stroke();
    }
    this.points.forEach(([x,y], i) => {
      if (x < -10 || x > this.width+10 || y < -10 || y > this.height+10) return;
      const selected = i === this.selection;
      const used = active.has(i);
      const radius = selected ? 4.5 : used ? 1.8 + Math.min(2.1, Math.sqrt(this.day.origins[i]) * .22) : 1.6;
      if (used || selected) {
        ctx.beginPath();ctx.arc(x,y,radius + 2,0,Math.PI*2);
        ctx.fillStyle = selected ? '#cafa8059' : '#cafa8016';ctx.fill();
      }
      ctx.beginPath();ctx.arc(x,y,radius,0,Math.PI*2);
      ctx.fillStyle = selected ? '#f6ffe8' : used ? '#bccf9b' : '#748074';ctx.fill();
      if (selected) {ctx.beginPath();ctx.arc(x,y,8.5,0,Math.PI*2);ctx.strokeStyle='#f5ffdf';ctx.lineWidth=1.3;ctx.stroke();}
    });
    this.schedule();
  }
  schedule() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    if (!document.hidden && this.visible) this.drawFrame(performance.now());
  }
  drawFrame(now) {
    this.frame = null;
    const ctx = this.ctx;
    ctx.setTransform(1,0,0,1,0,0);
    ctx.drawImage(this.base,0,0);
    ctx.drawImage(this.overlay,0,0);
    if (!this.motion || !this.day || document.hidden || !this.visible) return;
    ctx.setTransform(this.dpr,0,0,this.dpr,0,0);
    ctx.lineCap='round';
    const seconds = now / 1000;
    for (const f of this.traces) {
      const cycle = 1 + 2.6 / f.count;
      const pos = (seconds * f.speed + f.phase * cycle) % cycle;
      if (pos >= 1) continue;
      const [x,y] = at(f,pos);
      const [px,py] = at(f, Math.max(0, pos - .038));
      ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(x,y);
      ctx.strokeStyle='rgba(216,255,158,.64)';ctx.lineWidth=1.8;ctx.stroke();
      ctx.beginPath();ctx.arc(x,y,f.count > 2 ? 1.65 : 1.15,0,Math.PI*2);ctx.fillStyle='#e5ffbb';ctx.fill();
    }
    this.frame = requestAnimationFrame(this.drawFrame);
  }
  setMotion(enabled) {this.motion = enabled;this.schedule();}
  setZoom(multiplier) {
    this.zoom = trim(this.zoom * multiplier, .85, 5);
    this.hideTip();this.reproject();
  }
  reset() {this.zoom=1;this.center=[...HOME];this.hideTip();this.reproject();}
  focusStation(index) {
    const [x,y] = this.points[index];
    if (x < 20 || x > this.width - 20 || y < 20 || y > this.height - 20) {
      const s = this.stations[index];this.center=[s.lon,s.lat];this.reproject();
    }
  }
  nearest(x,y) {
    let best=null, distance=11;
    this.points.forEach(([px,py],i) => {
      const d=Math.hypot(px-x,py-y);
      if (d < distance) {distance=d;best=i;}
    });
    return best;
  }
  hideTip() {this.tip.hidden=true;this.canvas.classList.remove('is-over');}
  bindGestures() {
    let start=null;
    const local = e => {
      const box=this.canvas.getBoundingClientRect();
      return [e.clientX-box.left,e.clientY-box.top];
    };
    this.canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !e.isPrimary) return;
      const [x,y]=local(e);
      start={x,y,lon:this.center[0],lat:this.center[1],moved:false};
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', e => {
      const [x,y]=local(e);
      if (!start) {
        if (e.pointerType==='touch') return;
        const i=this.nearest(x,y);
        if (i===null) {this.hideTip();return;}
        this.canvas.classList.add('is-over');
        this.tip.textContent=this.stations[i].name;this.tip.hidden=false;
        this.tip.style.left=trim(x+10,4,this.width-this.tip.offsetWidth-4)+'px';
        this.tip.style.top=trim(y-30,4,this.height-this.tip.offsetHeight-4)+'px';
        return;
      }
      const dx=x-start.x,dy=y-start.y;
      if (Math.hypot(dx,dy)<4 && !start.moved) return;
      start.moved=true;
      this.hideTip();this.canvas.classList.add('is-dragging');
      const [west,south,east,north]=this.geography.bounds;
      this.center=[trim(start.lon-dx/(this.scale*COS_LAT),west,east),trim(start.lat+dy/this.scale,south,north)];
      this.reproject();
    });
    const finish = e => {
      if (!start) return;
      const click=!start.moved && e.type==='pointerup';start=null;
      this.canvas.classList.remove('is-dragging');
      if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
      if (click) this.onSelect(this.nearest(...local(e)));
    };
    this.canvas.addEventListener('pointerup',finish);
    this.canvas.addEventListener('pointercancel',finish);
    this.canvas.addEventListener('pointerleave',()=>this.hideTip());
  }
}
