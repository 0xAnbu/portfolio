import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const origin = new URL(process.env.PORTFOLIO_TEST_URL ?? "http://localhost:19327").origin;
const cdp = process.env.CHROMIUM_CDP ?? "http://127.0.0.1:19328";
const output = process.env.PORTFOLIO_SCREENSHOTS;
const diagnostic = process.argv.includes("--diagnose");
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
async function enter() {
  await call("Input.dispatchKeyEvent", { type:"keyDown", key:"Enter", code:"Enter", text:"\r", windowsVirtualKeyCode:13 });
  await call("Input.dispatchKeyEvent", { type:"keyUp", key:"Enter", code:"Enter", windowsVirtualKeyCode:13 });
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
    const stage = document.querySelector('.topology-space'), plane = document.querySelector('.topology-plane');
    const box = (e) => {const r=e.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom].map(n=>Math.round(n*10)/10);};
    return {transform:getComputedStyle(plane).transform, plane:box(plane), stage:box(stage), panel:box(document.querySelector('.topology')),
      header:box(document.querySelector('.masthead')), footer:box(document.querySelector('.site-footer')),
      nodes:[...stage.querySelectorAll('.topology-node')].map(box), label:parseFloat(getComputedStyle(stage.querySelector('.node-label')).fontSize),
      root:parseFloat(getComputedStyle(document.documentElement).fontSize), width:document.documentElement.clientWidth, scrollWidth:document.documentElement.scrollWidth,
      active:document.querySelector('.topology-node[aria-current]')?.hash};
  })()`);
}
const contained = ([l,t,r,b], [L,T,R,B]) => l >= L-1 && t >= T-1 && r <= R+1 && b <= B+1;
const disjoint = ([l,t,r,b], [L,T,R,B]) => r <= L + 1 || R <= l + 1 || b <= T + 1 || B <= t + 1;
const node = id => `.topology-node[href="#${id}"]`;
const dragEvents = () => events.filter(event=>event.type === "topology" && event.target === "arrastre");
async function waitForDrags(count) {
  for (let attempt = 0; attempt < 30 && dragEvents().length < count; attempt++) await delay(20);
  assert.equal(dragEvents().length, count);
}
async function motionBounds() {
  const frame = await geometry();
  assert(contained(frame.plane, frame.stage) && frame.nodes.every(box => contained(box, frame.stage)),
    `Proyección fuera del escenario: ${JSON.stringify(frame)}`);
  assert(frame.nodes.every((a, i) => frame.nodes.slice(i + 1).every(b => disjoint(a,b))), `Controles solapados: ${JSON.stringify(frame.nodes)}`);
  const controls = await ev(`[...document.querySelectorAll('.topology-node')].every(a => {
    const r=a.querySelector('.node-glyph').getBoundingClientRect();
    const label=a.querySelector('.node-label'), font=getComputedStyle(label);
    return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('a') === a &&
      label.getBoundingClientRect().width + 1 >= label.offsetWidth &&
      label.getBoundingClientRect().height <= parseFloat(font.lineHeight)+parseFloat(font.paddingTop)+parseFloat(font.paddingBottom)+1;
  })`);
  assert(controls, "El objetivo táctil no coincide con el nodo o su texto está comprimido.");
  return frame;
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
  const neutral = (await geometry()).transform;
  const stage = await center(".topology-space");
  await mouse("mouseMoved",{ x:stage.x-92, y:stage.y-61 });
  await settled();
  assert.notEqual((await motionBounds()).transform, neutral);
  const before = dragEvents().length;
  for (const sign of [-1, 1]) {
    await mouse("mousePressed", stage, true);
    for (const distance of [12,26,52,98,145]) {
      await mouse("mouseMoved",{ x:stage.x+sign*distance, y:stage.y+sign*distance*.6 },true);
    }
    await settled(); await motionBounds();
    await mouse("mouseReleased",{x:stage.x+sign*145,y:stage.y+sign*87});
  }
  await waitForDrags(before+2);
  assert.equal(await ev("location.hash"), "");
  await click(".topology-reset");
  await settled();
  assert.equal((await motionBounds()).transform, neutral);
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
  const touchBaseline = dragEvents().length;
  await touch(node("perfil"), 98);
  await settled(); await motionBounds();
  await waitForDrags(touchBaseline+1);
  assert.equal(await ev("location.hash"), "");
  await ev("new Promise(resolve => { window.scrollSettled = false; document.addEventListener('scrollend', () => { window.scrollSettled = true; }, { once: true }); resolve(true); })");
  await touch(".topology-space",0,-115);
  await until("scrollY > 50");
  await until("window.scrollSettled === true");
  await motionBounds();
  assert.equal(dragEvents().length-touchBaseline,1);
  await touch(node("proyectos"));
  await until("location.hash === '#proyectos'");
  await until(`${$(node('proyectos'))}.getAttribute('aria-current') === 'location'`);
  assert.equal(await ev(`${$('.topology-toggle')}.getAttribute('aria-expanded')`),"false");
  await call("Emulation.setTouchEmulationEnabled", { enabled:false });
  await snapshot("movil-oscuro-proyectos");

  if (process.env.PORTFOLIO_TEST_ADMIN_KEY_FILE) {
    const key = (await readFile(process.env.PORTFOLIO_TEST_ADMIN_KEY_FILE,"utf8")).trim();
    const drag = dragEvents().at(-1);
    await viewport(1366,768,false,"light",true);
    await navigate(`/interactions?q=${encodeURIComponent(key)}`, `location.pathname === '/interactions' && !location.search && !!${$('#visitantes')}`);
    await typography();
    const checkbox = `input[name="ref"][value="${drag.eventId}"]`;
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
  console.log("Interfaz: arrastre, reinicio de vista, teclado, scroll táctil, navegación, contenido y privacidad.");
}

try {
  await Promise.all(["Page.enable", "Runtime.enable", "Log.enable", "Network.enable"].map(method => call(method)));
  if (!diagnostic) await call("Storage.clearDataForOrigin", { origin, storageTypes:"cookies,local_storage" });
  for (const [width, height, mode] of [[390,844,"dark"],[768,1024,"light"],[1366,768,"dark"],[1920,1080,"light"]]) {
    await viewport(width, height, width <= 768, mode, true);
    const measurements = [];
    for (const progress of [0,.3,.7,1,0,1,0]) {
      await ev(`scrollTo({top:(document.documentElement.scrollHeight-innerHeight)*${progress},behavior:'instant'})`);
      await settled();
      if (width <= 768) { await click(".topology-toggle"); await settled(); }
      const frame = await geometry();
      measurements.push(frame);
      if (!diagnostic) {
        assert.equal(frame.scrollWidth, frame.width);
        assert(frame.header[3] <= frame.panel[1] + 1 && frame.panel[3] <= frame.footer[1] + 1,
          `Mapa fuera del espacio entre cabecera y pie: ${width} a ${progress}`);
        assert(frame.label >= frame.root, `Rótulo por debajo de 1rem: ${width}`);
        await motionBounds();
        if (progress === .7 && (width === 390 || width === 768)) await snapshot(`mapa-${width}-${mode}`);
      }
      if (width <= 768) { await click(".topology-toggle"); await settled(); }
    }
    assert.equal(new Set(measurements.map(frame => frame.transform)).size, 1, `Geometría acumulativa: ${width}`);
    if (diagnostic) console.log(width, JSON.stringify(measurements.slice(0,4).map(({ plane,stage,panel,header,footer,nodes,label,root,active }) => ({plane,stage,panel,header,footer,clipped:nodes.filter(node=>!contained(node,stage)).length,label,root,active}))));
    else {
      await typography();
      assert.equal(measurements[0].active, "#inicio");
      assert.equal(measurements[3].active, "#contacto");
      console.log(`${width}×${height}: límites del mapa, texto y ciclos de scroll correctos.`);
      if (width === 1920) await snapshot(`escritorio-${mode}`);
    }
  }
  if (!diagnostic) {
    await interactions();
    assert.deepEqual(errors, []);
  }
} finally {
  socket.close();
  await fetch(`${cdp}/json/close/${target.id}`);
}
