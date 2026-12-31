// A practice copy that runs on this computer or in Termux. Nothing goes online.
// npm run try            only this device can open it
// npm run try -- wifi    phones on the same Wi-Fi can open it too
// Everything in it is pretend, and it's all gone when you stop it.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../dist/src/worker.js';
import { createFamily } from '../dist/test/shared/family.js';

const WEB = fileURLToPath(new URL('../web', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };
const wifi = process.argv.includes('wifi');
const port = Number(process.env.PORT) || 8080;
const { env } = await createFamily();

async function page(pathname) {
  const file = normalize(join(WEB, pathname === '/' ? 'index.html' : decodeURIComponent(pathname)));
  if (!file.startsWith(WEB + sep) || !TYPES[extname(file)]) return null;
  return readFile(file).then((body) => ({ body, type: TYPES[extname(file)] }), () => null);
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
    const found = req.method === 'GET' ? await page(url.pathname) : null;
    if (found) return res.writeHead(200, { 'content-type': found.type, 'cache-control': 'no-store' }).end(found.body);

    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks);
    const reply = await worker.fetch(new Request(url, { method: req.method, headers: req.headers, body }), env);
    const headers = Object.fromEntries(reply.headers);
    // The real site is https. Home Wi-Fi isn't, and phones drop a Secure cookie there.
    if (headers['set-cookie']) headers['set-cookie'] = headers['set-cookie'].replace('; Secure', '');
    res.writeHead(reply.status, headers).end(Buffer.from(await reply.arrayBuffer()));
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
}).listen(port, wifi ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`\nPractice site is on. Stop it with Ctrl+C.\n\n  This device:  http://localhost:${port}`);
  if (wifi) {
    const all = Object.entries(networkInterfaces())
      .flatMap(([name, nets]) => nets.map((net) => ({ name, ...net })))
      .filter((net) => net.family === 'IPv4' && !net.internal);
    // Wi-Fi and hotspot by name, or an address only home networks use. Never a VPN or mobile data.
    const home = all.filter((net) => !/^(tun|tailscale|wg|ppp|rmnet|ccmni|v4-)/.test(net.name)
      && (/^(wlan|swlan|ap|softap)/.test(net.name) || /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(net.address)));
    for (const net of home) console.log(`  Same Wi-Fi:   http://${net.address}:${port}`);
    if (!home.length) {
      console.log('  Same Wi-Fi:   no Wi-Fi or hotspot address found.');
      console.log(`  Found:        ${all.map((net) => `${net.name} ${net.address}`).join(', ') || 'nothing at all'}`);
    }
  }
  console.log('\n  PINs: admin 1234, kid1 1111, kid2 2222, kid3 3333\n');
});
