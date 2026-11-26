// Capture screenshots over CDP from the managed headless Chrome.
// Usage: node cdp-shots.mjs — reads shots.json from the repo root.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'screenshots');
mkdirSync(outDir, { recursive: true });
const shots = JSON.parse(readFileSync(join(here, 'shots.json'), 'utf8'));

const list = await (await fetch('http://localhost:9223/json/list')).json();
const page = list.find((t) => t.type === 'page') ?? list[0];
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let id = 0;
const pending = new Map();
const events = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  else if (msg.method) events.push(msg);
};
function send(method, params = {}) {
  const mid = ++id;
  ws.send(JSON.stringify({ id: mid, method, params }));
  return new Promise((res) => pending.set(mid, res));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await send('Runtime.enable');
await send('Page.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

for (const shot of shots) {
  const url = `file:///home/hatch/workspace/goals/makefun-entries/best-flight-game-20261126-0057/repo/game/index.html${shot.query}`;
  events.length = 0;
  await send('Page.navigate', { url });
  await sleep(4000);
  const errs = events.filter((e) => e.method === 'Log.entryAdded' && e.params.entry.level === 'error'
    || e.method === 'Runtime.exceptionThrown');
  for (const e of errs) console.log(shot.name, 'PAGE ISSUE:', JSON.stringify(e.params ?? e).slice(0, 400));
  const res = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
  if (res.result?.data) {
    const buf = Buffer.from(res.result.data, 'base64');
    writeFileSync(join(outDir, shot.name), buf);
    console.log(shot.name, buf.length, 'bytes');
  } else {
    console.log(shot.name, 'CAPTURE FAILED:', JSON.stringify(res).slice(0, 300));
  }
}
ws.close();
console.log('done');
