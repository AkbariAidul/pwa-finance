import http from 'node:http';
import { randomBytes } from 'node:crypto';

const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim() || 'http://localhost:53682/oauth2callback';
const scopes = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file'
];

if (!clientId || !clientSecret) {
  console.error('Isi GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET di .env terlebih dahulu.');
  process.exit(1);
}

const state = randomBytes(16).toString('hex');
const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
authUrl.searchParams.set('client_id', clientId);
authUrl.searchParams.set('redirect_uri', redirectUri);
authUrl.searchParams.set('response_type', 'code');
authUrl.searchParams.set('scope', scopes.join(' '));
authUrl.searchParams.set('access_type', 'offline');
authUrl.searchParams.set('prompt', 'consent');
authUrl.searchParams.set('state', state);

const port = Number(new URL(redirectUri).port || 53682);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', redirectUri);
  if (url.pathname !== new URL(redirectUri).pathname) {
    res.writeHead(404).end('Not found');
    return;
  }
  if (url.searchParams.get('state') !== state) {
    res.writeHead(400).end('State tidak cocok. Ulangi npm run google-auth.');
    return;
  }
  const error = url.searchParams.get('error');
  const code = url.searchParams.get('code');
  if (error || !code) {
    res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<h3>Otorisasi gagal: ${error || 'tanpa code'}</h3>`);
    console.error('Otorisasi gagal:', error || 'tanpa code');
    server.close();
    return;
  }
  try {
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      })
    });
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData.refresh_token) {
      throw new Error(tokenData.error_description || tokenData.error || 'refresh_token tidak dikembalikan');
    }
    console.log('\nGOOGLE_REFRESH_TOKEN:');
    console.log(tokenData.refresh_token);
    console.log('\nSalin ke env Vercel dan .env lokal. Jangan bagikan token ini.');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<h3>Berhasil. Refresh token sudah dicetak di terminal. Tutup tab ini.</h3>');
  } catch (error) {
    console.error('Gagal menukar code:', error instanceof Error ? error.message : error);
    res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<h3>Gagal menukar code. Lihat terminal.</h3>');
  } finally {
    server.close();
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log('Buka URL ini di browser lalu izinkan akses Google:');
  console.log(authUrl.toString());
  console.log(`\nRedirect URI yang harus terdaftar di OAuth client: ${redirectUri}`);
});
