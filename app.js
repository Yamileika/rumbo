let routes=[],saved=new Set(),tab='routes',selectedId=null,nearPoint=null,radius=400;
let detailStops=[],alert=null,alertWatch=null;
let planFrom=null,planTo=null,planPick='from',walkMax=600,planIndex=0,planOptions=[];
const normalize=s=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
const routeById=id=>routes.find(r=>r.id===id);
const selectedRoute=()=>routeById(selectedId)||routes[0]||null;
function filtered(){const q=normalize($('#search').value.trim());return routes.filter(r=>(tab!=='saved'||saved.has(r.id))&&(!q||normalize([r.code,r.name,r.from,r.to,r.via.join(' '),r.stops.map(s=>s.name).join(' '),r.notes].join(' ')).includes(q)));}
function persistSaved(){try{localStorage.setItem('rumbo-favorites',JSON.stringify([...saved]));}catch{toast('No se pudo guardar en este navegador.');}}

$('#search-icon').outerHTML=icon('search');
$('#about-close').innerHTML=icon('close');
// El enlace al panel solo se muestra en la computadora (localhost); en línea el panel se abre escribiendo /admin.html.
if(!['localhost','127.0.0.1','[::1]'].includes(location.hostname))document.querySelector('a[href="admin.html"]')?.closest('p')?.remove();
$('#layer').innerHTML=icon('layers')+'<span>Satélite</span>';$('#recenter').innerHTML=icon('locate');$('#locate').innerHTML=icon('locate')+'Usar mi ubicación';$('#recenter').title='Ver todas las rutas';$('#recenter').setAttribute('aria-label','Ver todas las rutas');

const {map,toggleSatellite}=createMap('map');
const routeLayer=L.layerGroup().addTo(map),nearLayer=L.layerGroup().addTo(map),planLayer=L.layerGroup().addTo(map);
const mobile=matchMedia('(max-width: 760px)');
// Deja libre la zona que tapa el panel al encuadrar una ruta.
function padding(){return mobile.matches?{paddingTopLeft:[30,30],paddingBottomRight:[30,$('#sheet').offsetHeight+20]}:{paddingTopLeft:[$('#sheet').offsetWidth+50,40],paddingBottomRight:[70,40]};}
function fit(points){if(points.length)map.fitBounds(L.latLngBounds(points),{...padding(),maxZoom:16});}
$('#recenter').onclick=()=>{const all=filtered().flatMap(r=>r.points);all.length?fit(all):map.setView(CENTER,14);};
$('#layer').onclick=()=>{const on=toggleSatellite();$('#layer').setAttribute('aria-pressed',String(on));$('#layer span').textContent=on?'Mapa':'Satélite';};

