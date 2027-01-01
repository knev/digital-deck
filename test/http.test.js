import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHttpServer, FileBody, HttpError, readJson, asset } from '../src/http.js';
import { invalid } from '../src/validation.js';

async function serving(routes, work) {
  const server = createHttpServer({ statics: { '/page': asset('./http.test.js', import.meta.url) }, routes });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await work(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test('a route is found by method and path, and is given what was sent as JSON', async () => {
  const routes = {
    'GET /api/things': () => [200, ['all']],
    'PUT /api/things': async (req) => [200, { got: await readJson(req) }],
  };
  await serving(routes, async (base) => {
    assert.deepEqual(await (await fetch(`${base}/api/things`)).json(), ['all']);
    const put = await fetch(`${base}/api/things`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{"a":1}' });
    assert.deepEqual([put.status, await put.json()], [200, { got: { a: 1 } }]);
  });
});

test('an unknown path answers 404, and a known path with another method 405', async () => {
  await serving({ 'GET /api/things': () => [200, {}] }, async (base) => {
    assert.equal((await fetch(`${base}/api/nope`)).status, 404);
    assert.equal((await fetch(`${base}/api/things`, { method: 'DELETE' })).status, 405);
  });
});

test('errors a person can correct answer 400 with their message; a thrown HttpError its own status', async (t) => {
  t.mock.method(console, 'error', () => {});
  const routes = {
    'GET /bad': () => invalid('name is required'),
    'GET /gone': () => { throw new HttpError(409, 'already there'); },
    'GET /broken': () => { throw new Error('secret detail'); },
  };
  await serving(routes, async (base) => {
    const bad = await fetch(`${base}/bad`);
    assert.deepEqual([bad.status, await bad.json()], [400, { error: 'name is required' }]);
    assert.equal((await fetch(`${base}/gone`)).status, 409);
    const broken = await fetch(`${base}/broken`);
    assert.deepEqual([broken.status, await broken.json()], [500, { error: 'Internal error' }]);
  });
});

test('what is sent has to be JSON, and not more than a route takes', async () => {
  await serving({ 'PUT /api/things': async (req) => [200, await readJson(req, 10)] }, async (base) => {
    const put = (headers, body) => fetch(`${base}/api/things`, { method: 'PUT', headers, body });
    assert.equal((await put({ 'content-type': 'text/plain' }, '{}')).status, 415);
    assert.equal((await put({ 'content-type': 'application/json' }, '{"a":')).status, 400);
    assert.equal((await put({ 'content-type': 'application/json' }, '{"a":"much too long"}')).status, 413);
  });
});

test('a static address serves its file with its type', async () => {
  await serving({}, async (base) => {
    const page = await fetch(`${base}/page`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /javascript/);
    assert.match(await page.text(), /a static address serves its file/);
  });
});

test('a route can answer with a file, which is sent as the type it is given', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'deck-http-')), 'picture.bin');
  writeFileSync(file, Buffer.from([1, 2, 3, 4, 5]));
  await serving({ 'GET /file': () => [200, new FileBody(file, 'image/png')] }, async (base) => {
    const got = await fetch(`${base}/file`);
    assert.deepEqual([got.status, got.headers.get('content-type'), got.headers.get('content-length')], [200, 'image/png', '5']);
    assert.deepEqual([...new Uint8Array(await got.arrayBuffer())], [1, 2, 3, 4, 5]);
  });
});

test('a browser that goes away while a file is being sent does not stop the server', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  // (Large enough that the server is still sending when the browser hangs up; not left lying about afterwards.)
  const file = join(mkdtempSync(join(tmpdir(), 'deck-http-')), 'large.bin');
  writeFileSync(file, Buffer.alloc(64 * 1024 * 1024));
  t.after(() => rmSync(file));
  await serving({ 'GET /file': () => [200, new FileBody(file, 'image/png')] }, async (base) => {
    // Takes the first piece of the file, then hangs up.
    await new Promise((resolve, reject) => {
      const request = httpGet(`${base}/file`, (response) => {
        response.once('data', () => { request.destroy(); resolve(); });
      });
      request.on('error', reject);
    });
    // The server notices only at its next piece: by then it has to be standing still.
    await new Promise((resolve) => { setTimeout(resolve, 200); });
    assert.equal((await fetch(`${base}/page`)).status, 200);
    assert.equal(logged.mock.callCount(), 0);
  });
});

test('a file whose kind is not known cannot be a static address', () => {
  assert.throws(() => asset('./notes.txt', import.meta.url), /notes\.txt/);
});

// ---- Addresses with a part that varies, and answers that lead elsewhere ----

