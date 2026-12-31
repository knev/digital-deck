import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
