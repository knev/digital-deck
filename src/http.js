// The HTTP plumbing: an app is a set of files the browser may fetch and a set of routes.
// Bad input a person can correct is answered with 400.
import http from 'node:http';
import { createReadStream, readFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { ValidationError } from './validation.js';

const MAX_BODY_BYTES = 64 * 1024;
// What a page is made of, by the ending of its file name.
const TYPES = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml', webmanifest: 'application/manifest+json',
};

// A file to send, as the type it is, read from the disk when it is sent: what a route
// answers with when it is a file and not JSON (a picture): [200, new FileBody(path, type)].
export class FileBody {
  constructor(path, type) { this.path = path; this.type = type; }
}

// A file of the app itself (a page, its script, its style), as it was when the app
// started: what it held then, and the type it is. See `asset`.
export class HeldBody {
  constructor(bytes, type) { this.bytes = bytes; this.type = type; }
}

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// A file of the app that the browser may fetch: `relative` is its path seen from the
// module at `base` (an import.meta.url). It is read here, once, which is when the app
// starts, and served as it was then for as long as the app runs. So a page is of the
// app that answers it: the code of the server is what it was when the app started, and
// a page that was read from the disk when it is asked for could be newer than that code,
// and ask it for what it does not know yet. What is changed of the app is there, pages
// and all, once the app is started anew. (A file that is not there is missed at once.)
export function asset(relative, base) {
  const ending = relative.split('.').pop();
  if (!Object.hasOwn(TYPES, ending)) throw new Error(`${relative} cannot be served: the type of a .${ending} file is not known`);
  return new HeldBody(readFileSync(fileURLToPath(new URL(relative, base))), TYPES[ending]);
}

// `maxBytes` is the largest body taken.
export async function readJson(req, maxBytes = MAX_BODY_BYTES) {
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'Send JSON');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new HttpError(413, 'Request body too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Request body is not valid JSON');
  }
}

// `statics` maps an address to the file it serves (see asset). `routes` maps "METHOD /path"
// to a handler (req, url, parts) that returns [status, body], or [status, body, headers]
// when it has headers to send along: the body is sent as JSON, or as the file it is
// (see HeldBody, a file of the app, and FileBody, a file that is read when it is sent). A part of a path that is written with a colon (/:deck/api/deck) stands
// for whatever is there, and the handler is given it under that name, in `parts`. A route
// that is written out comes before one with such a part.
//
// What goes wrong is answered in JSON, which is what a page's script reads. `notFound`,
// where there is one, is the page for a person who went to an address at which there is
// nothing: a browser says that it is a page it wants, and is given that one.
export function createHttpServer({ statics, routes, notFound = null }) {
  const varying = (route) => route.parts.filter((part) => part.startsWith(':')).length;
  const table = Object.entries(routes).map(([key, handler]) => {
    const [method, path] = key.split(' ');
    return { method, parts: path.split('/'), handler };
  }).sort((a, b) => varying(a) - varying(b));

  // What the parts of an address are to a route: each part that varies, by its name. Null
  // when the route is not one of that address.
  function fit(route, given) {
    if (route.parts.length !== given.length) return null;
    const named = {};
    for (const [at, part] of route.parts.entries()) {
      if (!part.startsWith(':')) {
        if (part !== given[at]) return null;
      } else {
        // (Nothing stands for nothing; and what is no text, as an address writes it, is no part.)
        if (given[at] === '') return null;
        try {
          named[part.slice(1)] = decodeURIComponent(given[at]);
        } catch (error) {
          if (!(error instanceof URIError)) throw error;
          return null;
        }
      }
    }
    return named;
  }

  function match(method, pathname) {
    const given = pathname.split('/');
    const sameAddress = table.map((route) => ({ route, parts: fit(route, given) })).filter((found) => found.parts !== null);
    const found = sameAddress.find(({ route }) => route.method === method);
    if (found) return (req, url) => found.route.handler(req, url, found.parts);
    throw new HttpError(sameAddress.length > 0 ? 405 : 404, sameAddress.length > 0 ? 'Method not allowed' : 'Not found');
  }

  async function answer(res, [status, body, headers = {}]) {
    if (body instanceof HeldBody) {
      res.writeHead(status, { 'content-type': body.type, 'content-length': body.bytes.length, 'cache-control': 'no-cache', ...headers }).end(body.bytes);
      return;
    }
    if (!(body instanceof FileBody)) {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers }).end(JSON.stringify(body));
      return;
    }
    const { size } = await stat(body.path);
    res.writeHead(status, { 'content-type': body.type, 'content-length': size, 'cache-control': 'no-cache', ...headers });
    await pipeline(createReadStream(body.path), res);
  }

  async function respond(req, res) {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && Object.hasOwn(statics, url.pathname)) await answer(res, [200, statics[url.pathname]]);
    else await answer(res, await match(req.method, url.pathname)(req, url));
  }

  return http.createServer((req, res) => {
    respond(req, res).catch((error) => {
      // Once a file is on its way nothing else can be answered: what is left of it is cut
      // off. A browser that went away in the middle (it had seen enough) is no fault.
      if (res.headersSent) {
        if (error.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error(error);
        res.destroy();
        return;
      }
      const status = error instanceof HttpError ? error.status : error instanceof ValidationError ? 400 : 500;
      if (status === 500) console.error(error);
      if (status === 404 && notFound !== null && req.method === 'GET' && /\btext\/html\b/.test(req.headers.accept ?? '')) {
        answer(res, [404, notFound]).catch((failed) => {
          console.error(failed);
          res.destroy();
        });
        return;
      }
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
        .end(JSON.stringify({ error: status === 500 ? 'Internal error' : error.message }));
    });
  });
}
