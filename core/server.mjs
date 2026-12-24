import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dispatch } from './actions.mjs';
import { get, readFile, artifactPath } from './store.mjs';

const assets = new Map(
  ['index.html', 'app.js', 'style.css', 'reviews.js', 'reviews.css'].map((name) => [
    '/' + name,
    {
      file: new URL('../web/' + name, import.meta.url),
      type: { js: 'text/javascript', html: 'text/html', css: 'text/css' }[name.split('.')[1]],
    },
  ]),
);

export async function serve({ id = '', review = '', port = 0 } = {}) {
  const token = randomBytes(32).toString('hex');
  if (id) get(id);
  const server = createServer(async (req, res) => {
    const end = (code, data, type = 'application/json') => {
      res.writeHead(code, {
        'Content-Type': type,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store',
        'Content-Security-Policy':
          "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
      });
      res.end(type === 'application/json' ? JSON.stringify(data) : data);
    };
    try {
      const host = '127.0.0.1:' + server.address().port;
      if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host))
        return end(403, { error: 'Wrong origin' });
      const asset = assets.get(req.url === '/' ? '/index.html' : req.url);
      if (req.method === 'GET' && asset) return end(200, readFileSync(asset.file), asset.type);
      if (req.url !== '/api' || req.method !== 'POST') return end(404, { error: 'Unknown route' });
      if (
        req.headers.authorization !== 'Bearer ' + token ||
        req.headers['content-type'] !== 'application/json'
      )
        return end(403, { error: 'Open the private dashboard link from rws' });
      const parts = [];
      let bytes = 0;
      for await (const part of req) {
        if ((bytes += part.length) > 2_000_000) return end(413, { error: 'Request exceeds 2 MB' });
        parts.push(part);
      }
      const input = JSON.parse(Buffer.concat(parts).toString());
      if (input.action === 'artifact.download') {
        const file = artifactPath(get(input.id), input.data.id);
        res.setHeader('Content-Disposition', 'attachment');
        return end(200, readFile(file), 'application/octet-stream');
      }
      return end(200, dispatch(input));
    } catch (e) {
      end(400, { error: e.message });
    }
  });
  await new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', ok);
  });
  const url =
    'http://127.0.0.1:' + server.address().port + '/#' + new URLSearchParams({ token, id, review });
  return { server, url };
}