test('a part of a route written with a colon stands for whatever is there, and the handler is given it by that name', async () => {
  const routes = {
    'GET /:deck/api/thing': (req, url, { deck }) => [200, { deck }],
    'GET /:deck/': (req, url, { deck }) => [200, { page: deck }],
    'PUT /:deck/things/:thing': (req, url, parts) => [200, parts],
  };
  await serving(routes, async (base) => {
    assert.deepEqual(await (await fetch(`${base}/personal/api/thing`)).json(), { deck: 'personal' });
    assert.deepEqual(await (await fetch(`${base}/work/`)).json(), { page: 'work' });
    assert.deepEqual(await (await fetch(`${base}/a%20b/things/7`, { method: 'PUT' })).json(), { deck: 'a b', thing: '7' });
    // Nothing stands for nothing, and a part is one part.
    assert.equal((await fetch(`${base}//api/thing`)).status, 404);
    assert.equal((await fetch(`${base}/personal/more/api/thing`)).status, 404);
    assert.equal((await fetch(`${base}/personal/api/thing`, { method: 'DELETE' })).status, 405);
  });
});

test('a route that is written out comes before one with a part that varies', async () => {
  const routes = {
    'GET /:deck/api/thing': () => [200, 'of a deck'],
    'GET /api/thing': () => [200, 'of the app'],
    'GET /:deck': (req, url, { deck }) => [200, `the deck ${deck}`],
  };
  await serving(routes, async (base) => {
    assert.equal(await (await fetch(`${base}/api/thing`)).json(), 'of the app');
    assert.equal(await (await fetch(`${base}/personal`)).json(), 'the deck personal');
    // A static address is the file it serves, whatever a route would make of it.
    assert.match((await fetch(`${base}/page`)).headers.get('content-type'), /javascript/);
  });
});

test('an answer can come with headers, such as where to go instead', async () => {
  await serving({ 'GET /:deck': (req, url, { deck }) => [308, {}, { location: `/${deck}/` }] }, async (base) => {
    const answer = await fetch(`${base}/personal`, { redirect: 'manual' });
    assert.deepEqual([answer.status, answer.headers.get('location')], [308, '/personal/']);
  });
});

// ---- A page that is not there ----

test('who asks for a page that is not there is shown the page that says so; a script is told in JSON, as before', async () => {
  const routes = { 'GET /api/thing': () => [200, {}], 'GET /gone': () => { throw new HttpError(404, 'There is no such thing'); }, 'GET /refused': () => invalid('not like this') };
  const server = createHttpServer({ statics: {}, routes, notFound: asset('./http.test.js', import.meta.url) });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  // As a browser asks when a person goes to an address, and as a script does.
  const asPerson = { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' };
  const got = async (path, options = {}) => {
    const answer = await fetch(base + path, options);
    return [answer.status, answer.headers.get('content-type').split(';')[0], (await answer.text()).slice(0, 30)];
  };
  try {
    for (const path of ['/nowhere', '/nowhere/at/all', '/gone']) {
      assert.deepEqual(await got(path, { headers: asPerson }), [404, 'text/javascript', "import { test } from 'node:tes"], path);
    }
    assert.deepEqual(await got('/nowhere'), [404, 'application/json', '{"error":"Not found"}']);
    assert.deepEqual(await got('/gone'), [404, 'application/json', '{"error":"There is no such thi']);
    // Only what is not there, and only when it is asked for to be looked at.
    assert.deepEqual(await got('/nowhere', { method: 'POST', headers: asPerson }), [404, 'application/json', '{"error":"Not found"}']);
    assert.deepEqual(await got('/api/thing', { method: 'DELETE', headers: asPerson }), [405, 'application/json', '{"error":"Method not allowed"}']);
    assert.deepEqual(await got('/refused', { headers: asPerson }), [400, 'application/json', '{"error":"not like this"}']);
    assert.deepEqual(await got('/api/thing', { headers: asPerson }), [200, 'application/json', '{}']);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test('where there is no page for it, what is not there is told in JSON to everyone', async () => {
  await serving({}, async (base) => {
    const answer = await fetch(`${base}/nowhere`, { headers: { accept: 'text/html' } });
    assert.deepEqual([answer.status, await answer.json()], [404, { error: 'Not found' }]);
  });
});

test('a file of the app is served as it was when the app started: what is changed of it on the disk since is served when the app is started anew, with the code that goes with it', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'deck-http-'));
  const file = join(folder, 'page.js');
  writeFileSync(file, 'the page as it was when the app started');
  const server = createHttpServer({ statics: { '/page.js': asset('./page.js', pathToFileURL(file)) }, routes: {} });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const at = `http://127.0.0.1:${server.address().port}/page.js`;
  try {
    const first = await fetch(at);
    assert.deepEqual([first.status, first.headers.get('content-type'), first.headers.get('cache-control'), await first.text()], [200, 'text/javascript; charset=utf-8', 'no-cache', 'the page as it was when the app started']);
    // The file is another on the disk, and then gone: the app that runs serves what it started with.
    writeFileSync(file, 'the page as it was changed since, which is longer');
    assert.equal(await (await fetch(at)).text(), 'the page as it was when the app started');
    rmSync(file);
    const still = await fetch(at);
    assert.deepEqual([still.status, still.headers.get('content-length'), await still.text()], [200, '39', 'the page as it was when the app started']);
  } finally {
    server.closeAllConnections();
    server.close();
  }
  // A file of the app that is not there is missed when the app starts, not when somebody asks for it.
  assert.throws(() => asset('./page.js', pathToFileURL(file)), (error) => error.code === 'ENOENT');
});
