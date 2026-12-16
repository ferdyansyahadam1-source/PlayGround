(() => {
  'use strict';
  const canvas = document.querySelector('#scene');
  const ctx = canvas.getContext('2d', { alpha: false });
  const $ = (s) => document.querySelector(s);
  const ui = { briefing: $('#missionPanel'), hud: $('#hud'), pause: $('#pausePanel'), end: $('#endPanel'), start: $('#startNote'), ammo: $('#ammoNum'), clip: $('#clipNum'), health: $('#healthNum'), healthBar: $('#healthBar'), count: $('#objectiveCount'), progress: $('#objectiveBar'), hit: $('#hitMarker'), toast: $('#toast'), flash: $('#screenFlash'), warning: $('#ammoWarning') };
  const maps = {
    normandy: { name: 'NORMANDY, FRANCE', weather: 'OVERCAST · DAWN', ground: [116, 111, 83], sky: [105, 132, 145], far: [135, 145, 137], type: 'beach', trees: [61, 93, 49], accent: [148, 143, 105] },
    ardenne: { name: 'ARDENNE, BELGIUM', weather: 'MIST · MORNING', ground: [73, 91, 62], sky: [102, 128, 132], far: [97, 112, 95], type: 'forest', trees: [49, 77, 45], accent: [115, 124, 86] },
    ruins: { name: 'CAEN, FRANCE', weather: 'CLEAR · AFTERNOON', ground: [112, 103, 78], sky: [118, 150, 164], far: [143, 143, 130], type: 'ruins', trees: [69, 86, 56], accent: [144, 126, 99] }
  };
  const weatherList = ['OVERCAST', 'LIGHT RAIN', 'CLEARING'];
  let W = 0, H = 0, dpr = 1, activeMap = 'normandy', cfg = maps.normandy;
  let playing = false, paused = false, ended = false, keys = {}, touchMove = new Set();
  let player = { x: 0, z: -7, yaw: 0, pitch: 0, health: 100, ammo: 8, clip: 12, kills: 0 };
  let enemies = [], scenery = [], particles = [], propsMeshes = [];
  let recoil = 0, muzzle = 0, lastShot = 0, reloadTimer = 0, damageFlash = 0;
  let startTime = performance.now(), lastFrame = startTime, weather = 0, timeOfDay = 0.05, gameElapsed = 0, toastTimer = 0;
  const rand = (seed) => { let x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  function resize() { dpr = Math.min(devicePixelRatio || 1, 1.65); W = innerWidth; H = innerHeight; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); canvas.style.width = `${W}px`; canvas.style.height = `${H}px`; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
  addEventListener('resize', resize); resize();

  function worldPoint(right, forward, y = 0) { const c = Math.cos(player.yaw), s = Math.sin(player.yaw); return [player.x + right * c + forward * s, y, player.z - right * s + forward * c]; }
  function project(p) {
    const dx = p[0] - player.x, dz = p[2] - player.z, s = Math.sin(player.yaw), c = Math.cos(player.yaw);
    const f = dx * s + dz * c, r = dx * c - dz * s;
    if (f < .45) return null;
    const focal = Math.min(W, H) * .92;
    return { x: W / 2 + r * focal / f, y: H * .48 + player.pitch + (1.58 - p[1]) * focal / f, z: f };
  }
  function face(points, color, stroke = null) {
    const projected = points.map(project); if (projected.some(v => !v)) return null;
    ctx.beginPath(); ctx.moveTo(projected[0].x, projected[0].y); for (let i = 1; i < projected.length; i++) ctx.lineTo(projected[i].x, projected[i].y); ctx.closePath();
    ctx.fillStyle = color; ctx.fill(); if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = .65; ctx.stroke(); }
    return projected.reduce((n, p) => n + p.z, 0) / projected.length;
  }
  function quad(a, b, c, d, color) { return face([a, b, c, d], color); }
  function background() {
    const day = (Math.sin(timeOfDay * Math.PI * 2 - Math.PI / 2) + 1) / 2;
    const light = .43 + day * .57;
    const sky = cfg.sky.map((v, i) => v * (i === 0 ? .9 + day * .2 : .73 + day * .27));
    if (weather === 0) sky[0] *= .86, sky[1] *= .91;
    if (weather === 1) sky[0] *= .78, sky[1] *= .8;
    const grad = ctx.createLinearGradient(0, 0, 0, H * .72);
    grad.addColorStop(0, rgb(sky.map(v => v * .72))); grad.addColorStop(.58, rgb(sky)); grad.addColorStop(1, rgb(sky.map(v => v * 1.14)));
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
    // Low-poly distant ridgeline.
    ctx.beginPath(); ctx.moveTo(0, H * .49);
    for (let i = 0; i <= 20; i++) { const x = i * W / 20; const y = H * (.405 + rand(i + (activeMap === 'ruins' ? 43 : 7)) * .095); ctx.lineTo(x, y); }
    ctx.lineTo(W, H * .62); ctx.lineTo(0, H * .62); ctx.closePath(); ctx.fillStyle = rgb(cfg.far.map(v => v * (.72 + light * .28))); ctx.fill();
    if (day > .45 && weather !== 0) { const sx = W * .79, sy = H * .19; const glow = ctx.createRadialGradient(sx, sy, 2, sx, sy, H * .12); glow.addColorStop(0, `rgba(246,224,164,${.16 * day})`); glow.addColorStop(1, 'rgba(246,224,164,0)'); ctx.fillStyle = glow; ctx.fillRect(sx - H * .12, sy - H * .12, H * .24, H * .24); ctx.fillStyle = `rgba(245,224,174,${.44 * day})`; ctx.beginPath(); ctx.arc(sx, sy, H * .014, 0, Math.PI * 2); ctx.fill(); }
    // Clouds move slowly with the wind.
    const cloudAlpha = weather === 2 ? .18 : weather === 1 ? .48 : .56;
    for (let i = 0; i < 7; i++) { const x = ((i * 193 + gameElapsed * (weather === 1 ? 4 : 1.3)) % (W + 220)) - 100, y = H * (.12 + rand(i + 8) * .2); ctx.fillStyle = `rgba(226,228,217,${cloudAlpha})`; ctx.beginPath(); ctx.ellipse(x, y, 42 + rand(i) * 36, 8 + rand(i + 4) * 9, 0, 0, Math.PI * 2); ctx.ellipse(x + 25, y + 3, 35, 7, 0, 0, Math.PI * 2); ctx.fill(); }
  }
  function terrain() {
    const base = cfg.ground, stepR = 5, stepF = 7, tris = [];
    // Keep a continuous ground plane beneath the low-poly patches, including the near field.
    const groundGrad = ctx.createLinearGradient(0, H * .44, 0, H);
    groundGrad.addColorStop(0, rgb(base.map(v => v * .86)));
    groundGrad.addColorStop(.28, rgb(base.map(v => v * .98)));
    groundGrad.addColorStop(1, rgb(base.map(v => v * .76)));
    ctx.fillStyle = groundGrad; ctx.fillRect(0, H * .44, W, H * .56);
    const heightAt = (r, f) => { let v = Math.sin((player.x + r) * .19) * Math.cos((player.z + f) * .14) * .18; if (cfg.type === 'beach') v *= .4; return v; };
    for (let ri = -9; ri < 9; ri++) for (let fi = 1; fi < 13; fi++) {
      const r0 = ri * stepR, r1 = r0 + stepR, f0 = fi * stepF, f1 = f0 + stepF;
      const pts = [[r0, f0], [r1, f0], [r1, f1], [r0, f1]].map(([r, f]) => { const p = worldPoint(r, f, heightAt(r, f)); const q = project(p); return { p, q }; });
      if (pts.some(v => !v.q)) continue;
      const n = Math.abs(Math.sin((ri + 31) * 22 + (fi + 7) * 5));
      let col = base.map((v, i) => v * (.83 + n * .26) * (weather === 1 ? .84 : .95 + Math.sin(timeOfDay * 6.28) * .055));
      if (cfg.type === 'beach' && f0 < 20) col = [col[0] * 1.08, col[1] * 1.06, col[2] * .92];
      if (cfg.type === 'forest' && n > .7) col = col.map(v => v * .8);
      if (cfg.type === 'ruins' && n < .13) col = col.map(v => v * .69);
      const a = pts[0].p, b = pts[1].p, c = pts[2].p, d = pts[3].p;
      tris.push({ z: (pts[0].q.z + pts[1].q.z + pts[2].q.z) / 3, ps: [a,b,c], col: rgb(col) });
      tris.push({ z: (pts[0].q.z + pts[2].q.z + pts[3].q.z) / 3, ps: [a,c,d], col: rgb(col.map(v => v * .96)) });
    }
    tris.sort((a,b) => b.z - a.z); for (const t of tris) face(t.ps, t.col);
  }
  function makeBox(x, z, w, h, d, colors, rotation = 0) {
    const pts = [[-w/2,0,-d/2],[w/2,0,-d/2],[w/2,0,d/2],[-w/2,0,d/2],[-w/2,h,-d/2],[w/2,h,-d/2],[w/2,h,d/2],[-w/2,h,d/2]];
    const c = Math.cos(rotation), s = Math.sin(rotation);
    const p = pts.map(([a,y,b]) => [x + a*c + b*s, y, z - a*s + b*c]);
    return [{ps:[p[0],p[1],p[5],p[4]],col:colors[0]},{ps:[p[1],p[2],p[6],p[5]],col:colors[1]},{ps:[p[2],p[3],p[7],p[6]],col:colors[2]},{ps:[p[3],p[0],p[4],p[7]],col:colors[0]},{ps:[p[4],p[5],p[6],p[7]],col:colors[3]}];
  }
  function makeTree(x,z,scale=1,conifer=true) {
    const parts = makeBox(x,z,.22*scale,.9*scale,.22*scale,['#514c3b','#393d30','#59513d','#625c43']);
    if (conifer) { for (let tier=0;tier<3;tier++) { const y=.62*scale+tier*.47*scale, radius=(.82-tier*.15)*scale, tip=[x,y+.8*scale,z]; const ring=[]; for(let i=0;i<5;i++){const a=i*Math.PI*2/5;ring.push([x+Math.cos(a)*radius,y,z+Math.sin(a)*radius]);} for(let i=0;i<5;i++) parts.push({ps:[ring[i],ring[(i+1)%5],tip],col:['#41513b','#526044','#5d6849','#3a4b39','#69704c'][i]}); } }
    else { for(let i=0;i<5;i++){const a=i*Math.PI*2/5; const base=[x+Math.cos(a)*.12*scale,1.3*scale,z+Math.sin(a)*.12*scale]; const tip=[x+Math.cos(a)*.75*scale,1.3*scale+(.4+rand(i+x)*.5)*scale,z+Math.sin(a)*.75*scale]; parts.push({ps:[[x,1.15*scale,z],base,tip],col:['#536148','#65734f','#48553f','#77805a','#45513d'][i]});}}
    return parts;
  }
  function makeHouse(x,z,scale=1) {
    const c=cfg.type==='ruins'?['#777266','#68665c','#898476','#817e70']:['#736b55','#5e604d','#8b795d','#988568'];
    const p=makeBox(x,z,4*scale,2.7*scale,3.3*scale,c,.08);
    // broken roof planes, stone chunks and dark windows
    const roofY=2.65*scale; p.push({ps:[[x-2.25*scale,roofY,z-1.9*scale],[x,roofY+1.15*scale,z-1.9*scale],[x,roofY+1.15*scale,z+1.9*scale],[x-2.25*scale,roofY,z+1.9*scale]],col:'#4f5048'});
    p.push({ps:[[x,roofY+1.15*scale,z-1.9*scale],[x+2.25*scale,roofY,z-1.9*scale],[x+2.25*scale,roofY,z+1.9*scale],[x,roofY+1.15*scale,z+1.9*scale]],col:'#625b4b'});
    p.push(...makeBox(x-1.15*scale,z-1.68*scale,.55*scale,1.05*scale,.04,['#373d37','#343a36','#41443d','#323832']));
    p.push(...makeBox(x+1.15*scale,z-1.68*scale,.55*scale,1.05*scale,.04,['#373d37','#343a36','#41443d','#323832']));
    return p;
  }
  function buildWorld() {
    scenery=[]; propsMeshes=[]; enemies=[];
    // Locations are a field dressing around the landing approach.
    for (let i=0;i<34;i++) {
      let x=(rand(i+11)-.5)*78, z=10+rand(i+81)*74;
      if(Math.abs(x)<4 && z<32) x += x<0?-7:7;
      if(cfg.type==='beach' && z>55 && rand(i+4)>.42) scenery.push({kind:'obstacle',x,z,rot:rand(i+10)*Math.PI,scale:.75+rand(i+90)*.65});
      else if(cfg.type==='ruins' && z>34 && rand(i+3)>.54) scenery.push({kind:'rubble',x,z,scale:.6+rand(i+90)});
      else scenery.push({kind:'tree',x,z,scale:(.65+rand(i+40)*.8)*(cfg.type==='forest'?1.25:1),broad:cfg.type==='ruins'&&rand(i+7)>.45});
    }
    if(cfg.type==='ruins'){ for(let i=0;i<7;i++) scenery.push({kind:'house',x:(rand(i+300)-.5)*45,z:30+rand(i+400)*48,scale:.72+rand(i+500)*.5}); }
    if(cfg.type==='forest'){for(let i=0;i<11;i++)scenery.push({kind:'bunker',x:(rand(i+600)-.5)*56,z:27+rand(i+700)*42,scale:.7+rand(i+800)*.6});}
    if(cfg.type==='beach'){for(let i=0;i<10;i++)scenery.push({kind:'obstacle',x:(rand(i+600)-.5)*48,z:18+rand(i+700)*45,rot:rand(i+800)*Math.PI,scale:.75+rand(i+900)*.5});}
    const spots=[[-8,21],[7,32],[-12,43],[10,54],[-3,65],[17,39]];
    spots.forEach(([x,z],i)=>enemies.push({x:x+(rand(i+91)-.5)*5,z:z+(rand(i+93)-.5)*4,health:1,alive:true,phase:rand(i+8)*6,attack:5+rand(i+40)*5,alert:false}));
    // Prop geometry is static until the map changes; cache it instead of rebuilding meshes every frame.
    for (const obj of scenery) obj.mesh = meshFor(obj);
  }
  function meshFor(o) {
    if(o.kind==='tree') return makeTree(o.x,o.z,o.scale,!o.broad);
    if(o.kind==='house') return makeHouse(o.x,o.z,o.scale);
    if(o.kind==='bunker') { const b=makeBox(o.x,o.z,3.8*o.scale,1.5*o.scale,3*o.scale,['#505448','#45483f','#676856','#5b5c4d']); b.push(...makeBox(o.x,o.z-1.52*o.scale,1.1*o.scale,.35*o.scale,.06,['#262d2a','#202723','#343a34','#292e29'])); return b; }
    if(o.kind==='rubble') {const a=[];for(let i=0;i<5;i++){const x=o.x+(rand(i+o.z)*2-1)*1.3*o.scale,z=o.z+(rand(i+o.x)*2-1)*1.3*o.scale;a.push(...makeBox(x,z,.55*o.scale,.3*o.scale,.6*o.scale,['#625e51','#53544b','#777064','#71695a'],rand(i)*2));}return a;}
    // Czech hedgehog obstacle: three crossed timber/steel beams.
    const a=[]; for(let k=0;k<3;k++){const angle=o.rot+k*Math.PI/3, len=1.5*o.scale, dx=Math.cos(angle)*len, dz=Math.sin(angle)*len; a.push({ps:[[o.x-dx,0,o.z-dz],[o.x+dx,0,o.z+dz],[o.x+dx,.18,o.z+dz],[o.x-dx,.18,o.z-dz]],col:k===1?'#554e3e':'#625941'}); a.push({ps:[[o.x-dx,.18,o.z-dz],[o.x+dx,.18,o.z+dz],[o.x+dx,.32,o.z+dz],[o.x-dx,.32,o.z-dz]],col:'#766b4d'});}return a;
  }
  function drawWorldProps() {
    const all=[];
    for(const obj of scenery){const dx=obj.x-player.x,dz=obj.z-player.z,dist=dx*dx+dz*dz;if(dist<95*95) for(const m of obj.mesh){const ps=m.ps.map(p=>project(p));if(ps.every(Boolean))all.push({z:ps.reduce((n,p)=>n+p.z,0)/ps.length,ps:m.ps,col:m.col});}}
    for(const e of enemies) if(e.alive){const d=Math.hypot(e.x-player.x,e.z-player.z);if(d<65) all.push(...enemyMesh(e));}
    all.sort((a,b)=>b.z-a.z); for(const m of all) face(m.ps,m.col);
  }
  function enemyMesh(e) {
    const dx=player.x-e.x,dz=player.z-e.z,ang=Math.atan2(dx,dz); const s=Math.sin(ang),c=Math.cos(ang), bob=Math.sin(gameElapsed*4+e.phase)*.045;
    const P=(r,y,f)=>[e.x+r*c+f*s,y,e.z-r*s+f*c]; const skin='#b4a181', coat='#454b3f', shadow='#343a33', light='#626553', pants='#343a35';
    const body=[{ps:[P(-.28,.88+bob,0),P(.28,.88+bob,0),P(.24,1.55+bob,0),P(-.24,1.55+bob,0)],col:coat},
      {ps:[P(-.28,1.48+bob,0),P(.28,1.48+bob,0),P(.24,1.55+bob,.12),P(-.24,1.55+bob,.12)],col:light},
      {ps:[P(-.22,.91+bob,.02),P(0,.91+bob,.02),P(0,1.4+bob,.02),P(-.22,1.4+bob,.02)],col:shadow},
      {ps:[P(0,.91+bob,.02),P(.22,.91+bob,.02),P(.22,1.4+bob,.02),P(0,1.4+bob,.02)],col:light},
      {ps:[P(-.16,1.56+bob,0),P(.16,1.56+bob,0),P(.14,1.84+bob,0),P(-.14,1.84+bob,0)],col:skin},
      {ps:[P(-.19,1.79+bob,.03),P(.19,1.79+bob,.03),P(.16,1.91+bob,.03),P(-.16,1.91+bob,.03)],col:'#45483b'},
      {ps:[P(-.21,.18,0),P(-.04,.18,0),P(-.06,.9+bob,0),P(-.2,.9+bob,0)],col:pants},
      {ps:[P(.04,.18,0),P(.21,.18,0),P(.2,.9+bob,0),P(.06,.9+bob,0)],col:'#3e443b'},
      {ps:[P(-.32,1.37+bob,0),P(-.2,1.38+bob,0),P(-.38,1.03+bob,.08),P(-.48,1.1+bob,.08)],col:coat},
      {ps:[P(.2,1.38+bob,0),P(.32,1.37+bob,0),P(.48,1.1+bob,.08),P(.38,1.03+bob,.08)],col:light},
      {ps:[P(-.4,1.08+bob,.08),P(.42,1.08+bob,.08),P(.42,1.13+bob,.12),P(-.4,1.13+bob,.12)],col:'#262a27'}];
    // helmet brim + tiny shoulder silhouette
    body.push({ps:[P(-.19,1.79+bob,0),P(.19,1.79+bob,0),P(.21,1.82+bob,.05),P(-.21,1.82+bob,.05)],col:'#353c33'});
    return body.map(m=>({...m,z:Math.hypot(e.x-player.x,e.z-player.z)}));
  }
  function drawGun(dt) {
    const kick=recoil, sway=Math.sin(gameElapsed*2.7)*3, moving=(keys.KeyW||keys.KeyA||keys.KeyS||keys.KeyD||touchMove.size>0)?1:0;
    const bob=Math.sin(gameElapsed*9)*moving*4;
    const x=W*.67+sway, y=H*.81+kick*22+bob;
    ctx.save(); ctx.translate(x,y); ctx.rotate(-.05-kick*.09);
    // Arm and sleeve, faceted field uniform.
    ctx.fillStyle='#565b49'; ctx.beginPath(); ctx.moveTo(-20,75);ctx.lineTo(27,39);ctx.lineTo(73,57);ctx.lineTo(35,108);ctx.lineTo(-8,121);ctx.closePath();ctx.fill();
    ctx.fillStyle='#747660';ctx.beginPath();ctx.moveTo(-20,75);ctx.lineTo(20,54);ctx.lineTo(43,71);ctx.lineTo(12,101);ctx.closePath();ctx.fill();
    ctx.fillStyle='#b49b77';ctx.beginPath();ctx.moveTo(22,48);ctx.lineTo(58,37);ctx.lineTo(82,52);ctx.lineTo(55,72);ctx.lineTo(33,67);ctx.closePath();ctx.fill();
    // M1 Garand walnut stock, receiver and barrel: sharp low-poly planes.
    ctx.fillStyle='#4b3929';ctx.beginPath();ctx.moveTo(-28,45);ctx.lineTo(4,36);ctx.lineTo(29,48);ctx.lineTo(15,76);ctx.lineTo(-37,81);ctx.closePath();ctx.fill();
    ctx.fillStyle='#75583a';ctx.beginPath();ctx.moveTo(-28,45);ctx.lineTo(4,36);ctx.lineTo(3,55);ctx.lineTo(-37,81);ctx.closePath();ctx.fill();
    ctx.fillStyle='#4c4a3e';ctx.beginPath();ctx.moveTo(10,48);ctx.lineTo(91,44);ctx.lineTo(155,49);ctx.lineTo(153,59);ctx.lineTo(16,65);ctx.closePath();ctx.fill();
    ctx.fillStyle='#777566';ctx.beginPath();ctx.moveTo(17,48);ctx.lineTo(91,44);ctx.lineTo(152,49);ctx.lineTo(60,53);ctx.closePath();ctx.fill();
    ctx.fillStyle='#373a34';ctx.fillRect(141,48,92,5);ctx.fillStyle='#77786c';ctx.fillRect(153,47,80,2);
    ctx.fillStyle='#292d29';ctx.fillRect(80,53,24,17);ctx.fillStyle='#706e5a';ctx.fillRect(85,55,14,9);
    ctx.strokeStyle='#282c28';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(66,49);ctx.lineTo(67,40);ctx.lineTo(76,40);ctx.stroke();
    ctx.fillStyle='#34372e';ctx.beginPath();ctx.moveTo(33,61);ctx.lineTo(42,61);ctx.lineTo(46,91);ctx.lineTo(39,94);ctx.closePath();ctx.fill();
    if(muzzle>0){const glow=ctx.createRadialGradient(232,51,2,232,51,45);glow.addColorStop(0,'rgba(255,244,198,.95)');glow.addColorStop(.2,'rgba(255,182,72,.72)');glow.addColorStop(1,'rgba(255,142,40,0)');ctx.fillStyle=glow;ctx.fillRect(180,0,100,100);ctx.fillStyle='#fff1bd';ctx.beginPath();ctx.moveTo(226,48);ctx.lineTo(251,39);ctx.lineTo(244,51);ctx.lineTo(254,63);ctx.lineTo(228,56);ctx.closePath();ctx.fill();}
    ctx.restore();
  }
  function drawRain(dt) {
    if(weather!==1)return;
    ctx.strokeStyle='rgba(215,225,222,.2)';ctx.lineWidth=.8;ctx.beginPath();
    for(let i=0;i<55;i++){let x=(i*173+gameElapsed*210)%W,y=(i*97+gameElapsed*380)%H;ctx.moveTo(x,y);ctx.lineTo(x-3,y+10);}ctx.stroke();
  }
  function drawScene(dt) {
    background(); terrain(); drawWorldProps();
    // muzzle haze and rain are lightweight overlays, capped for integrated GPUs.
    drawRain(dt); drawGun(dt);
    if(damageFlash>0){ctx.fillStyle=`rgba(135,35,27,${damageFlash*.22})`;ctx.fillRect(0,0,W,H);}
  }
  function syncHud() { ui.ammo.textContent=player.ammo; ui.clip.textContent=player.clip; ui.health.textContent=Math.max(0,Math.ceil(player.health)); ui.healthBar.style.width=`${Math.max(0,player.health)}%`; ui.count.textContent=`${player.kills} / 6`; ui.progress.style.width=`${player.kills/6*100}%`; }
  function showToast(text) { ui.toast.textContent=text; ui.toast.classList.add('show'); toastTimer=1.4; }
  function begin() {
    if(ended) resetGame();
    playing=true;paused=false;ui.briefing.classList.add('hidden');ui.hud.classList.remove('hidden');ui.pause.classList.add('hidden');ui.end.classList.add('hidden');ui.start.classList.add('hidden');
    $('#pauseBtn').textContent='Ⅱ'; canvas.requestPointerLock?.();
  }
  function resetGame(){player={x:0,z:-7,yaw:0,pitch:0,health:100,ammo:8,clip:12,kills:0};recoil=0;muzzle=0;reloadTimer=0;gameElapsed=0;weather=0;timeOfDay=.05;ended=false;buildWorld();syncHud();}
  function pause(){if(!playing)return;paused=true;playing=false;document.exitPointerLock?.();ui.pause.classList.remove('hidden');}
  function resume(){paused=false;playing=true;ui.pause.classList.add('hidden');canvas.requestPointerLock?.();}
  function endGame(won){playing=false;ended=true;document.exitPointerLock?.();ui.hud.classList.add('hidden');ui.end.classList.remove('hidden');$('#endTitle').textContent=won?'OBJECTIVE COMPLETE':'MISSION FAILED';$('#endText').textContent=won?'The beachhead is secure. Well done, soldier. Your unit can push inland.':'You gave everything for the line. Another rifleman will take your place.';$('#finalKills').textContent=String(player.kills).padStart(2,'0');}
  function reload(){if(!playing||reloadTimer>0||player.ammo===8||player.clip<=0)return;reloadTimer=1.75;ui.warning.classList.remove('hidden');showToast('RELOADING · M1 GARAND');}
  function shoot(){if(!playing||paused||reloadTimer>0)return;const now=performance.now();if(now-lastShot<320)return;lastShot=now;
    if(player.ammo<=0){showToast('PING! · EMPTY CLIP');reload();return;}
    player.ammo--;muzzle=.12;recoil=1;syncHud();ui.flash.classList.remove('flash');void ui.flash.offsetWidth;ui.flash.classList.add('flash');
    // A crisp hitscan cone, with range and angular checks.
    let target=null,best=Infinity;for(const e of enemies){if(!e.alive)continue;const dx=e.x-player.x,dz=e.z-player.z,forward=dx*Math.sin(player.yaw)+dz*Math.cos(player.yaw),side=dx*Math.cos(player.yaw)-dz*Math.sin(player.yaw);const miss=Math.abs(side-(player.pitch*.006*forward));if(forward>1&&forward<48&&miss<Math.max(.7,forward*.018)&&forward<best){best=forward;target=e;}}
    if(target){target.alive=false;player.kills++;syncHud();ui.hit.classList.remove('show');void ui.hit.offsetWidth;ui.hit.classList.add('show');showToast('HOSTILE DOWN');for(let i=0;i<8;i++)particles.push({x:target.x,y:1.15+Math.random()*.7,z:target.z,vx:(Math.random()-.5)*3,vy:Math.random()*2,vz:(Math.random()-.5)*3,life:.45,color:i%2?'#b9a583':'#673e32'});if(player.kills===6)setTimeout(()=>endGame(true),850);}
    if(player.ammo===0) showToast('CLIP EMPTY · RELOAD');
  }
  function hurt(){if(!playing)return;player.health-=7;damageFlash=1;syncHud();if(player.health<=0)endGame(false);}
  function update(dt){
    if(!playing)return;
    gameElapsed+=dt;timeOfDay=(.05+gameElapsed/210)%1; if(Math.floor(gameElapsed/38)%3!==weather){weather=Math.floor(gameElapsed/38)%3;}
    const h=Math.floor((5+gameElapsed/48)%24),m=Math.floor((gameElapsed*60/48)%60);$('#timeLabel').textContent=`${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')} ${h<12?'AM':'PM'}`;$('#weatherLabel').textContent=weatherList[weather];$('#weatherGlyph').textContent=weather===1?'☂':weather===2?'☼':'☁';
    $('#briefWeather').textContent=`${weatherList[weather]} · DAWN`;
    if(reloadTimer>0){reloadTimer-=dt;if(reloadTimer<=0){const n=Math.min(8-player.ammo,player.clip);player.ammo+=n;player.clip-=n;ui.warning.classList.add('hidden');syncHud();showToast('CLIP LOADED');}}
    const turn=(keys.ArrowLeft?-1:0)+(keys.ArrowRight?1:0);player.yaw+=turn*dt*1.6;
    const forward=(keys.KeyW||keys.ArrowUp||touchMove.has('forward')?1:0)-(keys.KeyS||keys.ArrowDown||touchMove.has('back')?1:0);
    const strafe=(keys.KeyD||touchMove.has('right')?1:0)-(keys.KeyA||touchMove.has('left')?1:0);
    const length=Math.hypot(forward,strafe)||1,speed=(keys.ShiftLeft||keys.ShiftRight?8.3:5.4)*dt;
    player.x+=((Math.sin(player.yaw)*forward+Math.cos(player.yaw)*strafe)/length)*speed;player.z+=((Math.cos(player.yaw)*forward-Math.sin(player.yaw)*strafe)/length)*speed;player.x=clamp(player.x,-44,44);player.z=clamp(player.z,-12,78);
    for(const e of enemies){if(!e.alive)continue;const dx=player.x-e.x,dz=player.z-e.z,d=Math.hypot(dx,dz);if(d<22){e.alert=true;if(d>5){e.x+=dx/d*dt*.52;e.z+=dz/d*dt*.52;}e.attack-=dt;if(e.attack<=0&&d<19){hurt();e.attack=5+Math.random()*3;}}}
    recoil=Math.max(0,recoil-dt*4.8);muzzle=Math.max(0,muzzle-dt*3);damageFlash=Math.max(0,damageFlash-dt*2.5);if(toastTimer>0){toastTimer-=dt;if(toastTimer<=0)ui.toast.classList.remove('show');}
    for(const p of particles){p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;p.vy-=4*dt;p.life-=dt;}particles=particles.filter(p=>p.life>0);
  }
  function frame(now){const dt=Math.min(.05,(now-lastFrame)/1000);lastFrame=now;update(dt);drawScene(dt);requestAnimationFrame(frame);}requestAnimationFrame(frame);
  document.querySelectorAll('.map-option').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('.map-option').forEach(b=>b.classList.remove('active'));button.classList.add('active');activeMap=button.dataset.map;cfg=maps[activeMap];$('#theaterName').textContent=cfg.name;$('#briefWeather').textContent=cfg.weather;buildWorld();}));
  $('#deployBtn').addEventListener('click',()=>{resetGame();begin();});$('#pauseBtn').addEventListener('click',()=>paused?resume():pause());$('#resumeBtn').addEventListener('click',resume);$('#backBriefing').addEventListener('click',()=>{paused=false;playing=false;ui.pause.classList.add('hidden');ui.hud.classList.add('hidden');ui.briefing.classList.remove('hidden');ui.start.classList.remove('hidden');document.exitPointerLock?.();});$('#againBtn').addEventListener('click',()=>{resetGame();begin();});
  addEventListener('keydown',e=>{keys[e.code]=true;if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();if(e.code==='KeyR')reload();if(e.code==='Escape'&&playing)pause();});addEventListener('keyup',e=>keys[e.code]=false);
  canvas.addEventListener('click',()=>{if(playing){if(document.pointerLockElement!==canvas)canvas.requestPointerLock?.();shoot();}});
  addEventListener('mousemove',e=>{if(playing&&document.pointerLockElement===canvas){player.yaw+=e.movementX*.0022;player.pitch=clamp(player.pitch+e.movementY*.55,-90,90);}});
  addEventListener('contextmenu',e=>e.preventDefault());
  $('#fireTouch').addEventListener('pointerdown',e=>{e.preventDefault();shoot();});$('#reloadTouch').addEventListener('pointerdown',e=>{e.preventDefault();reload();});
  document.querySelectorAll('[data-move]').forEach(button=>{const key=button.dataset.move;button.addEventListener('pointerdown',e=>{e.preventDefault();touchMove.add(key);button.setPointerCapture(e.pointerId);});for(const type of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(type,()=>touchMove.delete(key));});
  document.addEventListener('pointerlockchange',()=>{if(playing&&document.pointerLockElement!==canvas){/* pointer lock may be declined; keyboard remains available */}});
  buildWorld();syncHud();
})();
