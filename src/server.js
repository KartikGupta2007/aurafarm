import { createServer } from 'node:http';

// The page may not load or send anything: no fetch, no images from the web, no fonts.
// Links to X and LinkedIn still work because they are navigations, not requests from the page.
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; base-uri 'none'; form-action 'none'";

// Serves one HTML page on 127.0.0.1 only. The Host check stops a DNS-rebinding website
// from reading your stats through the browser.
export function serve(html) {
  return new Promise((resolve, reject) => {
    let allowedHosts = [];
    const server = createServer((req, res) => {
      if (!allowedHosts.includes(req.headers.host)) {
        res.writeHead(403).end();
        return;
      }
      if (req.method !== 'GET' || req.url !== '/') {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'content-security-policy': CSP,
        'x-content-type-options': 'nosniff',
      });
      res.end(html);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      allowedHosts = [`127.0.0.1:${port}`, `localhost:${port}`];
      resolve({ server, url: `http://127.0.0.1:${port}/` });
    });
  });
}
