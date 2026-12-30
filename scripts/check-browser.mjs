import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const origin = new URL(process.env.PORTFOLIO_TEST_URL ?? "http://localhost:19327").origin;
const cdp = process.env.CHROMIUM_CDP ?? "http://127.0.0.1:19328";
const output = process.env.PORTFOLIO_SCREENSHOTS;
const lan = new URL(origin).hostname === "portfolio-http.test"; // Mapped to loopback by the test Chromium.
assert(lan || ["localhost", "127.0.0.1"].includes(new URL(origin).hostname), "Usa un servidor de prueba local aislado.");
const telemetry = `${origin}/api/interactions`;
const adminKeyFile = process.env.PORTFOLIO_TEST_ADMIN_KEY_FILE;
const target = await (await fetch(`${cdp}/json/new?about:blank`, { method: "PUT" })).json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await once(socket, "open");
const pending = new Map(), errors = [], events = [], external = new Set();
const eventRequests = new Map(), acknowledged = new Set();
let sequence = 0;
socket.addEventListener("message", ({ data }) => {
  const message = JSON.parse(data);
  if (message.id) {
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    clearTimeout(request.timer);
    if (message.error) request.reject(new Error(`${request.method}: ${message.error.message}`)); else request.resolve(message.result);
  }
  if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.text);
  if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
    errors.push(message.params.args.map(({ value, description }) => value ?? description).join(" "));
  }
  if (message.method === "Log.entryAdded" && message.params.entry.level === "error") {
    const { source, url, text } = message.params.entry;
    // DevTools reports HTTP and transport failures independently of app logging.
    const expectedNetwork = source === "network" && url === telemetry;
    if (!expectedNetwork) errors.push(text);
  }
  if (message.method === "Network.requestWillBeSent") {
    const request = message.params.request;
    if (request.url.startsWith("http") && new URL(request.url).origin !== origin) external.add(new URL(request.url).origin);
    if (adminKeyFile && request.url === telemetry && request.postData) {
      const event = JSON.parse(request.postData);
      events.push(event);
      eventRequests.set(message.params.requestId, event.eventId);
    }
  }
  if (message.method === "Network.responseReceived" || message.method === "Network.loadingFailed") {
    const { requestId, response } = message.params;
    const eventId = eventRequests.get(requestId);
    if (eventId && response?.status === 204) acknowledged.add(eventId);
    eventRequests.delete(requestId);
  }
});
function call(method, params = {}) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Chromium no respondió a ${method}.`));
    }, 10_000);
    pending.set(id, { method, resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function ev(expression) {
  const { result, exceptionDetails } = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
}
async function waitFor(predicate, description, attempts = 75) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const result = await predicate();
    if (result) return result;
    await delay(40);
  }
  throw new Error(`Condición no alcanzada: ${description}`);
}
const until = (expression, attempts) => waitFor(() => ev(expression), expression, attempts);
const $ = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
const settled = () => ev("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
async function mouse(type, { x, y }, down = false) {
  return call("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons: down ? 1 : 0, clickCount: 1 });
}
async function center(selector) {
  return ev(`(() => {const e=${$(selector)}; const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
}
async function click(selector) {
  const point = await center(selector);
  await mouse("mousePressed", point, true); await mouse("mouseReleased", point);
}
async function key(type, key, windowsVirtualKeyCode, modifiers = 0, text) {
  await call("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode, modifiers, text });
}
async function enter() {
  await key("keyDown", "Enter", 13, 0, "\r");
  await key("keyUp", "Enter", 13);
}
async function moments(selector) {
  await ev(`${$(selector)}.scrollIntoView({block:'center',behavior:'instant'})`);
  await settled();
}
const stageSelector = ".topology-space";
async function ready(status = "ready") {
  const scene = `${$(stageSelector)}.dataset.scene`;
  await until(`${scene} === ${JSON.stringify(status)} || ${scene} === 'failed'`, 200);
  assert.equal(await ev(scene),status,"La escena no se cargó en Chromium");
}
async function navigate(path, predicate) {
  await call("Page.navigate", { url: `${origin}${path}` });
  await until(`document.readyState === 'complete' && (${predicate})`, 200);
  await settled();
}
async function viewport(width, height, mobile, mode, reduced) {
  await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
  await call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: mode }, { name: "prefers-reduced-motion", value: reduced ? "reduce" : "no-preference" }] });
  await navigate("/", `location.origin === ${JSON.stringify(origin)} && !!document.querySelector('.topology-node[aria-current]')`);
}
async function snapshot(name) {
  if (!output) return;
  await mkdir(output, { recursive: true });
  const { data } = await call("Page.captureScreenshot", { format: "webp", quality: 87 });
  await writeFile(join(output, `${name}.webp`), Buffer.from(data, "base64"));
}
function geometry() {
  return ev(`(() => {
    const box = s => { const r=document.querySelector(s).getBoundingClientRect();return [r.left,r.top,r.right,r.bottom]; };
    const active=document.querySelector('.topology-node[aria-current]');
    return {stage:box('.topology-space'), title:box('.topology-header h2'), reset:box('.topology-reset'),
      info:box('.topology-status'), panel:box('.topology'), header:box('.masthead'), footer:box('.site-footer'),
      viewport:[0,0,innerWidth,innerHeight], width:document.documentElement.clientWidth, scrollWidth:document.documentElement.scrollWidth,
      active:active?.hash, scroll:scrollY};
  })()`);
}