function drawMap(){
 routeLayer.clearLayers();
 const list=tab==='near'||tab==='plan'?routes:filtered(),selected=routeById(selectedId),faint=selected||(tab==='plan'&&planOptions.length);
 for(const r of list){if(r===selected)continue;L.polyline(r.points,{color:r.color,weight:5,opacity:faint?.25:.85,dashArray:r.source==='ejemplo'?'2 10':null,lineCap:'round'}).bindTooltip((r.code?r.code+' · ':'')+r.name,{sticky:true,className:'route-tip'}).on('click',()=>openRoute(r.id)).addTo(routeLayer);}
 if(selected){
  L.polyline(selected.points,{color:'#1f1d1a',weight:12,opacity:.9,interactive:false,lineCap:'round'}).addTo(routeLayer);
  const line=L.polyline(selected.points,{color:selected.color,weight:7,dashArray:selected.source==='ejemplo'?'2 12':null,lineCap:'round',className:selected.source==='ejemplo'?'':'route-draw'}).addTo(routeLayer);
  line.getElement?.()?.setAttribute('pathLength','1');
  if(selected.source!=='ejemplo')L.polyline(selected.points,{color:'#fffdf8',weight:3,opacity:.95,dashArray:'1 16',lineCap:'round',interactive:false,className:'route-flow'}).addTo(routeLayer);
  for(const s of selected.stops)L.circleMarker(s.point,{radius:5,color:'#1f1d1a',weight:2.5,fillColor:'#fff',fillOpacity:1}).bindTooltip(s.name,{className:'route-tip'}).addTo(routeLayer);
  const end=(p,label,start)=>L.marker(p,{icon:L.divIcon({className:'end-pin',html:'<span style="--c:'+selected.color+'" class="'+(start?'start':'finish')+'">'+(start?'A':'B')+'</span>',iconSize:[28,28],iconAnchor:[14,14]})}).bindTooltip(label,{className:'route-tip',direction:'top',offset:[0,-12]}).addTo(routeLayer);
  end(selected.points[0],'Sale: '+(selected.from||'inicio'),true);end(selected.points.at(-1),'Llega: '+(selected.to||'final'),false);
 }
}
// Dibuja la forma de la ruta en un SVG pequeño, conservando la proporción local.
function shape(points,w,h,pad){
 const k=Math.cos(points[0][0]*Math.PI/180),xs=points.map(p=>p[1]*k),ys=points.map(p=>-p[0]);
 const minX=Math.min(...xs),minY=Math.min(...ys),sw=Math.max(...xs)-minX||1e-9,sh=Math.max(...ys)-minY||1e-9,sc=Math.min((w-2*pad)/sw,(h-2*pad)/sh);
 const ox=(w-sw*sc)/2,oy=(h-sh*sc)/2;
 return points.map((p,i)=>(i?'L':'M')+(ox+(xs[i]-minX)*sc).toFixed(1)+' '+(oy+(ys[i]-minY)*sc).toFixed(1)).join('');
}
const thumb=r=>'<svg class="thumb" viewBox="0 0 64 48" aria-hidden="true"><path pathLength="1" d="'+shape(r.points,64,48,7)+'" fill="none" stroke="'+r.color+'" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"'+(r.source==='ejemplo'?' stroke-dasharray="1 5"':'')+'/></svg>';
const SCENE='<svg class="scene" viewBox="0 0 360 150" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><rect width="360" height="150" fill="#d6ebf2"/><g class="sun"><g class="rays" stroke="#1f1d1a" stroke-width="2" stroke-linecap="round"><path d="M308 12v6M308 58v6M282 38h6M328 38h6M290 20l4 4M322 52l4 4M290 56l4-4M322 24l4-4"/></g><circle cx="308" cy="38" r="13" fill="#f6c945" stroke="#1f1d1a" stroke-width="2"/></g><g class="cloud c1"><path d="M40 40h34a9 9 0 0 0-9-12 12 12 0 0 0-21 3 8 8 0 0 0-4 9Z" fill="#fffdf8" stroke="#1f1d1a" stroke-width="2" stroke-linejoin="round"/></g><g class="cloud c2"><path d="M190 26h26a7 7 0 0 0-7-9 9 9 0 0 0-16 2 6 6 0 0 0-3 7Z" fill="#fffdf8" stroke="#1f1d1a" stroke-width="2" stroke-linejoin="round"/></g><path d="M0 92 40 64l30 18 44-34 46 36 40-22 50 26 40-30 70 40v40H0Z" fill="#a9d59a" stroke="#1f1d1a" stroke-width="2" stroke-linejoin="round"/><path d="M0 104c40-12 80-14 120-6s90 6 130-4 80-8 110 2v44H0Z" fill="#6fbd60" stroke="#1f1d1a" stroke-width="2"/><g fill="#fffdf8" stroke="#1f1d1a" stroke-width="2" stroke-linejoin="round"><path d="M22 112V96h22v16M50 112V90h18v22M232 112V94h20v18M300 112V98h24v14"/><path d="M130 112V76h14v36ZM180 112V76h14v36Z"/><path d="M128 76h18M178 76h18"/><path d="M131 76a6 7 0 0 1 12 0ZM181 76a6 7 0 0 1 12 0Z" fill="#f6c945"/><path d="M137 69v-5M187 69v-5"/><path d="M134 90v-6a3 3 0 0 1 6 0v6ZM184 90v-6a3 3 0 0 1 6 0v6Z" fill="#d6ebf2"/><path d="M146 112V84h32v28Z"/><path d="M146 84a16 16 0 0 1 32 0Z" fill="#f6c945"/><path d="M162 70v-6"/><path d="M156 112v-12a6 6 0 0 1 12 0v12" fill="#d6ebf2"/><path d="M262 112v-10h22v10M258 102l15-10 15 10Z" fill="#ef7d3a"/><path d="M27 101h5v5h-5ZM35 101h5v5h-5ZM55 96h8v6h-8ZM237 99h10v6h-10ZM306 103h5v5h-5ZM314 103h5v5h-5ZM270 104h6v8h-6Z" fill="#d6ebf2" stroke-width="1.5"/><g class="trees"><path d="M90 112v-8M112 112v-8M218 112v-8" /><circle cx="90" cy="98" r="8" fill="#2f9a4c"/><circle cx="112" cy="100" r="6" fill="#2f9a4c"/><circle cx="218" cy="99" r="7" fill="#2f9a4c"/></g></g><path d="M0 112h360v38H0Z" fill="#3a3833" stroke="#1f1d1a" stroke-width="2"/><path class="lane" d="M0 131h360" stroke="#f6c945" stroke-width="3" stroke-dasharray="14 12"/><g class="stop"><path d="M332 112V86" stroke="#1f1d1a" stroke-width="2.5"/><rect x="323" y="74" width="18" height="16" rx="3" fill="#2f9a4c" stroke="#1f1d1a" stroke-width="2"/><text x="332" y="86.5" text-anchor="middle" font-size="11" font-weight="800" fill="#fff" font-family="Jakarta,system-ui,sans-serif">P</text></g><g class="bus"><g class="bob" stroke="#1f1d1a" stroke-width="2" stroke-linejoin="round"><path d="M2 128V108c0-5 4-9 9-9h36c5 0 8 2 10 6l6 10c1 2 2 4 2 6v7Z" fill="#2f9a4c"/><path d="M2 118h63v6H2Z" fill="#f6c945"/><path d="M10 104h10v9H10ZM24 104h10v9H24ZM38 104h10v9H38ZM52 104h3l5 9h-8Z" fill="#d6ebf2"/><circle cx="16" cy="129" r="5" fill="#fffdf8"/><circle cx="52" cy="129" r="5" fill="#fffdf8"/></g></g></svg>';
const badge=(r,cls='')=>'<span class="badge '+cls+'" style="--c:'+r.color+'">'+esc(r.code||'·')+'</span>';
const routeItem=(r,meta)=>'<li><button type="button" class="route" style="--c:'+r.color+'" data-open="'+esc(r.id)+'">'+badge(r)+'<span class="route-text"><b>'+esc(r.name)+'</b><small>'+esc([r.from,r.to].filter(Boolean).join(' → ')||'Sin origen ni destino')+'</small><span class="route-meta">'+(meta?'<strong>'+meta+'</strong>':km(geo.length(r.points))+' · ~'+geo.rideMinutes(geo.length(r.points))+' min')+(r.stops.length?' · '+r.stops.length+(r.stops.length===1?' parada':' paradas'):'')+(r.source==='ejemplo'?'<em>Ejemplo</em>':'')+'</span></span>'+thumb(r)+'</button><button type="button" class="star" data-star="'+esc(r.id)+'" aria-pressed="'+saved.has(r.id)+'" aria-label="'+(saved.has(r.id)?'Quitar de':'Agregar a')+' guardadas">'+icon('star')+'</button></li>';
function renderList(){
 const list=filtered();
 $('#count').textContent=saved.size;$('#count').hidden=!saved.size;
 $('#results').textContent=tab==='saved'?(list.length?'Tus rutas guardadas':''):$('#search').value.trim()?list.length+(list.length===1?' resultado':' resultados'):'O elige una ruta';
 $('#list').innerHTML=list.map(r=>routeItem(r)).join('');
 const welcome=tab==='routes'&&!$('#search').value.trim()&&routes.length>0;
 $('#welcome').hidden=!welcome;
 if(welcome){const stops=routes.reduce((n,r)=>n+r.stops.length,0),total=routes.reduce((n,r)=>n+geo.length(r.points),0);
  $('#welcome').innerHTML=SCENE+'<div class="welcome-text"><p class="eyebrow">Tulancingo de Bravo, Hgo. · '+routes.length+(routes.length===1?' ruta':' rutas')+' · '+Math.round(total/1000)+' km</p><h2>¿A dónde vas hoy?</h2><p>Elige cómo quieres empezar.</p></div>'+'<div class="quick"><button type="button" class="quick-btn main" data-go="plan">'+icon('route')+'<span><b>¿Cómo llego?</b><small>Marca de dónde sales y a dónde vas</small></span>'+icon('next','go')+'</button><button type="button" class="quick-btn" data-go="near">'+icon('pin')+'<span><b>Cerca de mí</b><small>Rutas que pasan junto a ti</small></span>'+icon('next','go')+'</button></div>';}
 $('#empty').hidden=list.length>0;
 $('#empty').innerHTML=tab==='saved'&&!$('#search').value?icon('star')+'<p><b>Aún no guardas rutas.</b><br>Toca la estrella de una ruta para tenerla aquí.</p>':icon('search')+'<p><b>Sin resultados.</b><br>Prueba con el número de la ruta o el nombre de una colonia.</p>';
 const examples=routes.some(r=>r.source==='ejemplo');
 $('#example-note').hidden=!examples||tab!=='routes';
 $('#example-note').innerHTML='<b>Rutas de ejemplo.</b> Las líneas punteadas son trazos ilustrativos mientras se capturan los recorridos reales.';
}
function renderNear(){
 if(!nearPoint){$('#near-list').innerHTML='';return;}
 const found=geo.near(nearPoint,routes,radius);
 $('#near-list').innerHTML=found.length?found.map(f=>routeItem(f.route,'a '+km(f.meters))).join(''):'<li class="empty">'+icon('pin')+'<p><b>Ninguna ruta a menos de '+radius+' m.</b><br>Prueba con una distancia mayor.</p></li>';
 nearLayer.clearLayers();
 L.circle(nearPoint,{radius,color:'#0f766e',weight:1.5,fillOpacity:.08,interactive:false,className:'near-circle'}).addTo(nearLayer);
 L.marker(nearPoint,{icon:L.divIcon({className:'me-pin',html:'<span></span>',iconSize:[22,22],iconAnchor:[11,11]}),interactive:false}).addTo(nearLayer);
}
function renderDetail(){
 const r=routeById(selectedId);if(!r)return;
 const facts=[['route','Recorrido',km(geo.length(r.points))],['clock','De punta a punta','~'+geo.rideMinutes(geo.length(r.points))+' min'],['stop','Paradas',r.stops.length?String(r.stops.length):''],['cash','Tarifa',r.fare],['repeat','Frecuencia',r.frequency],['clock','Horario',r.hours]].filter(f=>f[2]);
 const total=geo.rideMinutes(geo.length(r.points)),stops=[{name:r.from||'Inicio',kind:'start',minutes:0,point:r.points[0]},...(r.stops.length?geo.stopTimes(r):r.via.map(v=>({name:v,kind:'via'}))),{name:r.to||'Final',kind:'end',minutes:total,point:r.points.at(-1)}];
 detailStops=stops;
 $('#pane-detail').innerHTML='<button type="button" class="back" data-back>'+icon('back')+'Todas las rutas</button>'+
  '<div class="route-hero" style="--c:'+r.color+'"><svg class="hero-shape" viewBox="0 0 360 150" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><path d="'+shape(r.points,360,150,22)+'" fill="none" stroke="#fff" stroke-opacity=".9" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"'+(r.source==='ejemplo'?' stroke-dasharray="1 9"':'')+'/></svg>'+
  '<div class="route-hero-text">'+badge(r,'big')+'<div><p class="kicker">'+(r.source==='oficial'?icon('stop')+' ':'')+sourceLabel[r.source]+'</p><h2>'+esc(r.name)+'</h2><p>'+esc([r.from,r.to].filter(Boolean).join('  →  '))+'</p></div></div></div>'+
  '<div class="facts">'+facts.map((f,i)=>'<div class="fact'+(f[1]==='Horario'?' wide':'')+'">'+icon(f[0])+'<span><small>'+f[1]+'</small><b>'+esc(f[2])+'</b></span></div>').join('')+'</div>'+
  '<div class="actions"><button type="button" class="btn '+(saved.has(r.id)?'on':'')+'" data-star="'+esc(r.id)+'" aria-pressed="'+saved.has(r.id)+'">'+icon('star')+(saved.has(r.id)?'Guardada':'Guardar')+'</button><button type="button" class="btn" data-share>'+icon('share')+'Compartir</button><button type="button" class="btn" data-image>'+icon('image')+'Imagen</button></div>'+
  '<h3 class="pane-label">Recorrido <small class="hint">'+icon('bell')+' toca la campana de tu parada y te avisamos</small></h3><ol class="timeline" style="--c:'+r.color+'">'+stops.map((s,i)=>'<li class="'+(s.kind||'')+'"><span>'+esc(s.name)+'</span>'+(s.kind==='start'?'<small>Salida</small>':s.minutes!=null?'<small>'+(s.kind==='end'?'Llegada · ':'')+'min '+s.minutes+'</small>':'')+(s.point&&s.kind!=='start'?'<button type="button" class="bell'+(alert&&alert.name===s.name&&alert.routeId===r.id?' on':'')+'" data-alert="'+i+'" aria-label="Avísame al llegar a '+esc(s.name)+'" title="Avísame al llegar">'+icon('bell')+'</button>':'')+'</li>').join('')+'</ol>'+
  (r.notes?'<p class="notes">'+esc(r.notes)+'</p>':'')+
  (r.source==='ejemplo'?'<div class="callout"><b>Trazo ilustrativo.</b> No es el recorrido real de ninguna ruta.</div>':r.source==='capturada'?'<p class="fine">Recorrido capturado por la administración de Rumbo. Confirma con la base de la ruta.</p>':'');
}
function show(pane){for(const id of ['list','near','plan','detail']){const el=$('#pane-'+id);el.hidden=id!==pane;if(id===pane){el.classList.remove('enter');void el.offsetWidth;el.classList.add('enter');}}$('#sheet-body').scrollTop=0;}
function setTab(next){
 tab=next;document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===tab)));
 selectedId=null;nearLayer.clearLayers();planLayer.clearLayers();
 if(tab==='near'){show('near');renderNear();}else if(tab==='plan'){show('plan');renderPlan();}else{show('list');renderList();}
 $('#map').classList.toggle('picking',tab==='near'||tab==='plan');drawMap();publish();hint();
}
// Indica qué hacer en el mapa cuando hay que tocarlo (Cómo llego y Cerca).
function hint(){
 let text='';
 if(tab==='plan'&&!selectedId)text=!planFrom?'Toca el mapa para marcar de dónde sales (A)':!planTo?'Ahora toca a dónde vas (B)':'';
 if(tab==='near'&&!selectedId&&!nearPoint)text='Toca el mapa en el lugar que te interesa';
 const el=$('#map-hint');el.hidden=!text;if(text)el.innerHTML=icon('pin')+'<span>'+text+'</span>';
}
function openRoute(id){
 const r=routeById(id);if(!r)return;selectedId=id;renderDetail();show('detail');drawMap();fit(r.points);publish();hint();
 $('#sheet').classList.remove('expanded');
}
function toggleSaved(id){saved.has(id)?saved.delete(id):saved.add(id);persistSaved();toast(saved.has(id)?'Ruta guardada':'Ruta quitada de guardadas');renderList();if(nearPoint)renderNear();if(selectedId)renderDetail();publish();}
$('#sheet').addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.star)return toggleSaved(b.dataset.star);
 if(b.dataset.open)return openRoute(b.dataset.open);
 if(b.dataset.tab)return setTab(b.dataset.tab);
 if(b.dataset.go)return setTab(b.dataset.go);
 if('back' in b.dataset){selectedId=null;show(tab==='near'?'near':tab==='plan'?'plan':'list');if(tab==='plan')renderPlan();drawMap();publish();hint();return;}
 if(b.dataset.alert){const s=detailStops[Number(b.dataset.alert)],r=routeById(selectedId);if(alert&&alert.routeId===r.id&&alert.name===s.name)return stopAlert();return startAlert({name:s.name,point:s.point,routeId:r.id,color:r.color});}
 if('alertplan' in b.dataset){const o=planOptions[planIndex];return startAlert({name:o.alightStop||'tu bajada',point:o.down,routeId:o.route.id,color:o.route.color});}
 if(b.dataset.plan){planIndex=Number(b.dataset.plan);renderPlan();drawMap();return;}
 if(b.dataset.pick){planPick=b.dataset.pick;renderPlan();return;}
 if(b.dataset.walk){walkMax=Number(b.dataset.walk);document.querySelectorAll('[data-walk]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));planIndex=0;renderPlan();drawMap();return;}
 if('share' in b.dataset)return shareText(routeById(selectedId));
 if('image' in b.dataset)return shareImage(routeById(selectedId));
 if(b.dataset.radius){radius=Number(b.dataset.radius);document.querySelectorAll('[data-radius]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));renderNear();}
});
$('#search').addEventListener('input',()=>{if(tab==='near')setTab('routes');else{selectedId=null;show('list');renderList();drawMap();}});
$('#grabber').onclick=()=>$('#sheet').classList.toggle('expanded');
map.on('click',e=>{if(tab==='plan'&&!selectedId)return pickPlan([e.latlng.lat,e.latlng.lng]);if(tab!=='near')return;nearPoint=[e.latlng.lat,e.latlng.lng];selectedId=null;show('near');renderNear();drawMap();hint();});
$('#locate').onclick=()=>{
 if(!navigator.geolocation)return toast('Este navegador no permite obtener tu ubicación.');
 $('#locate').disabled=true;
 navigator.geolocation.getCurrentPosition(pos=>{$('#locate').disabled=false;nearPoint=[pos.coords.latitude,pos.coords.longitude];map.setView(nearPoint,16);renderNear();hint();},err=>{$('#locate').disabled=false;toast(err.code===1?'Permiso de ubicación denegado. Toca el mapa para elegir un punto.':'No se pudo obtener tu ubicación. Toca el mapa para elegir un punto.');},{enableHighAccuracy:true,timeout:10000});
};
$('#about-close').onclick=()=>$('#about-dialog').close();

function describe(r){return [r.from&&r.to?r.from+' → '+r.to:r.from||r.to,r.stops.length?'Paradas: '+r.stops.map(s=>s.name).join(', '):r.via.length?'Pasa por '+r.via.join(', '):'',r.fare&&'Tarifa '+r.fare,r.hours&&'Horario '+r.hours].filter(Boolean).join('\n');}
async function shareText(r){
 const text=(r.code?'Ruta '+r.code+' · ':'')+r.name+'\n'+describe(r);
 try{if(navigator.share)await navigator.share({title:r.name,text});else if(navigator.clipboard&&isSecureContext){await navigator.clipboard.writeText(text);toast('Ruta copiada al portapapeles.');}else toast(text);}
 catch(error){if(error.name!=='AbortError')toast('No se pudo compartir.');}
}
function drawCard(r){
 const c=document.createElement('canvas');c.width=1080;c.height=1080;const x=c.getContext('2d');if(!x)throw Error('No se pudo generar la imagen.');
 const font='"Segoe UI",Arial,sans-serif';
 x.fillStyle='#f1f5f4';x.fillRect(0,0,1080,1080);
 x.fillStyle='#fff';x.beginPath();x.roundRect(60,60,960,600,36);x.fill();
 const k=Math.cos(r.points[0][0]*Math.PI/180),xs=r.points.map(p=>p[1]*k),ys=r.points.map(p=>-p[0]),minX=Math.min(...xs),minY=Math.min(...ys),w=Math.max(...xs)-minX||1e-9,h=Math.max(...ys)-minY||1e-9,s=Math.min(840/w,480/h);
 const pt=i=>[540+(xs[i]-minX-w/2)*s,360+(ys[i]-minY-h/2)*s];
 x.lineCap=x.lineJoin='round';x.beginPath();r.points.forEach((_,i)=>x[i?'lineTo':'moveTo'](...pt(i)));x.strokeStyle='#e2e8f0';x.lineWidth=30;x.stroke();x.strokeStyle=r.color;x.lineWidth=14;x.stroke();
 for(const [i,label] of [[0,'A'],[r.points.length-1,'B']]){const [px,py]=pt(i);x.beginPath();x.arc(px,py,24,0,7);x.fillStyle=i?r.color:'#fff';x.fill();x.lineWidth=6;x.strokeStyle=i?'#fff':r.color;x.stroke();x.fillStyle=i?'#fff':r.color;x.font='bold 22px '+font;x.textAlign='center';x.textBaseline='middle';x.fillText(label,px,py+1);}
 x.textAlign='left';x.textBaseline='alphabetic';
 x.fillStyle=r.color;x.beginPath();x.roundRect(60,710,120,120,28);x.fill();x.fillStyle='#fff';x.font='bold 56px '+font;x.textAlign='center';x.fillText(r.code||'·',120,790);x.textAlign='left';
 const wrap=(text,y,size,color,weight='')=>{x.font=weight+' '+size+'px '+font;x.fillStyle=color;let line='';for(const word of text.split(/\s+/)){if(line&&x.measureText(line+' '+word).width>780){x.fillText(line,210,y);y+=size*1.25;line=word;}else line+=(line?' ':'')+word;}x.fillText(line,210,y);return y+size*1.25;};
 let y=wrap(r.name,750,44,'#0f172a','bold');y=wrap([r.from,r.to].filter(Boolean).join(' → '),y+4,30,'#475569');
 if(r.fare||r.hours)wrap([r.fare&&'Tarifa '+r.fare,r.hours].filter(Boolean).join(' · '),y+4,26,'#64748b');
 x.fillStyle='#0f766e';x.font='bold 28px '+font;x.fillText('Rumbo · Colectivas de Tulancingo',60,1010);
 x.fillStyle='#64748b';x.font='22px '+font;x.textAlign='right';x.fillText(r.source==='ejemplo'?'Trazo de ejemplo':km(geo.length(r.points))+' de recorrido',1020,1010);
 return new Promise(ok=>c.toBlob(b=>ok(new File([b],'rumbo-'+(r.code||'ruta')+'.png',{type:'image/png'})),'image/png'));
}
async function shareImage(r){
 try{const file=await drawCard(r);
  if(navigator.canShare&&navigator.canShare({files:[file]}))await navigator.share({title:r.name,files:[file]});
  else{const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Imagen descargada.');}
 }catch(error){if(error.name!=='AbortError')toast('No se pudo crear la imagen.');}
}
function publish(){window.dispatchEvent(new Event('rumbo-change'));}

// Aviso de bajada: sigue la ubicación y avisa (vibración, notificación y sonido) al acercarse a la parada.
const ALERT_RADIUS=250,alertBar=document.createElement('div');alertBar.id='alert-bar';alertBar.hidden=true;alertBar.setAttribute('role','status');document.body.append(alertBar);
alertBar.addEventListener('click',e=>{if(e.target.closest('[data-alert-stop]'))stopAlert();});
function beep(){try{const c=new AudioContext(),o=c.createOscillator(),g=c.createGain();o.frequency.value=880;o.connect(g);g.connect(c.destination);g.gain.setValueAtTime(.25,c.currentTime);o.start();o.stop(c.currentTime+.6);}catch{}}
function paintAlert(text,arrived){alertBar.hidden=false;alertBar.classList.toggle('arrived',!!arrived);alertBar.style.setProperty('--c',alert.color);alertBar.innerHTML=icon('bell')+'<span>'+text+'</span><button type="button" data-alert-stop>'+(arrived?'Listo':'Cancelar')+'</button>';}
function startAlert(a){
 if(!navigator.geolocation)return toast('Este navegador no permite seguir tu ubicación.');
 stopAlert(true);alert={...a,done:false};
 if('Notification'in window&&Notification.permission==='default')Notification.requestPermission().catch(()=>{});
 paintAlert('Te aviso al llegar a <b>'+esc(a.name)+'</b>. Buscando tu ubicación…');
 alertWatch=navigator.geolocation.watchPosition(pos=>{
  if(!alert)return;const st=geo.approach([pos.coords.latitude,pos.coords.longitude],alert.point,ALERT_RADIUS);
  if(st.arrived&&!alert.done){alert.done=true;navigator.vibrate?.([400,150,400,150,400]);beep();
   try{if(window.avisarBajada)avisarBajada(alert.name);else if(Notification.permission==='granted')new Notification('Rumbo · Prepárate para bajar',{body:'Ya casi llegas a '+alert.name+'.',icon:'icon-192.png',tag:'rumbo-alerta'});}catch{}
   paintAlert('<b>¡Prepárate para bajar!</b> Ya casi llegas a '+esc(alert.name)+'.',true);}
  else if(!alert.done)paintAlert((st.near?'<b>Ya falta poco:</b> ':'Te aviso al llegar a <b>'+esc(alert.name)+'</b> · ')+'a '+km(st.meters));
 },err=>{
  // Solo se cancela si se negó el permiso; si la señal se pierde un momento (GPS, túnel o al cambiar la ubicación en DevTools → Sensores) se sigue esperando.
  if(err.code===1){toast('No se pudo seguir tu ubicación. Revisa el permiso de ubicación.');stopAlert();}
  else if(alert&&!alert.done)paintAlert('Te aviso al llegar a <b>'+esc(alert.name)+'</b> · buscando señal de ubicación…');
 },{enableHighAccuracy:true,maximumAge:5000,timeout:20000});
 toast('Aviso activado. Deja Rumbo abierta durante el viaje.');if(selectedId)renderDetail();
 window.dispatchEvent(new CustomEvent('rumbo-viaje',{detail:true}));
}
function stopAlert(quiet){if(alertWatch!=null)navigator.geolocation.clearWatch(alertWatch);alertWatch=null;const had=alert;alert=null;alertBar.hidden=true;if(had&&!quiet&&selectedId)renderDetail();if(had)window.dispatchEvent(new CustomEvent('rumbo-viaje',{detail:false}));}

// ¿Cómo llego?: origen (A) y destino (B) en el mapa; la lógica de búsqueda está en geo.plan.
$('#plan-locate').innerHTML=icon('locate')+'Salgo de donde estoy';$('#plan-swap').innerHTML=icon('swap')+'<span>Invertir</span>';$('#plan-reset').innerHTML=icon('undo')+'<span>Borrar</span>';$('#plan-swap').title='Invertir A y B';$('#plan-reset').title='Empezar de nuevo';
const minutes=m=>m<60?m+' min':Math.floor(m/60)+' h '+(m%60?m%60+' min':'');
function pickPlan(p){
 if(planPick==='from'){planFrom=p;planPick=planTo?'from':'to';}else{planTo=p;planPick='from';}
 if(planFrom&&planTo&&planPick==='from'&&!planTo)planPick='to';
 planIndex=0;renderPlan();drawMap();
 if(planFrom&&planTo)fit([planFrom,planTo]);
}
function planPin(p,label,cls){return L.marker(p,{icon:L.divIcon({className:'plan-pin',html:'<span class="plan-dot '+cls+'">'+label+'</span>',iconSize:[30,30],iconAnchor:[15,15]}),interactive:false});}
function renderPlan(){
 planLayer.clearLayers();
 $('#plan-from-label').textContent=planFrom?'Punto elegido en el mapa':'Toca el mapa';
 $('#plan-to-label').textContent=planTo?'Punto elegido en el mapa':planFrom?'Ahora toca tu destino':'Después toca tu destino';
 document.querySelectorAll('[data-pick]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.pick===planPick)));
 $('#plan-step').innerHTML=!planFrom?'<b>Paso 1 de 2.</b> Toca en el mapa de dónde sales o usa tu ubicación.':!planTo?'<b>Paso 2 de 2.</b> Ahora toca en el mapa a dónde vas.':'<b>¡Listo!</b> Toca A o B para cambiar un punto.';
 hint();
 $('#plan-swap').disabled=!(planFrom&&planTo);$('#plan-reset').disabled=!(planFrom||planTo);
 if(planFrom)planPin(planFrom,'A','from').addTo(planLayer);
 if(planTo)planPin(planTo,'B','to').addTo(planLayer);
 planOptions=planFrom&&planTo?geo.plan(planFrom,planTo,routes,walkMax):[];
 if(!(planFrom&&planTo)){$('#plan-results').textContent='';$('#plan-list').innerHTML='';return;}
 const direct=geo.distance(planFrom,planTo);
 $('#plan-results').textContent=planOptions.length?(planOptions.length===1?'1 colectiva te sirve':planOptions.length+' colectivas te sirven'):'';
 if(!planOptions.length){$('#plan-list').innerHTML='<li class="empty">'+icon('route')+'<p><b>Ninguna colectiva te lleva directo.</b><br>'+(direct<=walkMax*1.5?'Está a '+km(direct)+': te conviene caminar.':'Prueba con una distancia a pie mayor o mueve los puntos cerca de una ruta.')+'</p></li>';return;}
 planIndex=Math.min(planIndex,planOptions.length-1);
 $('#plan-list').innerHTML=planOptions.map((o,i)=>{const r=o.route;return '<li class="plan-option'+(i===planIndex?' on':'')+'" style="--c:'+r.color+'"><button type="button" class="plan-main" data-plan="'+i+'" aria-pressed="'+(i===planIndex)+'">'+badge(r)+'<span class="route-text"><b>'+esc(r.name)+'</b><small>'+(i===0?'La más rápida · ':'')+'unos '+minutes(o.minutes)+' en total</small></span><strong class="plan-time">'+o.minutes+'<small>min</small></strong></button>'+
  (i===planIndex?'<ol class="plan-steps"><li class="walk">Camina '+km(o.walkStart)+' hasta la ruta'+(o.boardStop?' (cerca de '+esc(o.boardStop)+')':'')+'</li><li class="ride">Sube a la '+esc(r.code?'ruta '+r.code:r.name)+' y recorre '+km(o.ride)+'</li><li class="walk">Baja'+(o.alightStop?' cerca de '+esc(o.alightStop):'')+' y camina '+km(o.walkEnd)+' a tu destino</li></ol><div class="plan-foot">'+(r.fare?'<span>'+icon('cash')+esc(r.fare)+'</span>':'')+'<button type="button" class="link-btn" data-alertplan>'+icon('bell')+'Avísame al bajar</button><button type="button" class="link-btn" data-open="'+esc(r.id)+'">Ver la ruta completa</button></div>':'')+'</li>';}).join('')+
  '<li class="fine plan-note">Tiempo aproximado: a pie 80 m por minuto y en colectiva unos 18 km/h. No incluye la espera.</li>';
 const o=planOptions[planIndex],r=o.route,sub=geo.slice(r.points,o.board,o.alight),up=geo.pointAt(r.points,o.board),down=geo.pointAt(r.points,o.alight);
 L.polyline(sub,{color:'#1f1d1a',weight:12,opacity:.9,interactive:false,lineCap:'round'}).addTo(planLayer);
 L.polyline(sub,{color:r.color,weight:7,interactive:false,lineCap:'round'}).addTo(planLayer);
 L.polyline(sub,{color:'#fffdf8',weight:3,opacity:.95,dashArray:'1 16',lineCap:'round',interactive:false,className:'route-flow'}).addTo(planLayer);
 for(const [a,b] of [[planFrom,up],[down,planTo]])L.polyline([a,b],{color:'#334155',weight:3,dashArray:'2 8',interactive:false,lineCap:'round'}).addTo(planLayer);
 for(const [p,t] of [[up,'Sube aquí'],[down,'Baja aquí']])L.circleMarker(p,{radius:7,color:r.color,weight:4,fillColor:'#fff',fillOpacity:1}).bindTooltip(t,{permanent:true,direction:'top',offset:[0,-8],className:'route-tip'}).addTo(planLayer);
 planLayer.eachLayer(l=>l.bringToFront?.());
}
$('#plan-reset').onclick=()=>{planFrom=planTo=null;planPick='from';planIndex=0;renderPlan();drawMap();};
$('#plan-swap').onclick=()=>{[planFrom,planTo]=[planTo,planFrom];planIndex=0;renderPlan();drawMap();};
$('#plan-locate').onclick=()=>{
 if(!navigator.geolocation)return toast('Este navegador no permite obtener tu ubicación.');
 $('#plan-locate').disabled=true;
 navigator.geolocation.getCurrentPosition(pos=>{$('#plan-locate').disabled=false;planPick='from';pickPlan([pos.coords.latitude,pos.coords.longitude]);if(!planTo)map.setView(planFrom,15);},()=>{$('#plan-locate').disabled=false;toast('No se pudo obtener tu ubicación. Toca el mapa para elegir de dónde sales.');},{enableHighAccuracy:true,timeout:10000});
};


let installPrompt;
const standalone=matchMedia('(display-mode: standalone)'),overlay=matchMedia('(display-mode: window-controls-overlay)');
// El botón de la barra siempre está a la vista en el navegador; dentro de la app instalada se oculta.
function installUI(){const inApp=standalone.matches||overlay.matches;$('#tb-install').hidden=inApp;}
standalone.addEventListener('change',installUI);overlay.addEventListener('change',installUI);
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;installUI();});
async function install(){
 if(!installPrompt)return toast(location.protocol==='file:'?'Abre Rumbo desde node server.js (localhost) para instalarla.':'Si ya la instalaste, ábrela desde el menú Inicio. Si no, en Edge abre el menú … → Aplicaciones → Instalar este sitio como aplicación.');
 try{await installPrompt.prompt();await installPrompt.userChoice;}catch{toast('Intenta instalar desde el menú del navegador.');}finally{installPrompt=null;installUI();}
}
$('#tb-install').onclick=install;
window.addEventListener('appinstalled',()=>{installPrompt=null;installUI();toast('Rumbo quedó instalada.');});
installUI();
// Al publicarse una versión nueva del service worker, la página se recarga una vez para usarla.
if('serviceWorker'in navigator){const habiaSW=!!navigator.serviceWorker.controller;let recargando=false;navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{});navigator.serviceWorker.addEventListener('controllerchange',()=>{if(habiaSW&&!recargando){recargando=true;location.reload();}});}

// Barra superior (también se integra a la barra de título con window-controls-overlay).
document.querySelectorAll('[data-icon]').forEach(el=>el.outerHTML=icon(el.dataset.icon));
$('#tb-help').onclick=()=>$('#about-dialog').showModal();
$('#tb-share').onclick=()=>{const r=routeById(selectedId);r?shareText(r):shareApp();};

// Sección de compartir: usa la ruta abierta o la primera de la lista.
$('#share-route').innerHTML=icon('share')+'Compartir ruta';$('#share-image').innerHTML=icon('image')+'Imagen';$('#share-image').title='Descargar o compartir una imagen del recorrido';$('#share-app').innerHTML=icon('share')+'Compartir la aplicación Rumbo';
function renderShare(){const r=selectedRoute();$('#share-card').hidden=!r;if(!r)return;$('#share-card').style.setProperty('--c',r.color);$('#share-title').textContent=(r.code?r.code+' · ':'')+r.name;$('#share-desc').textContent=describe(r).replace(/\n/g,' · ');}
window.addEventListener('rumbo-change',renderShare);
$('#share-route').onclick=()=>shareText(selectedRoute());$('#share-image').onclick=()=>shareImage(selectedRoute());$('#share-app').onclick=shareApp;
async function shareApp(){
 const data={title:'Rumbo · Colectivas de Tulancingo',text:'Mira por dónde pasan las colectivas de Tulancingo.',url:location.origin+location.pathname};
 try{if(navigator.share)await navigator.share(data);else if(navigator.clipboard&&isSecureContext){await navigator.clipboard.writeText(data.text+' '+data.url);toast('Enlace copiado al portapapeles.');}else toast(data.url);}
 catch(error){if(error.name!=='AbortError')toast('No se pudo compartir.');}
}

// share_target: muestra lo que otra aplicación compartió con Rumbo.
const shared=new URL(location.href);
if(['title','text','url'].some(k=>shared.searchParams.has(k))){
 $('#received').hidden=false;$('#received pre').textContent=['title','text','url'].map(k=>shared.searchParams.get(k)).filter(Boolean).join('\n\n')||'Contenido vacío.';
 ['title','text','url'].forEach(k=>shared.searchParams.delete(k));history.replaceState(null,'',shared.pathname+shared.search);
}
$('#received-close').innerHTML=icon('close');$('#received-close').onclick=()=>{$('#received').hidden=true;};

(async()=>{
 try{saved=new Set(JSON.parse(localStorage.getItem('rumbo-favorites')||'[]'));}catch{}
 try{routes=geo.validate(await (await fetch('rutas.json',{cache:'no-cache'})).json());}catch{toast('Todavía no hay rutas publicadas.');}
 routes.sort((a,b)=>a.code.localeCompare(b.code,'es',{numeric:true})||a.name.localeCompare(b.name,'es'));
 renderList();drawMap();publish();
 const all=routes.flatMap(r=>r.points);if(all.length)fit(all);
 const startTab=new URLSearchParams(location.search).get('tab');if(startTab==='near'||startTab==='plan')setTab(startTab);
})();
