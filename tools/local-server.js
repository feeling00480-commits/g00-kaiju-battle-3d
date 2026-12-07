const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const PORT = 8080;
const ROOT = path.resolve(__dirname, '..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3':  'audio/mpeg',
  '.m4a':  'audio/mp4',
  '.json': 'application/json; charset=utf-8',
  '.hdr':  'application/octet-stream',
  '.glb':  'model/gltf-binary'
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const filePath = path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-cache'
  });
  fs.createReadStream(filePath).pipe(res);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log('Server already running on http://127.0.0.1:' + PORT + '/index.html');
    exec('start "" "http://127.0.0.1:' + PORT + '/index.html"');
  } else {
    console.error(err);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  const url = 'http://127.0.0.1:' + PORT + '/index.html';
  console.log('===============================================');
  console.log('  G -0.0 Kaiju Battle 3D Local HTTP Server');
  console.log('  URL: ' + url);
  console.log('  Keep this window open while playing!');
  console.log('===============================================');
  exec('start "" "' + url + '"');
});