async function rendered() {
  if (process.argv.includes("--touch") || process.argv.includes("--sound")) return renderedCanvas();
  const { stage:[left,top,right,bottom],scroll } = await geometry();
  const { data } = await call("Page.captureScreenshot",{format:"png",
    clip:{x:left,y:top+scroll,width:right-left,height:bottom-top,scale:1}});
  return readPixels(`const image=new Image();image.src="data:image/png;base64,${data}";await image.decode();
    const canvas=document.createElement('canvas'), w=canvas.width=image.width, h=canvas.height=image.height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0);`, left, top);
}

async function renderedCanvas() {
  const { stage:[left,top,right,bottom] } = await geometry();
  return readPixels(`const stage=document.querySelector('.topology-space'), source=stage.querySelector('canvas');
    const canvas=document.createElement('canvas'), w=canvas.width=Math.round(${right-left}), h=canvas.height=Math.round(${bottom-top});
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.fillStyle=getComputedStyle(stage).backgroundColor;ctx.fillRect(0,0,w,h);ctx.drawImage(source,0,0,w,h);`, left, top);
}

function readPixels(setup, left, top) {
  return ev(`(async () => {
    ${setup}
    const pixels=ctx.getImageData(0,0,w,h).data, mask=new Uint8Array(48*32), bounds=[w,h,0,0], caps={};
    const sample=(3*w+Math.floor(w/2))*4, bg=[...pixels.slice(sample,sample+3)];
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){
      if((x<7||x>=w-7)&&(y<7||y>=h-7)) continue; // CSS rounds only the background corners.
      const i=(y*w+x)*4,r=pixels[i],g=pixels[i+1],b=pixels[i+2];
      if(Math.max(Math.abs(r-bg[0]),Math.abs(g-bg[1]),Math.abs(b-bg[2]))<=20) continue;
      bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
      bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
      mask[Math.floor(y*32/h)*48+Math.floor(x*48/w)]=1;
      const max=Math.max(r,g,b), min=Math.min(r,g,b), range=max-min;
      if(range<45) continue;
      const hue=((max===r?(g-b)/range:max===g?2+(b-r)/range:4+(r-g)/range)*60+360)%360;
      const id=hue>=21&&hue<=54?'inicio':hue>=198&&hue<=226?'perfil':hue>=130&&hue<=173?'habilidades':
        hue>=292&&hue<=347?'experiencia':hue<=17||hue>=350?'proyectos':hue>=178&&hue<=195?'contacto':null;
      if (!id) continue;
      const cap=caps[id]??={x:0,y:0,n:0};cap.x+=x;cap.y+=y;cap.n++;
    }
    for (const cap of Object.values(caps)) { cap.x=cap.x/cap.n+${left}; cap.y=cap.y/cap.n+${top}; }
    return {mask:[...mask],bounds,caps,size:[w,h]};
  })()`);
}

function assertContained(image) {
  const {bounds:[l,t,r,b],size:[w,h]}=image;
  assert(r-l>w*.18 && b-t>h*.18,`La carcasa no se ve: ${image.bounds}`);
  assert(l>=3 && t>=3 && r<w-3 && b<h-3,`Píxeles pegados al borde: ${image.bounds} de ${image.size}`);
}

function shapeDelta(a,b) {
  assert.deepEqual(a.size,b.size);
  let different=0, union=0;
  for(let i=0;i<a.mask.length;i++) {
    if(a.mask[i] || b.mask[i]) union++;
    if(a.mask[i] !== b.mask[i]) different++;
  }
  return different/union;
}

function sameGeometry(before,after,reason) {
  const difference=shapeDelta(before,after);
  assert(difference<.025,`${reason}: diferencia en ${Math.round(difference*100)}% del contorno`);
}
async function scrollPage(progress) {
  await ev(`scrollTo({top:(document.documentElement.scrollHeight-innerHeight)*${progress},behavior:'instant'})`);
  await settled();
  assert(await ev(`Math.abs(scrollY-(document.documentElement.scrollHeight-innerHeight)*${progress}) <= 1`));
}
const contained = ([l,t,r,b], [L,T,R,B]) => l >= L-1 && t >= T-1 && r <= R+1 && b <= B+1;
const disjoint = ([l,t,r,b], [L,T,R,B]) => r <= L + 1 || R <= l + 1 || b <= T + 1 || B <= t + 1;
const node = id => `.topology-node[href="#${id}"]`;
async function motionBounds() {
  const frame = await geometry();
  assert.equal(frame.scrollWidth, frame.width);
  assert(frame.header[3] <= frame.panel[1] + 1 && frame.panel[3] <= frame.footer[1] + 1,
    "La tarjeta invade la cabecera o el pie de página");
  assert(contained(frame.stage,frame.viewport) && contained(frame.stage,frame.panel), "Escena fuera de su tarjeta");
  for (const box of [frame.title,frame.reset,frame.info]) {
    assert(contained(box,frame.viewport) && disjoint(box,frame.stage), "Título, restauración o información fuera de su región visible");
  }
  const hit = await ev(`['.topology-header h2','.topology-reset','.topology-status strong'].every(selector=>{
    const e=document.querySelector(selector),r=e.getBoundingClientRect();
    return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  })`);
  assert(hit, "Un control está tapado.");
  return frame;
}

async function drag(from,dx,dy) {
  await mouse("mouseMoved",from);
  await mouse("mousePressed",from,true);
  for (const t of [.2,.45,.75,1]) await mouse("mouseMoved",{x:from.x+dx*t,y:from.y+dy*t},true);
  await mouse("mouseReleased",{x:from.x+dx,y:from.y+dy});
  await settled();
}

