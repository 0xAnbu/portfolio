import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const origin = new URL(process.env.PORTFOLIO_TEST_URL ?? "http://localhost:19327").origin;
const cdp = process.env.CHROMIUM_CDP ?? "http://127.0.0.1:19328";
const output = process.env.PORTFOLIO_SCREENSHOTS;
assert(["localhost", "127.0.0.1"].includes(new URL(origin).hostname), "Usa un servidor de prueba local aislado.");
const target = await (await fetch(`${cdp}/json/new?about:blank`, { method: "PUT" })).json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await once(socket, "open");
const pending = new Map(), errors = [], events = [];
let sequence = 0;
socket.addEventListener("message", ({ data }) => {
  const message = JSON.parse(data);
  if (message.id) {
    const [resolve, reject] = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
  }
  if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.text);
  if (message.method === "Log.entryAdded" && message.params.entry.level === "error") {
    errors.push(message.params.entry.text);
  }
  if (message.method === "Network.requestWillBeSent" &&
      message.params.request.url === `${origin}/api/interactions` && message.params.request.postData) {
    events.push(JSON.parse(message.params.request.postData));
  }
});
function call(method, params = {}) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    pending.set(id, [resolve, reject]);
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function ev(expression) {
  const { result, exceptionDetails } = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
}
async function until(expression) {
  for (let attempt = 0; attempt < 75; attempt++) {
    if (await ev(expression)) return;
    await delay(40);
  }
  throw new Error(`Condición no alcanzada: ${expression}`);
}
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
async function navigate(path, predicate) {
  await call("Page.navigate", { url: `${origin}${path}` });
  await until(`document.readyState === 'complete' && (${predicate})`);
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
    const scene = document.querySelector('.topology-space'), stage = scene.getBoundingClientRect();
    const box = e => {const r=e.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom];};
    const by = selector => box(document.querySelector(selector));
    const relative = ([l,t,r,b]) => [l-stage.x,t-stage.y,r-stage.x,b-stage.y];
    const screen = (element, points) => {
      const {a,b,c,d,e,f} = element.getScreenCTM();
      return points.flatMap(([x,y]) => [a*x+c*y+e-stage.x,b*x+d*y+f-stage.y]);
    };
    const faces = [...scene.querySelectorAll('polygon')];
    const traces = [...scene.querySelectorAll('line')];
    const list = [...scene.querySelectorAll('.topology-node')];
    const platform = faces.flatMap(face => screen(face, [...face.points].map(p => [p.x,p.y])));
    return {platform, inset:list.map(a => a.querySelector('.node-glyph').getBoundingClientRect().top - a.getBoundingClientRect().top), shape:[
      stage.width, stage.height, ...platform,
      ...traces.flatMap(line => screen(line, [[line.x1.baseVal.value,line.y1.baseVal.value],[line.x2.baseVal.value,line.y2.baseVal.value]])),
      ...list.flatMap(node => [node,node.querySelector('.node-glyph'),node.querySelector('.node-label')].flatMap(e => relative(box(e))))
    ], stage:box(scene), painted:[...faces,...traces].map(box), nodes:list.map(box),
      title:by('.topology-header h2'), reset:by('.topology-reset'), info:by('.topology-status'), panel:by('.topology'),
      header:by('.masthead'), footer:by('.site-footer'), viewport:[0,0,innerWidth,innerHeight],
      width:document.documentElement.clientWidth, scrollWidth:document.documentElement.scrollWidth,
      active:scene.querySelector('[aria-current]')?.hash, infoLabel:document.querySelector('.topology-status strong').textContent,
      activeLabel:scene.querySelector('[aria-current] .node-label')?.textContent,
      lit:traces.filter(e=>e.dataset.related==='true').length, scroll:scrollY};
  })()`);
}
const maxDelta = (a,b) => Math.max(...a.map((n,i) => Math.abs(n-b[i])));
function sameGeometry(before, after, reason) {
  assert.equal(after.shape.length, before.shape.length, reason);
  const delta = maxDelta(before.shape,after.shape);
  assert(delta <= .6, `${reason}: diferencia proyectada máxima ${delta.toFixed(2)} px`);
}
async function scrollPage(progress) {
  await ev(`scrollTo({top:(document.documentElement.scrollHeight-innerHeight)*${progress},behavior:'instant'})`);
  await settled();
  assert(await ev(`Math.abs(scrollY-(document.documentElement.scrollHeight-innerHeight)*${progress}) <= 1`));
}
const contained = ([l,t,r,b], [L,T,R,B]) => l >= L-1 && t >= T-1 && r <= R+1 && b <= B+1;
const disjoint = ([l,t,r,b], [L,T,R,B]) => r <= L + 1 || R <= l + 1 || b <= T + 1 || B <= t + 1;
const node = id => `.topology-node[href="#${id}"]`;
const nodeEvents = () => events.filter(event=>event.type === "topology" && event.target === "nodo");
async function motionBounds() {
  const frame = await geometry();
  assert.equal(frame.scrollWidth, frame.width);
  assert(frame.header[3] <= frame.panel[1] + 1 && frame.panel[3] <= frame.footer[1] + 1,
    "La tarjeta invade la cabecera o el pie de página");
  assert(frame.painted.every(box => contained(box, frame.stage)) && frame.nodes.every(box => contained(box, frame.stage)),
    `Proyección fuera del escenario: ${JSON.stringify(frame)}`);
  assert(frame.nodes.every((a, i) => frame.nodes.slice(i+1).every(b => disjoint(a,b))), "Nodos solapados");
  for (const box of [frame.title,frame.reset,frame.info]) {
    assert(contained(box,frame.viewport) && disjoint(box,frame.stage), "Título, restauración o información fuera de su región visible");
  }
  assert.equal(frame.infoLabel,frame.activeLabel);
  const hits = await ev(`(() => {
    const hit = el => {const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));};
    return [...document.querySelectorAll('.topology-header h2, .topology-reset, .topology-status strong')].every(hit) &&
      [...document.querySelectorAll('.topology-node')].every(a => {
        const label=a.querySelector('.node-label'), font=getComputedStyle(label), r=label.getBoundingClientRect();
        return hit(a.querySelector('.node-glyph')) && hit(label) &&
          parseFloat(font.fontSize) >= parseFloat(getComputedStyle(document.documentElement).fontSize) &&
          Math.abs(r.width-label.offsetWidth) <= 1 && Math.abs(r.height-label.offsetHeight) <= 1 &&
          r.height <= parseFloat(font.lineHeight)+parseFloat(font.paddingTop)+parseFloat(font.paddingBottom)+1;
      });
  })()`);
  assert(hits, "Una etiqueta no es legible o un control está tapado.");
  return frame;
}

async function hover({ stage:[left,top,right,bottom] }, x, y) {
  const point = {x:left+(right-left)*x,y:top+(bottom-top)*y};
  await mouse("mouseMoved",point);
  await settled();
  return point;
}

async function typography() {
  const belowMinimum = await ev(`[...document.querySelectorAll('body *')].filter(e => {
    if (!e.getClientRects().length || e.matches('.sr-only, script, style, summary span.sr-only, .skip-link:not(:focus)')) return false;
    return [...e.childNodes].some(n => n.nodeType===3 && n.textContent.trim()) &&
      parseFloat(getComputedStyle(e).fontSize) < parseFloat(getComputedStyle(document.documentElement).fontSize);
  }).map(e=>e.textContent.trim().slice(0,40))`);
  assert.deepEqual(belowMinimum, []);
}

async function interactions() {
  await viewport(1366, 768, false, "dark", false);
  await navigate("/privacidad", `!!${$('.analytics-preference')}`);
  await typography();
  assert.equal(await ev("document.documentElement.dataset.analytics"), "off");
  await moments(".analytics-preference button");
  await click(".analytics-preference button");
  await until("document.documentElement.dataset.analytics === 'on'");
  await navigate("/", `!!${$('.masthead')}`);
  assert.equal(await ev("document.documentElement.dataset.analytics"), "on");
  const neutral = await motionBounds();
  const before = events.filter(event=>event.type === "topology" && event.target !== "restaurar").length;
  for (const [progress,x,y] of [[0,.05,.05],[.7,.95,.05],[1,.95,.95]]) {
    await scrollPage(progress);
    const baseline = await motionBounds();
    const point = await hover(baseline,x,y);
    const changed = await motionBounds();
    assert(maxDelta(baseline.platform,changed.platform) > 8, "Mover el cursor no inclinó la plataforma");
    const to = {x:point.x-35,y:point.y+65};
    await mouse("mousePressed",point,true);
    await mouse("mouseMoved",to,true);
    await mouse("mouseReleased",to);
    await settled();
    sameGeometry(changed,await motionBounds(),"Arrastrar con el botón pulsado inclinó la plataforma");
    await click(".topology-reset");
    await settled();
    const reset = await motionBounds();
    sameGeometry(neutral,reset,`El clic no restauró la geometría al ${progress*100}%`);
    assert.equal(reset.scroll,baseline.scroll);
    assert.equal(reset.active,baseline.active);
  }
  assert.equal(events.filter(event=>event.type === "topology" && event.target !== "restaurar").length,before,
    "El hover o el arrastre generaron un evento de interacción");
  await scrollPage(.3);
  const frame = await motionBounds();
  const selector = `${node("inicio")} .node-glyph`;
  await mouse("mouseMoved",await center(selector));
  await delay(180);
  const lifted = await motionBounds();
  assert(lifted.lit > frame.lit, "El hover no resalta las conexiones");
  const rises = frame.inset.map((value,i)=>value-lifted.inset[i]);
  assert(rises[0] >= 5 && rises.slice(1).every(rise=>Math.abs(rise) < .6),
    `Solo debe elevarse el nodo bajo el puntero: ${rises}`);
  await snapshot("mapa-hover");
  await hover(frame,.03,.5);
  await delay(180);
  assert(maxDelta(frame.inset,(await motionBounds()).inset) < .6, "El nodo no volvió a la plataforma");
  await mouse("mouseMoved",await center(".masthead"));
  await settled();
  sameGeometry(neutral,await motionBounds(),"La plataforma no se centró al salir de la escena");
  await call("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  await mouse("mouseMoved",await center(selector));
  await settled();
  const reduced = await motionBounds();
  sameGeometry(neutral,reduced,"El hover movió el mapa con movimiento reducido");
  assert(reduced.lit > frame.lit, "Se perdió el resaltado con movimiento reducido");
  assert.equal(await ev("location.hash"),"");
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

  await viewport(390, 844, true, "dark", true);
  await call("Emulation.setTouchEmulationEnabled", { enabled:true, maxTouchPoints:5 });
  async function touch(selector, dx = 0, dy = 0) {
    const {x,y} = await center(selector);
    await call("Input.dispatchTouchEvent", { type:"touchStart", touchPoints:[{x,y}] });
    for (const progress of dx || dy ? [.2,.45,.75,1] : []) {
      await call("Input.dispatchTouchEvent", { type:"touchMove", touchPoints:[{x:x+dx*progress,y:y+dy*progress}] });
    }
    await call("Input.dispatchTouchEvent", { type:"touchEnd", touchPoints:[] });
  }
  await touch(".topology-toggle");
  await until(`${$('.topology-toggle')}.getAttribute('aria-expanded') === 'true'`);
  await settled();
  const touchNeutral = await motionBounds();
  await touch(".topology-space",65);
  await settled();
  sameGeometry(touchNeutral,await motionBounds(),"Un gesto horizontal táctil inclinó la plataforma");
  assert.equal(await ev("location.hash"),"");
  await ev("new Promise(resolve => { window.scrollSettled = false; document.addEventListener('scrollend', () => { window.scrollSettled = true; }, { once: true }); resolve(true); })");
  await touch(".topology-space",0,-115);
  await until("scrollY > 50");
  await until("window.scrollSettled === true");
  sameGeometry(touchNeutral,await motionBounds(),"El scroll táctil modificó la vista");
  await touch(node("proyectos"));
  await until("location.hash === '#proyectos'");
  await until(`${$(node('proyectos'))}.getAttribute('aria-current') === 'location'`);
  assert.equal(await ev(`${$('.topology-toggle')}.getAttribute('aria-expanded')`),"false");
  await call("Emulation.setTouchEmulationEnabled", { enabled:false });
  await snapshot("movil-oscuro-proyectos");

  if (process.env.PORTFOLIO_TEST_ADMIN_KEY_FILE) {
    const key = (await readFile(process.env.PORTFOLIO_TEST_ADMIN_KEY_FILE,"utf8")).trim();
    const selected = nodeEvents().at(-1);
    assert(selected, "La selección de nodo no registró un evento");
    await viewport(1366,768,false,"light",true);
    await navigate(`/interactions?q=${encodeURIComponent(key)}`, `location.pathname === '/interactions' && !location.search && !!${$('#visitantes')}`);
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
  console.log("Interfaz: hover, elevación individual, restauración, teclado, scroll táctil, navegación, contenido y privacidad.");
}

try {
  await Promise.all(["Page.enable", "Runtime.enable", "Log.enable", "Network.enable"].map(method => call(method)));
  await call("Storage.clearDataForOrigin", { origin, storageTypes:"cookies,local_storage" });
  for (const [width, height, mode] of [[390,844,"dark"],[768,1024,"light"],[1366,768,"light"],[1920,1080,"dark"]]) {
    await viewport(width, height, width <= 768, mode, width !== 1366);
    if (width <= 768) {
      await click(".topology-toggle");
      await until(`${$('.topology-toggle')}.getAttribute('aria-expanded') === 'true'`);
      await settled();
    }
    const initial = await motionBounds();
    assert.equal(initial.active,"#inicio");
    if (width === 1366) {
      const wheel = await hover(initial,.5,.98);
      const beforeWheel = await motionBounds();
      assert(maxDelta(initial.platform,beforeWheel.platform) > 4);
      await call("Input.dispatchMouseEvent",{type:"mouseWheel",...wheel,deltaX:0,deltaY:370});
      await until("scrollY >= 360");
      await settled();
      sameGeometry(beforeWheel,await motionBounds(),"La rueda movió la escena bajo el cursor y cambió su geometría");
      await mouse("mouseMoved",await center(".masthead"));
      await settled();
      sameGeometry(initial,await motionBounds(),"La vista no volvió a su orientación inicial");
    }
    for (const [sample,progress] of [0,.3,.7,1,0,1,0].entries()) {
      await scrollPage(progress);
      const frame = await motionBounds();
      sameGeometry(initial,frame,`${width}×${height} a ${progress*100}%`);
      if (progress === 1) assert.equal(frame.active,"#contacto");
      if (progress === 0) assert.equal(frame.active,"#inicio");
      if (sample < 4 && (width === 390 || width === 1366)) {
        if (progress === 0) await snapshot(`mapa-${width}-inicio`);
        if (progress === 1) await snapshot(`mapa-${width}-final`);
      } else if (progress === .7) await snapshot(`mapa-${width}-scroll`);
    }
    await typography();
    console.log(`${width}×${height}: proyección invariable, contención, controles y legibilidad.`);
  }
  await interactions();
  assert.deepEqual(errors, []);
} finally {
  socket.close();
  await fetch(`${cdp}/json/close/${target.id}`);
}
