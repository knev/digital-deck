// Opens the pages of Digital Deck, which has to be running, in a headless Chrome and reports what went wrong in
// them: a script that threw, an error written to the console, a request that failed.
// The tests do not run the pages' scripts; this does. Nothing is installed: Chrome is
// driven over its own debugging protocol.
//
//   node tools/check-pages.mjs                      the pages of Digital Deck at http://127.0.0.1:3300
//   node tools/check-pages.mjs --shots <folder>     and a picture of each page, into <folder>
//   node tools/check-pages.mjs <url> …              only these pages
//
// It only looks, and clicks what changes nothing: Edit and then Cancel. It never saves.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROMES = [
  process.env.CHROME,
  join(homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);

// The pages of Digital Deck: the page of the decks, and of each deck its own two. On some,
// what to click to see more of the page's script run: a step is a selector to click; one
// that is not there (or hidden) is passed over.
const BASE = 'http://127.0.0.1:3300';
const EDIT_THEN_CANCEL = ['.row-tools .secondary', '.row-tools .link'];
const pagesOf = (decks) => [['/'], ...decks.flatMap(({ name }) => [[`/${name}/`], [`/${name}/settings`, EDIT_THEN_CANCEL]])];

const args = process.argv.slice(2);
const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
const given = args.filter((arg, at) => arg !== '--shots' && args[at - 1] !== '--shots');

// Starts Chrome without a window and gives what is needed to talk to it.
async function startChrome() {
  const path = CHROMES.find((each) => existsSync(each));
  if (!path) throw new Error('No Chrome was found. Set CHROME to the path of its program.');
  const profile = mkdtempSync(join(tmpdir(), 'check-pages-'));
  const chrome = spawn(path, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--disable-extensions', '--window-size=1440,1000', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const address = await new Promise((resolve, reject) => {
    let said = '';
    chrome.stderr.on('data', (chunk) => {
      said += chunk;
      const found = /DevTools listening on (ws:\/\/\S+)/.exec(said);
      if (found) resolve(found[1]);
    });
    chrome.on('exit', () => reject(new Error(`Chrome stopped before it could be talked to:\n${said}`)));
    setTimeout(() => reject(new Error('Chrome did not start within 20 seconds')), 20000);
  });
  const socket = new WebSocket(address);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('Could not connect to Chrome')); });
  let next = 0;
  const waiting = new Map();
  const listeners = new Set();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id !== undefined && waiting.has(message.id)) {
      const { resolve, reject } = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
    } else for (const listener of listeners) listener(message);
  };
  const send = (method, params = {}, sessionId = undefined) => new Promise((resolve, reject) => {
    next += 1;
    waiting.set(next, { resolve, reject });
    socket.send(JSON.stringify({ id: next, method, params, sessionId }));
  });
  const stop = () => { socket.close(); chrome.kill(); setTimeout(() => rmSync(profile, { recursive: true, force: true }), 500); };
  return { send, listeners, stop };
}

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Opens one page, clicks its steps, and gives what went wrong in it.
async function check({ send, listeners }, url, steps = []) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const problems = [];
  const requests = new Map();
  const listener = (message) => {
    if (message.sessionId !== sessionId) return;
    const { method, params } = message;
    if (method === 'Runtime.exceptionThrown') problems.push(`script error: ${params.exceptionDetails.exception?.description?.split('\n')[0] ?? params.exceptionDetails.text}`);
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error') problems.push(`console error: ${params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ')}`);
    if (method === 'Network.requestWillBeSent') requests.set(params.requestId, params.request.url);
    // (A browser asks for a favicon by itself; Digital Deck has none at that address, which is no fault of a page.)
    if (method === 'Network.responseReceived' && params.response.status >= 400 && !params.response.url.endsWith('/favicon.ico')) problems.push(`${params.response.status} for ${params.response.url}`);
    if (method === 'Network.loadingFailed' && !params.canceled) problems.push(`failed to load ${requests.get(params.requestId) ?? '?'}: ${params.errorText}`);
  };
  listeners.add(listener);
  for (const domain of ['Runtime', 'Network', 'Page']) await send(`${domain}.enable`, {}, sessionId);
  await send('Page.navigate', { url }, sessionId);
  await pause(1500);
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId)).result.value;
  for (const selector of steps) {
    // The first that can be seen and used; a click that is not possible is not a problem.
    const clicked = await evaluate(`(() => { const found = [...document.querySelectorAll(${JSON.stringify(selector)})].find((each) => each.offsetParent !== null && !each.disabled); if (found) found.click(); return Boolean(found); })()`);
    if (clicked) await pause(400);
  }
  // What the page itself says went wrong: the red notice of Settings, and what the page of the deck says when there is nothing to show.
  const said = await evaluate("(() => { const said = [document.getElementById('notice'), document.getElementById('message')].find((each) => each && !each.hidden); return said ? said.textContent.trim() : null; })()");
  if (said) problems.push(`the page says: ${said}`);
  if (shots) {
    mkdirSync(shots, { recursive: true });
    // The whole page; or, for one too long for that, what shows in the window.
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }, sessionId)
      .catch(() => send('Page.captureScreenshot', { format: 'png' }, sessionId));
    writeFileSync(join(shots, `${url.replace(/^https?:\/\//, '').replace(/[^\w.-]+/g, '_')}.png`), Buffer.from(data, 'base64'));
  }
  listeners.delete(listener);
  await send('Target.closeTarget', { targetId });
  return problems;
}

// The pages to check: those given, or the pages of Digital Deck, which has to be running.
async function pagesToCheck() {
  if (given.length > 0) return given.map((url) => [url, []]);
  const decks = await fetch(`${BASE}/api/decks`, { signal: AbortSignal.timeout(3000) }).then((answer) => (answer.ok ? answer.json() : null), () => null);
  if (decks === null) throw new Error(`Digital Deck is not running at ${BASE}: start it with npm start, or name the pages to check`);
  return pagesOf(decks.decks).map(([path, steps = []]) => [BASE + path, steps]);
}

const pages = await pagesToCheck();
const chrome = await startChrome();
let wrong = 0;
try {
  for (const [url, steps] of pages) {
    const problems = await check(chrome, url, steps);
    if (problems.length > 0) wrong += 1;
    console.log(`${problems.length === 0 ? 'ok   ' : 'WRONG'} ${url}${steps.length ? `  (clicked: ${steps.join(', ')})` : ''}`);
    for (const problem of problems) console.log(`        ${problem}`);
  }
} finally {
  chrome.stop();
}
console.log(`\n${pages.length} pages checked, ${wrong} with something wrong`);
process.exitCode = wrong === 0 ? 0 : 1;