async function typography() {
  const belowMinimum = await ev(`[...document.querySelectorAll('body *')].filter(e => {
    if (!e.getClientRects().length || e.matches('.sr-only, script, style, summary span.sr-only, .skip-link:not(:focus)')) return false;
    return [...e.childNodes].some(n => n.nodeType===3 && n.textContent.trim()) &&
      parseFloat(getComputedStyle(e).fontSize) < parseFloat(getComputedStyle(document.documentElement).fontSize);
  }).map(e=>e.textContent.trim().slice(0,40))`);
  assert.deepEqual(belowMinimum, []);
}

const observeKeyAudio = `window.keyClicks = [];
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function(...args) {
    const result = start.apply(this,args);
    if (this.buffer && this.context.state === 'running') keyClicks.push(this.buffer.length);
    return result;
  };`;

async function firstTouchSound() {
  const { identifier } = await call("Page.addScriptToEvaluateOnNewDocument",{source:observeKeyAudio});
  await viewport(1366,768,false,"dark",true);
  await call("Page.removeScriptToEvaluateOnNewDocument",{identifier});
  await ready();
  const cap = (await rendered()).caps.perfil;
  assert(cap,"No se ve la tecla Perfil");
  assert.equal(await ev("navigator.userActivation.hasBeenActive"),false);
  await call("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:5});
  try {
    await call("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:cap.x,y:cap.y}]});
    await call("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    await until("location.hash === '#perfil' && keyClicks.length === 1");
    console.log("El primer toque navega y suena sin un clic previo.");
  } finally {
    await call("Emulation.setTouchEmulationEnabled",{enabled:false});
  }
}

async function hoverSound() {
  const { identifier } = await call("Page.addScriptToEvaluateOnNewDocument", { source: observeKeyAudio });
  await viewport(1366, 768, false, "dark", true);
  await call("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  await ready();
  const scene = await rendered();
  assertContained(scene);
  const gap = await ev(`${$('.topology')}.getBoundingClientRect().left - ${$('.content-column')}.getBoundingClientRect().right`);
  assert(gap >= 32 && gap <= 56, `Separación de columnas inesperada: ${gap}px`);
  console.log(`Escritorio 1366px: separación ${Math.round(gap)}px; teclado contenido en la escena.`);
  const cap = scene.caps.perfil;
  assert(cap, "No se ve la tecla Perfil");
  await mouse("mouseMoved", cap);
  await until(`${$('.topology-status strong')}.textContent === 'Sobre mí'`);
  assert.equal(await ev("navigator.userActivation.hasBeenActive"), false);
  if (!await ev("keyClicks.length")) {
    await call("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, text: "a" });
    await call("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", windowsVirtualKeyCode: 65 });
  }
  await until("keyClicks.length === 1");
  await mouse("mouseMoved", { x: 500, y: 82 });
  await until("keyClicks.length === 2");
  console.log("Hover: pulsación y liberación audibles sin un clic previo.");
}

async function tuning() {
  const { identifier } = await call("Page.addScriptToEvaluateOnNewDocument",{source:`(() => {
    ${observeKeyAudio}
    window.introSteps = [];
    window.introTimes = [];
    new MutationObserver(records => {
      for (const {oldValue} of records) {
        if (oldValue && oldValue !== 'turn' && window.introSteps.at(-1) !== oldValue) {
          window.introSteps.push(oldValue);
          window.introTimes.push(performance.now());
        }
      }
    }).observe(document, {subtree:true,attributes:true,attributeOldValue:true,attributeFilter:['data-intro']});
  })()`});
  await viewport(1366,768,false,"dark",false);
  await call("Page.removeScriptToEvaluateOnNewDocument",{identifier});
  await ready();
  await click(".hero h1"); // Real user activation for Web Audio.
  await until(`introSteps.includes('contacto') && !${$('.topology-live')}.hasAttribute('data-intro')`, 400);
  assert.deepEqual(await ev("introSteps"),["inicio","perfil","habilidades","experiencia","proyectos","contacto"]);
  assert(await ev("introTimes.at(-1) - introTimes[0] < 780"),"Las seis pulsaciones tardaron demasiado");
  assert.deepEqual(await ev("[scrollY,location.hash,keyClicks.length]"),[0,"",0],"La introducción provocó navegación o sonido");

  await mouse("mouseMoved",{x:260,y:85});
  await settled();
  let maxGap = 0;
  for (const point of [{x:650,y:98},{x:350,y:80},{x:685,y:100}]) {
    await ev(`void (window.trailSample = new Promise(resolve => addEventListener('pointermove', () => {
      const halo = document.querySelector('.elastic-blob');
      const dot = document.querySelector('.elastic-dot');
      const samples = [];
      function sample() {
        const h = halo.getBoundingClientRect(), d = dot.getBoundingClientRect();
        const style = getComputedStyle(halo);
        const m = new DOMMatrixReadOnly(style.transform);
        samples.push({gap:Math.hypot(h.x+h.width/2-d.x-d.width/2,h.y+h.height/2-d.y-d.height/2),
          width:parseFloat(style.width)*Math.hypot(m.a,m.b),
          height:parseFloat(style.height)*Math.hypot(m.c,m.d)});
        if (samples.length < 3) requestAnimationFrame(sample);
        else resolve(samples);
      }
      requestAnimationFrame(sample);
    }, {once:true})))`);
    await mouse("mouseMoved",point);
    for (const sample of await ev("trailSample")) {
      maxGap = Math.max(maxGap, sample.gap);
      assert(sample.gap <= 25,`El halo se separó ${sample.gap.toFixed(1)} px del puntero`);
      assert(sample.width >= 44 && sample.height >= 44 && Math.max(sample.width,sample.height) <= 60,
        `El halo se deformó: ${sample.width.toFixed(1)}×${sample.height.toFixed(1)} px`);
    }
  }
  assert(maxGap > 17,`La estela no aumentó: ${maxGap.toFixed(1)} px`);

  for (const selector of [".wordmark", ".hero .socials a", ".skill-choices button", ".project-card summary", ".contact-section .socials a"]) {
    await moments(selector);
    const point = await center(selector);
    await mouse("mouseMoved",{x:point.x-9,y:point.y});
    await until(`Math.abs(parseFloat(getComputedStyle(${ $(selector) }).translate)) > 1`);
  }
  await scrollPage(0);
  const reset = await center(".topology-reset");
  await mouse("mouseMoved",{x:reset.x-12,y:reset.y});
  await until(`Math.abs(parseFloat(getComputedStyle(${$('.topology-reset')}).translate)) > 1`);
  await click(".topology-reset");
  assert(await ev("document.activeElement?.matches('.topology-reset')"),"Restablecer no recibe el clic con magnetismo");
  assert.equal(await ev("introSteps.length"),6,"La introducción se repitió al volver arriba");

  const links = await ev(`[...document.querySelectorAll('a[href]')].map(a=>[a.getAttribute('href'),a.target,a.rel,a.download])`);
  for (const [href,target,rel,download] of links) {
    if (href.startsWith("#")) assert.notEqual(target,"_blank",href);
    else if (download) { assert.equal(new URL(href, origin).origin, origin); assert.notEqual(target, "_blank"); }
    else { assert.equal(target,"_blank",href); assert(rel.split(" ").includes("noopener"),href); }
  }
  const preview = ".project-preview a";
  await moments(".project-card summary");
  await click(".project-card summary");
  await moments(preview);
  const previewUrl = await ev(`${$(preview)}.href`);
  await click(preview);
  let previewTab;
  for (let attempt=0; !previewTab && attempt<60; attempt++) {
    const tabs = await (await fetch(`${cdp}/json/list`)).json();
    previewTab = tabs.find(tab => tab.id !== target.id && tab.url === previewUrl);
    if (!previewTab) await delay(50);
  }
  assert(previewTab,"La captura no abrió una pestaña independiente");
  await fetch(`${cdp}/json/close/${previewTab.id}`);
  await call("Page.bringToFront");
  await until("!document.hidden && document.hasFocus()");
  assert.equal(await ev("location.pathname"),"/","El enlace sustituyó el portfolio");
  await scrollPage(0);

  const away = async () => {
    await mouse("mouseMoved",{x:-12,y:-12});
    await until("!document.documentElement.hasAttribute('data-elastic-pointer')");
  };
  await away();
  const first = await motionBounds();
  const initial = await rendered();
  const profile = initial.caps.perfil;
  assert(profile && initial.caps.inicio);

  await mouse("mouseMoved",profile);
  assert(await ev("!document.querySelector('.topology [data-magnetic-target]')"),"La escena activó el magnetismo");
  await until("keyClicks.length === 1");
  await away();
  await until("keyClicks.length === 2");
  const samples = await ev("keyClicks.slice()");
  assert.notEqual(samples[0],samples[1], "El hover debe disparar muestras distintas al entrar y salir");

  await ev(`${$('#perfil')}.scrollIntoView({block:'start',behavior:'instant'})`);
  await until(`${$(node('perfil'))}.getAttribute('aria-current') === 'location'`);
  await delay(180);
  const current = await motionBounds();
  const scrolled = await rendered();
  assert(Math.abs(first.stage[1]-current.stage[1]) <= 1, "El teclado cambió de altura al quedar sticky");
  assert(scrolled.caps.perfil.y - profile.y > 3 && initial.caps.inicio.y - scrolled.caps.inicio.y > 3,
    "Al cambiar de sección debe hundirse su tecla y soltarse la anterior");
  assert.deepEqual(await ev("keyClicks.slice()"),samples,"Cambiar de sección con scroll no debe sonar");
  await scrollPage(1);
  assert(Math.abs(first.stage[1]-(await motionBounds()).stage[1]) <= 1,"El teclado se desplazó hacia el pie");

  await scrollPage(0);
  await until(`${$(node('inicio'))}.getAttribute('aria-current') === 'location'`);
  await ev(`(() => {window.scrollSamples=[];addEventListener('scroll',()=>scrollSamples.push(scrollY),{passive:true});return true;})()`);
  await mouse("mouseMoved",profile);
  await mouse("mousePressed",profile,true);
  await mouse("mouseReleased",profile);
  await until("location.hash === '#perfil' && document.activeElement?.id === 'perfil'", 375);
  const motion=await ev(`({y:scrollY,samples:scrollSamples})`);
  assert(new Set(motion.samples.filter(y=>y>0 && y<motion.y-1)).size >= 2,"La navegación saltó sin recorrer posiciones intermedias");
  await until(`${$(node('perfil'))}.getAttribute('aria-current') === 'location'`);
  console.log("Cursor y enlaces, introducción sin efectos, tecla activa, altura, scroll suave y tecleo verificados.");
}

async function footer() {
  await viewport(390, 844, true, "dark", true);
  const footer = $(".site-footer");
  assert.deepEqual(await ev(`[${footer}.textContent.trim(), ${footer}.querySelectorAll('a,button').length]`),
    ["© 2026 Javier Palacios. All rights reserved.", 0]);
  const visitor = lan ? "portfolio-visitor" : "__Host-portfolio-visitor";
  const getVisitor = async () => (await call("Network.getCookies", { urls: [origin] })).cookies.find(cookie => cookie.name === visitor);
  const issued = await waitFor(getVisitor, "cookie de la visita después de hidratar", 125);
  assert(issued?.secure === !lan && issued.httpOnly);
  assert.equal(await ev("navigator.userActivation.hasBeenActive"), false);
  await navigate("/", `!!${$('.site-footer')}`);
  const returning = await getVisitor();
  assert(returning && returning.value === issued.value);
  assert.equal(await ev("document.documentElement.scrollWidth"), 390, "El pie desborda en móvil");
  console.log("Pie de página en texto plano y UUID de primera carga verificados en móvil, sin clics.");
}

async function cvDownloads() {
  const directory = await mkdtemp(join(tmpdir(), "portfolio-cv-"));
  const file = join(directory, "Javier_Palacios_CV.pdf");
  const link = "#contacto .cv-download a";
  try {
    await call("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: directory });
    await moments(link);
    const point = await center(link);
    await mouse("mouseMoved", { x: point.x - 9, y: point.y });
    await until(`Math.abs(parseFloat(getComputedStyle(${$(link)}).translate)) > 1`);
    await snapshot("contacto-cv");
    for (const language of ["es", "en"]) {
      if (language === "en") await click('#contacto button[lang="en"]');
      await click(link);
      const downloaded = await waitFor(async () => {
        try { return await readFile(file); }
        catch (error) { if (error.code !== "ENOENT") throw error; }
      }, `descarga del CV (${language})`);
      assert.deepEqual(downloaded, await readFile(new URL(`../public/assets/cv/${language}/Javier_Palacios_CV.pdf`, import.meta.url)));
      await unlink(file);
    }
  } finally {
    try { await call("Browser.setDownloadBehavior", { behavior: "default" }); }
    finally { await rm(directory, { recursive: true, force: true }); }
  }
  console.log("Contacto: selector de idioma, descarga magnética y ambos PDF con el mismo nombre.");
}

async function interactions() {
  await viewport(1366, 768, false, "dark", false);
  await ready();
  await call("Emulation.setEmulatedMedia",{features:[{name:"prefers-color-scheme",value:"dark"},{name:"prefers-reduced-motion",value:"reduce"}]});
  await mouse("mouseMoved",{x:500,y:82});
  const neutral = await rendered();
  assertContained(neutral);
  assert.equal(Object.keys(neutral.caps).length,6,"Deben verse seis teclas");
  const keycap = neutral.caps.perfil;
  await mouse("mouseMoved", keycap);
  await until(`${$('.topology-status strong')}.textContent === 'Sobre mí'`);
  await delay(120);
  const pressed = await rendered();
  assert(pressed.caps.perfil.y > neutral.caps.perfil.y + 2,"El hover no hundió la tecla 3D");
  await mouse("mouseMoved", {x:500,y:82});
  await delay(120);
  await call("Emulation.setEmulatedMedia",{features:[{name:"prefers-color-scheme",value:"dark"},{name:"prefers-reduced-motion",value:"no-preference"}]});
  const dragStart = await center(stageSelector);
  const {stage:[left,top,right,bottom]} = await motionBounds();
  const width = right-left, height = bottom-top;
  const away = async () => {
    await mouse("mouseMoved",{x:-12,y:-12});
    await until("!document.documentElement.hasAttribute('data-elastic-pointer')");
    await settled();
  };
  await away();
  for (const [dx,dy] of [[width,0],[0,height]]) {
    await drag(dragStart,dx*.5,dy*.5);
    await away();
    const reverse = await rendered();
    assertContained(reverse);
    assert(shapeDelta(neutral,reverse)>.11,"El giro no mostró una cara distinta");
    await snapshot(dx ? "teclado-girado" : "teclado-reverso");
    await drag(dragStart,dx*.5,dy*.5);
    await away();
    sameGeometry(neutral,await rendered(),"No completó una vuelta de 360°");
  }
  await drag(dragStart,width*.15,height*.19);
  await away();
  const rotated=await rendered();
  assertContained(rotated);
  assert(shapeDelta(neutral,rotated)>.12,"El arrastre diagonal no cambió la proyección");
  assert.equal(await ev("location.hash"),"","El arrastre activó una tecla");
  const before = await motionBounds();
  await click(".topology-reset");
  await away();
  await delay(700);
  const after = await motionBounds();
  sameGeometry(neutral,await rendered(),"El botón no restauró el encuadre inicial");
  assert.equal(after.scroll,before.scroll);
  assert.equal(after.active,before.active);
  await snapshot("teclado-restablecido");
  await mouse("mouseMoved",keycap);
  await mouse("mousePressed",keycap,true);
  await mouse("mouseReleased",keycap);
  await until("location.hash === '#perfil'");
  await until(`${$(node('perfil'))}.getAttribute('aria-current') === 'location'`);
  await scrollPage(0);
  const theme = await center(".theme-switch");
  await mouse("mouseMoved",{x:theme.x-10,y:theme.y});
  await until(`document.documentElement.hasAttribute('data-elastic-pointer') && ${$('.elastic-dot')}.style.opacity === '0' && ${$('.elastic-blob')}.getBoundingClientRect().width > 54`);
  assert(Math.abs((await center(".theme-switch")).x-theme.x)>1,"El cursor no atrajo el control original");
  await snapshot("cursor-magnetico");
  await cvDownloads();
  await call("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  await until(`getComputedStyle(${ $('.elastic-cursor') }).display === 'none'`);
  await ev(`${$(node('experiencia'))}.focus()`);
  await enter();
  await until(`${$(node('experiencia'))}.getAttribute('aria-current') === 'location'`);
  await until(`${$('#experiencia')}.getBoundingClientRect().top >= ${$('.masthead')}.getBoundingClientRect().bottom`);
  assert(await ev(`${$('#bug-bounty h3')}.textContent.includes('HackerOne')`));
  assert.equal(await ev("document.querySelectorAll('.project-card').length"), 3);
  assert.equal(await ev("document.querySelectorAll('.credentials li').length"), 6);
  assert.doesNotMatch(await ev("document.body.innerText"), /portfolio técnico|declarad[ao]|pendiente de verificar|según el usuario|Evolve-AI/i);
  assert(await ev(`[...document.querySelectorAll('svg.lucide-arrow-up-right')].every(icon => {
    const a=icon.closest('a');return a && a.origin !== location.origin && a.href.startsWith('https://');
  }) && [...document.querySelectorAll('svg.lucide-arrow-down-right')].every(icon => {
    const a=icon.closest('a');return a && a.origin === location.origin && !!document.getElementById(a.hash.slice(1));
  })`));
  for (const file of ["CV.md","LINKEDIN.md"]) assert.equal((await fetch(`${origin}/${file}`)).status,404);
  await snapshot("portatil-oscuro-experiencia");

  const beforeSelection = await touchMap();

  if (adminKeyFile) {
    const key = (await readFile(adminKeyFile, "utf8")).trim();
    const selected = await waitFor(() => {
      for (let i = beforeSelection; i < events.length; i++) {
        const event = events[i];
        if (event.type === "topology" && event.target === "nodo" && event.section === "proyectos" && acknowledged.has(event.eventId)) return event;
      }
    }, "selección de Proyectos guardada");
    await viewport(1366,768,false,"light",true);
    await navigate(`/interactions?${new URLSearchParams({ q: key })}`,
      `location.pathname === '/interactions' && !location.search && !!${$('#visitantes')}`);
    await typography();
    const checkbox = `input[name="ref"][value="${selected.eventId}"]`;
    await moments(checkbox);
    await click(checkbox);
    await moments("#remove-events button");
    await click("#remove-events button");
    await until(`${$('.dashboard h2')}?.textContent === 'Confirmar eliminación'`);
    await click(".dashboard button.danger");
    await until(`!!${$('#visitantes')} && !${$(checkbox)}`);
    await ev("scrollTo(0,0)");
    await snapshot("panel-claro");
  } else console.log("NOT EXECUTED: confirmación administrativa en Chromium (falta clave de prueba).");
  console.log("Interfaz: giro de 360°, contención, tecla mecánica, cursor magnético, restablecer, táctil y navegación.");
}

async function touchMap() {
  await viewport(390, 844, true, "dark", true);
  await call("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  async function touch({ x, y }, dx = 0, dy = 0) {
    await call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (const progress of dx || dy ? [.2, .45, .75, 1] : []) {
      await call("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + dx * progress, y: y + dy * progress }] });
    }
    await call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  try {
    await touch(await center(".topology-toggle"));
    await until(`${$('.topology-toggle')}.getAttribute('aria-expanded') === 'true'`);
    await ready();
    const neutral = await rendered();
    const initialScroll = await ev("scrollY");
    for (const [dx, dy] of [[65, 0], [0, -70], [60, -78]]) {
      await touch(await center(stageSelector), dx, dy);
      await settled();
      const rotated = await rendered();
      assertContained(rotated);
      assert(shapeDelta(neutral, rotated) > .1, `No giró con el arrastre táctil ${dx},${dy}`);
      assert.equal(await ev("scrollY"), initialScroll, "El arrastre del teclado desplazó el fondo");
      assert.equal(await ev("location.hash"), "");
      await touch(await center(".topology-reset"));
      await settled();
      sameGeometry(neutral, await rendered(), "No se restableció con movimiento reducido");
    }
    await ev("document.addEventListener('scrollend', () => { window.backgroundScrollEnded = true; }, { once: true });");
    await touch(await center(".topology-status"), 0, -65);
    await until(`scrollY > ${initialScroll}`);
    await until("window.backgroundScrollEnded === true");
    await scrollPage(0);
    const beforeSelection = events.length;
    await touch((await rendered()).caps.proyectos);
    await until("location.hash === '#proyectos'");
    await until(`${$(node('proyectos'))}.getAttribute('aria-current') === 'location'`);
    assert.equal(await ev(`${$('.topology-toggle')}.getAttribute('aria-expanded')`), "false");
    await snapshot("movil-oscuro-proyectos");
    console.log("Móvil: arrastre horizontal, vertical y diagonal sin scroll; fuera del lienzo sí se puede desplazar.");
    return beforeSelection;
  } finally {
    await call("Emulation.setTouchEmulationEnabled", { enabled: false });
  }
}

async function loading() {
  let release;
  const pendingRequest = new Promise(resolve => { release = resolve; });
  const intercept = ({data}) => {
    const message = JSON.parse(data);
    if (message.method === "Fetch.requestPaused") release(message.params.requestId);
  };
  socket.addEventListener("message",intercept);
  await call("Network.setCacheDisabled",{cacheDisabled:true});
  await call("Fetch.enable",{patterns:[{urlPattern:`${origin}/assets/keyboard/keycaps.glb`}]});
  try {
    await viewport(1366,768,false,"light",true);
    const requestId = await Promise.race([pendingRequest,delay(15_000, null, {ref:false})]);
    assert(requestId,"No se solicitó el modelo original");
    const waiting = await geometry();
    assert(await ev(`(() => {
      const stage=document.querySelector('.topology-space'), loader=stage.querySelector('.topology-loader');
      const hero=document.querySelector('.hero-actions .pill'), r=hero.getBoundingClientRect();
      return stage.dataset.scene==='loading' && loader?.offsetWidth > 100 && loader.querySelector('svg') &&
        hero.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    })()`),"La pantalla de carga no está confinada al teclado");
    await snapshot("teclado-cargando");
    await call("Fetch.continueRequest",{requestId});
    await ready();
    assert.equal(await ev(`!!${$('.topology-loader')}`),false,"La carga sigue tapando el teclado");
    assert.deepEqual((await geometry()).stage,waiting.stage);
    const image=await rendered();
    assertContained(image);
    assert.equal(Object.values(image.caps).filter(cap=>cap.n>150).length,6,"Deben verse las seis teclas");
    await snapshot("teclado-iconos");
    const point=image.caps.perfil;
    await mouse("mouseMoved",point);
    await until(`${$('.topology-status strong')}.textContent === 'Sobre mí'`);
    await mouse("mousePressed",point,true);
    await mouse("mouseReleased",point);
    await until(`${$(node('perfil'))}.getAttribute('aria-current') === 'location'`);
  } finally {
    socket.removeEventListener("message",intercept);
    await call("Fetch.disable");
    await call("Network.setCacheDisabled",{cacheDisabled:false});
  }
  console.log("Carga local: logo durante la espera, seis teclas después y navegación sin reflujo del lienzo.");
}

async function independence() {
  const referrer = "https://referrer.example/private?not-for-telemetry=1#fragment";
  const { identifier } = await call("Page.addScriptToEvaluateOnNewDocument", {
    source: `Object.defineProperty(document, 'referrer', { value: ${JSON.stringify(referrer)} })`,
  });
  const scenarios = [
    { name: "API deshabilitada", responses: [404], visits: 1 },
    { name: "API lenta", responses: [null, 204], visits: 2 },
    { name: "API con error 500", responses: [500], visits: 3 },
    { name: "API limitada (429)", responses: [429], visits: 3 },
    { name: "API bloqueada", responses: ["BlockedByClient"], visits: 3 },
    { name: "base de datos inaccesible (503)", responses: [503], visits: 3 },
    { name: "API intermitente", responses: [503, "ConnectionReset", 204], visits: 3 },
  ];
  let state;
  const intercept = ({ data }) => {
    const message = JSON.parse(data);
    if (message.method !== "Fetch.requestPaused") return;
    const { requestId, request } = message.params;
    const current = state;
    try {
      assert.equal(request.method, "POST");
      const event = JSON.parse(request.postData);
      const { attempts, responses } = current;
      const index = attempts.push({ event, at: performance.now() }) - 1;
      const response = responses[Math.min(index, responses.length - 1)];
      if (response === null) return; // Stay paused until the client's own timeout.
      const resolution = typeof response === "string"
        ? call("Fetch.failRequest", { requestId, errorReason: response })
        : call("Fetch.fulfillRequest", {
          requestId, responseCode: response,
          responseHeaders: response === 429 ? [{ name: "Retry-After", value: "1" }] : [],
        });
      void resolution.catch(error => current.failures.push(error));
    } catch (error) {
      current.failures.push(error);
      void call("Fetch.failRequest", { requestId, errorReason: "Failed" }).catch(() => {});
    }
  };
  socket.addEventListener("message", intercept);
  await call("Fetch.enable", { patterns: [{ urlPattern: telemetry }] });
  try {
    await call("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await call("Emulation.setEmulatedMedia", { features: [
      { name: "prefers-color-scheme", value: "light" },
      { name: "prefers-reduced-motion", value: "reduce" },
    ] });
    for (const [index, scenario] of scenarios.entries()) {
      state = { ...scenario, attempts: [], failures: [] };
      const path = `/?independence=${index}`;
      await navigate(path, `location.search === ${JSON.stringify(`?independence=${index}`)} && !!${$('.theme-switch')}`);

      const beforeTheme = await ev("document.documentElement.dataset.theme");
      await click(".theme-switch");
      await until(`document.documentElement.dataset.theme !== ${JSON.stringify(beforeTheme)}`);
      await ready();
      await ev(`${$(node('habilidades'))}.focus()`);
      await enter();
      await until(`location.hash === '#habilidades' && ${$(node('habilidades'))}.getAttribute('aria-current') === 'location'`);

      if (index === 0) {
        const preview = ".project-card .project-preview img";
        await moments(".project-card summary");
        await click(".project-card summary");
        await until(`${$(preview)}.complete && ${$(preview)}.naturalWidth > 0`);
        assert(await ev(`${$(preview)}.currentSrc === ${$(preview)}.closest('a').href`), "La captura no usa el recurso estático original");
        await waitFor(() => state.attempts.length, scenario.name);
        await delay(450); // Also catch a later section event accidentally re-opening a disabled API.
        assert.equal(state.attempts.length, 1, scenario.name);
      } else {
        await waitFor(() => state.attempts.some(({ event }) => event.type !== "visit"), scenario.name, 175);
      }
      const { attempts } = state;
      const firstVisit = attempts[0];
      assert.equal(firstVisit.event.type, "visit", scenario.name);
      assert.equal(firstVisit.event.referer, "https://referrer.example");
      assert.match(firstVisit.event.eventId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      const visits = attempts.filter(({ event }) => event.type === "visit");
      assert.equal(visits.length, scenario.visits, scenario.name);
      assert(visits.every(({ event }, i) => event.eventId === firstVisit.event.eventId && attempts[i] === visits[i]),
        `${scenario.name}: los reintentos cambiaron el UUID o adelantaron otra interacción`);
      if (scenario.responses[0] === 429) {
        assert(visits.every(({ at }, i) => i === 0 || at - visits[i - 1].at >= 950), "El cliente ignoró Retry-After");
        assert(attempts[visits.length].at - visits.at(-1).at >= 950, "El siguiente evento ignoró Retry-After");
      }
      if (scenario.responses.at(-1) === 204) {
        await waitFor(() => attempts.some(({ event }) => event.type === "theme"), `${scenario.name}: interacción enviada después de recuperar la API`);
      }
      if (scenario.responses[0] === null) {
        assert(visits[1].at - visits[0].at >= 1_950, "La segunda solicitud adelantó la solicitud lenta");
      }
      await call("Page.navigate", { url: "about:blank" });
      await until("location.href === 'about:blank'");
      assert.deepEqual(state.failures, []);
      console.log(`Portada independiente: ${scenario.name}.`);
    }
  } finally {
    socket.removeEventListener("message", intercept);
    await call("Fetch.disable");
    await call("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  }
}

async function full() {
  for (const [width, height, mode] of [[390,844,"dark"],[768,1024,"light"],[1366,768,"light"],[1920,1080,"dark"]]) {
    await viewport(width, height, width <= 768, mode, true);
    if (width <= 768) {
      await click(".topology-toggle");
      await until(`${$('.topology-toggle')}.getAttribute('aria-expanded') === 'true'`);
      await settled();
    }
    await ready();
    const first = await motionBounds();
    const initial = await rendered();
    assertContained(initial);
    assert.equal(first.active,"#inicio");
    if (width === 1366) {
      const p={x:first.stage[0]+22,y:first.stage[3]-22};
      await call("Input.dispatchMouseEvent",{type:"mouseWheel",...p,deltaX:0,deltaY:370});
      await until("scrollY >= 360");
      await settled();
      sameGeometry(initial,await rendered(),"La rueda giró o amplió el teclado");
    }
    for (const progress of [0,.3,.7,1]) {
      if (progress !== 0 || width === 1366) await scrollPage(progress);
      const frame = progress === 0 && width !== 1366 ? first : await motionBounds();
      const image = progress === 0 && width !== 1366 ? initial : await rendered();
      assertContained(image);
      sameGeometry(initial,image,`${width}×${height} a ${progress*100}%`);
      if (progress === 1) assert.equal(frame.active,"#contacto");
      if (progress === 0) assert.equal(frame.active,"#inicio");
      if (width === 390 || width === 1366) {
        if (progress === 0) await snapshot(`mapa-${width}-inicio`);
        if (progress === 1) await snapshot(`mapa-${width}-final`);
      } else if (progress === .7) await snapshot(`mapa-${width}-scroll`);
    }
    await typography();
    console.log(`${width}×${height}: proyección invariable, contención, controles y legibilidad.`);
  }
  await interactions();
}

async function visual() {
  if (process.argv.includes("--sound")) { await hoverSound(); await firstTouchSound(); }
  else if (process.argv.includes("--touch")) await touchMap();
  else if (process.argv.includes("--footer")) await footer();
  else if (process.argv.includes("--tuning")) await tuning();
  else if (process.argv.includes("--interactions")) await interactions();
  else if (process.argv.includes("--cv")) {
    await viewport(1366, 768, false, "dark", false);
    await cvDownloads();
  }
  else {
    if (!process.argv.includes("--loading")) { await full(); await tuning(); await firstTouchSound(); }
    await loading();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual([...external], [], "La escena o el cursor solicitaron recursos a terceros");
  await call("Page.addScriptToEvaluateOnNewDocument",{source:`(() => {
    const original=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(kind,options) {
      return kind.startsWith('webgl') ? null : original.call(this,kind,options);
    };
  })()`});
  await viewport(1366,768,false,"light",true);
  await ready("failed");
  assert(await ev(`${$(node("proyectos"))}.offsetWidth > 40`),"El fallo WebGL ocultó la navegación alternativa");
  await click(node("proyectos"));
  await until("location.hash === '#proyectos'");
  console.log("Sin WebGL: enlaces alternativos visibles y navegación funcional.");
}

try {
  await Promise.all(["Page.enable", "Runtime.enable", "Log.enable", "Network.enable"].map(method => call(method)));
  await call("Page.bringToFront");
  await call("Storage.clearDataForOrigin", { origin, storageTypes:"cookies,local_storage" });
  if (process.argv.includes("--touch") || process.argv.includes("--sound")) {
    // Sample actual WebGL pixels without waiting for a headless compositor screenshot.
    await call("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(kind, options) {
        return getContext.call(this, kind, kind.startsWith('webgl') ? { ...options, preserveDrawingBuffer: true } : options);
      };
    })()` });
  }
  if (process.argv.includes("--independence")) {
    await independence();
    assert.deepEqual(errors, []);
    assert.deepEqual([...external], [], "La portada solicitó recursos a terceros");
  } else {
    await visual();
  }
} finally {
  socket.close();
  await fetch(`${cdp}/json/close/${target.id}`);
}
