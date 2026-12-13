"use strict";
(() => {
 const $=id=>document.getElementById(id), canvas=$("board"),ctx=canvas.getContext("2d");
 const s={board:null,tab:"components",q:"",selected:null,scale:1,tx:0,ty:0,fit:1,drag:false,lx:0,ly:0};
 const palette=["#C83434","#7FC87F","#ce7d2c","#4fcbcb","#db628b","#a7a5c6","#28ccd9","#e8b2a7","#f2eda1","#8dcb81","#ed7c33","#5bc3eb"];
 const esc=v=>String(v==null?"—":v),finite=v=>Number.isFinite(Number(v));
 function point(p){if(Array.isArray(p)&&p.length>=2)return{x:Number(p[0]),y:Number(p[1])};if(p&&typeof p==="object")return{x:Number(p.x??p.X),y:Number(p.y??p.Y)};return null}
 function notice(msg){$("notice").textContent=msg;$("notice").hidden=false}
 function resize(){const d=window.devicePixelRatio||1;canvas.width=Math.max(1,canvas.clientWidth*d);canvas.height=Math.max(1,canvas.clientHeight*d);ctx.setTransform(d,0,0,d,0,0);draw()}
 function getBounds(){const b=s.board;if(!b)return null;const raw=b.bounds;if(raw){const vals=[Number(raw.minX??raw.min_x??raw.xMin),Number(raw.minY??raw.min_y??raw.yMin),Number(raw.maxX??raw.max_x??raw.xMax),Number(raw.maxY??raw.max_y??raw.yMax)];if(vals.every(Number.isFinite)&&vals[2]>vals[0]&&vals[3]>vals[1])return{minX:vals[0],minY:vals[1],maxX:vals[2],maxY:vals[3]}}const pts=[];[...(b.pins||[]),...(b.outline||[])].forEach(p=>{const q=point(p);if(q&&Number.isFinite(q.x)&&Number.isFinite(q.y))pts.push([q.x,q.y])});(b.components||[]).forEach(c=>{const q=point(c.position);if(q&&Number.isFinite(q.x)&&Number.isFinite(q.y))pts.push([q.x,q.y])});if(!pts.length)return null;const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);let minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);if(minX===maxX){minX-=1;maxX+=1}if(minY===maxY){minY-=1;maxY+=1}return{minX,minY,maxX,maxY}}
 function xy(x,y){return[x*s.scale+s.tx,canvas.clientHeight-(y*s.scale+s.ty)]}
 function fit(){const b=getBounds();if(!b){notice("No valid coordinates or bounds were found. This model cannot be plotted.");return}const w=b.maxX-b.minX,h=b.maxY-b.minY,p=50;s.fit=Math.max(.000001,Math.min((canvas.clientWidth-p*2)/w,(canvas.clientHeight-p*2)/h));s.scale=s.fit;s.tx=(canvas.clientWidth-w*s.scale)/2-b.minX*s.scale;s.ty=(canvas.clientHeight-h*s.scale)/2-b.minY*s.scale;draw()}
 function draw(){ctx.clearRect(0,0,canvas.clientWidth,canvas.clientHeight);ctx.fillStyle="#001023";ctx.fillRect(0,0,canvas.clientWidth,canvas.clientHeight);if(!s.board)return;const b=s.board;ctx.save();ctx.lineCap="round";ctx.lineJoin="round";(b.traces||[]).forEach(t=>{if(!finite(t.x1)||!finite(t.y1)||!finite(t.x2)||!finite(t.y2))return;const a=xy(Number(t.x1),Number(t.y1)),z=xy(Number(t.x2),Number(t.y2));ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(z[0],z[1]);ctx.strokeStyle=s.selected?.type==="net"&&s.selected.name===t.net?"#ffe14d":palette[Math.abs(Number(t.layer)||0)%palette.length];ctx.lineWidth=Math.max(0.7,Math.min(3,(Number(t.width)||0.35)*s.scale));ctx.stroke()});const outline=(b.outline||[]).map(point).filter(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y));if(outline.length>1){ctx.beginPath();outline.forEach((p,i)=>{const q=xy(p.x,p.y);if(i)ctx.lineTo(...q);else ctx.moveTo(...q)});ctx.closePath();ctx.strokeStyle="#d0d2cd";ctx.lineWidth=1.5;ctx.stroke()}(b.pins||[]).forEach(p=>{if(!finite(p.x)||!finite(p.y))return;const q=xy(Number(p.x),Number(p.y)),active=(s.selected?.type==="component"&&p.componentRef===s.selected.name)||(s.selected?.type==="net"&&p.net===s.selected.name);ctx.beginPath();ctx.arc(q[0],q[1],Math.max(1.5,Math.min(5,(Number(p.radius)||1.2)*s.scale)),0,Math.PI*2);ctx.fillStyle=active?"#ffe14d":String(p.side||"").toLowerCase()==="bottom"?palette[1]:palette[0];ctx.fill()});(b.components||[]).forEach(c=>{const p=point(c.position);if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y))return;const q=xy(p.x,p.y);ctx.fillStyle=s.selected?.type==="component"&&s.selected.name===c.ref?"#ffe14d":"#d8e5ee";ctx.font="10px system-ui";if(s.scale>s.fit*.75)ctx.fillText(c.ref,q[0]+4,q[1]-4)});ctx.restore()}
 function list(){if(!s.board)return;const q=s.q.toLowerCase(),arr=s.tab==="components"?(s.board.components||[]).filter(c=>!q||String(c.ref).toLowerCase().includes(q)).map(c=>({name:c.ref,sub:(c.pinIds||[]).length+" pins · "+(c.side||"side unknown"),type:"component"})):(s.board.nets||[]).filter(n=>!q||String(n.name).toLowerCase().includes(q)).map(n=>({name:n.name,sub:(n.pinIds||[]).length+" connected pins",type:"net"}));$("counts").textContent=(s.board.components||[]).length+" parts · "+(s.board.nets||[]).length+" nets";const el=$("browser-list");el.replaceChildren();if(!arr.length){const e=document.createElement("div");e.className="empty";e.textContent="No matching entries.";el.append(e);return}arr.slice(0,5000).forEach(e=>{const item=document.createElement("button");item.type="button";item.className="item"+(s.selected?.type===e.type&&s.selected.name===e.name?" selected":"");const title=document.createElement("strong"),sub=document.createElement("small");title.textContent=esc(e.name);sub.textContent=e.sub;item.append(title,sub);item.onclick=()=>select(e.type,e.name);el.append(item)})}
 function detail(){const d=$("detail");d.replaceChildren();const heading=document.createElement("div");heading.className="detail-title";heading.textContent="Selection details";d.append(heading);if(!s.selected){const e=document.createElement("div");e.className="muted";e.textContent="Select a component or net from the explorer.";d.append(e);return}const rows=[];if(s.selected.type==="component"){const c=(s.board.components||[]).find(x=>x.ref===s.selected.name),p=c&&point(c.position);rows.push(["Reference",s.selected.name],["Side",c?.side||"Not provided"],["Position",p&&Number.isFinite(p.x)&&Number.isFinite(p.y)?p.x+", "+p.y:"Not provided"],["Pins",c?.pinIds?.length??0]);(s.board.pins||[]).filter(p=>p.componentRef===s.selected.name).forEach(p=>rows.push(["Pin "+esc(p.number||p.id),[esc(p.name),esc(p.net),"diode "+esc(p.diode),"V "+esc(p.voltage)].join(" · ")]))}else{rows.push(["Net",s.selected.name]);(s.board.pins||[]).filter(p=>p.net===s.selected.name).forEach(p=>rows.push([esc(p.componentRef),"Pin "+esc(p.number||p.id)+" · "+esc(p.name)+" · diode "+esc(p.diode)+" · V "+esc(p.voltage)]))}rows.forEach(([k,v])=>{const row=document.createElement("div");row.className="detail-row";const a=document.createElement("span"),z=document.createElement("span");a.textContent=k;z.textContent=esc(v);row.append(a,z);d.append(row)})}
 function select(type,name){s.selected={type,name};list();detail();draw()}
 function load(obj,name,opts={}){if(!obj||!Array.isArray(obj.components)||!Array.isArray(obj.pins)||!Array.isArray(obj.nets))throw Error("Not normalized board JSON. Expected components, pins and nets arrays. Generate it with parse_board.js first.");s.board=obj;s.selected=null;$("board-status").textContent=name;$("format-label").textContent=(obj.format||"Board")+" · "+(obj.units||"units unknown");$("welcome").hidden=true;if(!opts.keepView)$("notice").hidden=true;list();detail();if(getBounds())fit();else if(!opts.keepView)notice("Board data loaded, but no usable coordinates or bounds are available.");if(obj.warnings?.length&&!opts.keepView)notice("Parser notes: "+obj.warnings.join(" · "))}
 const layerFrame=$("layer-view"),showLayers=$("show-layers"),showBoard=$("show-board");
 function setWorkspace(mode){const full=mode==="layers";layerFrame.hidden=!full;canvas.hidden=full;$("welcome").hidden=full||!!s.board;$("notice").hidden=full||$("notice").textContent==="";$("detail").hidden=full;$("fit").hidden=full;$("reset").hidden=full;$("format-label").hidden=full;document.querySelector(".workspace").classList.toggle("layers-mode",full);showLayers.hidden=full;showBoard.hidden=!full;showLayers.setAttribute("aria-pressed",String(!full));showBoard.setAttribute("aria-pressed",String(full));if(full){requestAnimationFrame(()=>{try{layerFrame.contentWindow?.pcbDebug?.refresh?.();}catch(err){notice("Layer canvas resize failed: "+err.message);}});}else draw();}
 let pendingLayerLoad=null;
 function layerApiReady(){
  const w=layerFrame.contentWindow;
  return w&&w.pcbDebug&&typeof w.pcbDebug.load==="function"&&typeof w.RawPCBParser==="function";
 }
 function waitForLayerApi(){
  if(layerApiReady())return Promise.resolve(layerFrame.contentWindow);
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(new Error("Full-layer renderer did not initialize. Check the renderer scripts and CryptoJS connection.")),12000);
   layerFrame.addEventListener("load",()=>{clearTimeout(timer);if(layerApiReady())resolve(layerFrame.contentWindow);else reject(new Error("Full-layer renderer loaded without its parser API."));},{once:true});
  });
 }
 async function renderImhexJson(obj,name){
  setWorkspace("layers");
  const w=await waitForLayerApi();
  if(!w.pcbDebug.load(obj))throw new Error("ImHex JSON contains no drawable PCB records. Check that it was exported with the XZZPCB ImHex pattern.");
  $("board-status").textContent=name;
 }
 // XZZ signature: "XZZPCB" in clear, or XOR-obfuscated with the key stored at byte 0x10.
 function isXzzPcb(b){
  if(!b||b.length<0x11)return false;
  const sig="XZZPCB",k=b[0x10];
  return [0,k].some(key=>Array.from(sig).every((c,i)=>(b[i]^key)===c.charCodeAt(0)));
 }
 // Also populate the component/net explorer from the same file (separate copy:
 // the raw XZZ parser de-XORs its input buffer in place).
 function loadExplorerFromBytes(bytes,name){
  try{
   if(window.IRXzzParser&&typeof window.IRXzzParser.parseBoard==="function"){
    const board=window.IRXzzParser.parseBoard(bytes);
    load(board,name,{keepView:true});
   }
  }catch(err){console.warn("iRepairLab BV: explorer parse failed",err);}
 }
 async function renderRawPcb(file){
  setWorkspace("layers");
  $("board-status").textContent="Reading "+file.name+"…";
  notice("Loading raw XZZ PCB geometry into the integrated ImHex renderer…");
  const buffer=await file.arrayBuffer();
  const w=await waitForLayerApi();
  // Copy into the iframe's realm so the parser's DataView/typed arrays are same-realm (Safari-safe).
  const local=new w.Uint8Array(buffer.byteLength);local.set(new Uint8Array(buffer));
  const parsed=new w.RawPCBParser().parse(local.buffer);
  if(!w.pcbDebug.load(parsed))throw new Error("The .pcb parser returned no drawable records. The file may be incomplete or use an unsupported XZZ revision.");
  const stats=w.pcbDebug.refresh();
  if(!stats||!stats.width||!stats.height)throw new Error("Board parsed, but the layer canvas has no size. Rotate the device or switch views to retry.");
  $("board-status").textContent=file.name;
  const sc=w.pcbDebug.scene;
  notice("Rendered "+file.name+": "+sc.segments.length+" traces · "+sc.vias.length+" vias · "+sc.pins.length+" pins · "+sc.partsList.length+" parts · "+sc.netsList.length+" nets.");
  loadExplorerFromBytes(new Uint8Array(buffer),file.name);
 }
 layerFrame.addEventListener("load",()=>{
  if(!pendingLayerLoad)return;
  const job=pendingLayerLoad;pendingLayerLoad=null;
  job().catch(err=>{$("board-status").textContent="Layer render failed";notice(err.message||"Unable to render board.");setWorkspace("board");});
 });
 showLayers.addEventListener("click",()=>setWorkspace("layers"));showBoard.addEventListener("click",()=>setWorkspace("board"));
 $("board-file").addEventListener("change",async e=>{
  const files=Array.from(e.target.files||[]);if(!files.length)return;
  const jsonFile=files.find(f=>f.name.toLowerCase().endsWith(".json"));
  const boardFile=files.find(f=>/\.(pcb|brd|cad)$/i.test(f.name));
  try {
   if(jsonFile){
    const parsed=JSON.parse(await jsonFile.text());
    if(parsed&&Array.isArray(parsed.main_data_block)){
     await renderImhexJson(parsed,jsonFile.name);
    }else{
     load(parsed,jsonFile.name);
     if(boardFile)notice("Loaded normalized JSON. Native file was not processed in this import.");
    }
   }
   else {
    if(!boardFile)throw new Error("Choose an XZZ .pcb, Landrex/TestLink .brd, GenCAD .cad, or normalized .json file.");
    const head=new Uint8Array(await boardFile.slice(0,32).arrayBuffer());
    if(isXzzPcb(head)){
     await renderRawPcb(boardFile);
    }else{
     if(!window.IRXzzParser||typeof window.IRXzzParser.parseBoard!=="function")throw new Error("Parser bundle unavailable. Reload the page and try again.");
     $("board-status").textContent="Parsing "+boardFile.name+"…";
     notice("Parsing "+boardFile.name+" locally on this device. No upload is performed.");
     const board=window.IRXzzParser.parseBoard(new Uint8Array(await boardFile.arrayBuffer()));
     load(board,boardFile.name);
     notice("Parsed locally: "+board.components.length+" components · "+board.pins.length+" pins · "+board.nets.length+" nets. "+(board.warnings||[]).join(" "));
    }
   }
  } catch(err) {$("board-status").textContent="Import failed";notice((err&&err.message)||"Unable to parse selected board file.");}
  e.target.value="";
 });
 document.querySelectorAll(".tab").forEach(b=>b.addEventListener("click",()=>{s.tab=b.dataset.tab;document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x===b));list()}));$("search").addEventListener("input",e=>{s.q=e.target.value;list()});$("fit").onclick=fit;$("reset").onclick=fit;
 canvas.addEventListener("pointerdown",e=>{s.drag=true;s.lx=e.clientX;s.ly=e.clientY;canvas.classList.add("grabbing");canvas.setPointerCapture(e.pointerId)});canvas.addEventListener("pointermove",e=>{if(!s.drag)return;s.tx+=e.clientX-s.lx;s.ty-=e.clientY-s.ly;s.lx=e.clientX;s.ly=e.clientY;draw()});["pointerup","pointercancel","lostpointercapture"].forEach(n=>canvas.addEventListener(n,()=>{s.drag=false;canvas.classList.remove("grabbing")}));
 canvas.addEventListener("wheel",e=>{e.preventDefault();if(!s.board)return;const old=s.scale;s.scale=Math.max(s.fit*.08,Math.min(s.fit*30,old*Math.exp(-e.deltaY*.001)));const x=e.offsetX,y=canvas.clientHeight-e.offsetY;s.tx=x-(x-s.tx)*s.scale/old;s.ty=y-(y-s.ty)*s.scale/old;draw()},{passive:false});window.addEventListener("resize",resize);resize();
})();