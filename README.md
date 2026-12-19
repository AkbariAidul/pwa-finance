# Sakoo

PWA keuangan pribadi berbahasa Indonesia. Catat pemasukan dan pengeluaran lewat form manual, teks bebas, suara, atau foto struk. AI (Groq) hanya mengusulkan hasil parse; semua draft wajib dikonfirmasi dan bisa diedit dulu sebelum disimpan.

Data utama tersimpan di Google Sheets milikmu. Foto struk diarsipkan ke Google Drive di folder `pwa-finance/struk/YYYY-MM/` (nama folder root bisa diganti lewat `DRIVE_FOLDER_NAME`), dan rincian item struk disimpan di sheet `Item`.

## Fitur

- Satu tab input teks dan suara (Web Speech API, `id-ID`, bahasa Indonesia; tetap bisa mengetik kalau browser tidak mendukung suara).
- Input foto struk: gambar dikompres di browser ke JPEG, dikirim ke AI untuk dibaca, lalu diunggah ke Drive hanya saat transaksi disimpan.
- Input manual lengkap dengan kategori, tanggal, catatan, dan merchant.
- Draft AI selalu melalui tahap konfirmasi: edit nominal, tipe, kategori, tanggal, merchant, catatan, dan item struk. Ada peringatan kalau total item tidak cocok dengan nominal.
- Ringkasan bulanan (saldo, pemasukan, pengeluaran) dan pola pengeluaran per kategori.
- Riwayat dengan cari, filter tipe, edit, dan hapus. Hapus berarti mengosongkan baris di Sheets, menghapus item terkait, dan memindahkan foto struk ke trash Drive.
- Auth PIN (hash scrypt di server) plus passkey/WebAuthn (Face ID, sidik jari, Windows Hello). Sesi disimpan di cookie HttpOnly yang ditandatangani HMAC.
- Bisa dipasang sebagai aplikasi (installable PWA) dengan ikon dan manifest sendiri.

## Arsitektur singkat

- Frontend: Vite 8, React 19, TypeScript. Satu halaman dengan tab Catat, Riwayat, Atur.
- Backend: Hono yang berjalan di Node (`server/dev.ts`) atau sebagai Vercel Function (`api/index.ts` lewat `@hono/node-server`).
- Penyimpanan: Google Sheets API v4 (data) dan Google Drive API v3 (foto struk) memakai OAuth refresh token milikmu sendiri.
- AI: Groq API, endpoint OpenAI-compatible `https://api.groq.com/openai/v1/chat/completions`.

```
api/index.ts               Entry Vercel Function
server/app.ts              Rute API, auth middleware, orkestrasi
server/google.ts           Store Google Sheets + Drive
server/validate.ts         Normalisasi input, validasi gambar, draft
server/ai.ts               Prompt dan pemanggilan Groq
server/auth.ts             PIN scrypt, token sesi, challenge, rate limit
server/*.test.ts           Unit/integration test (in-memory store)
scripts/hash-pin.ts        Pembuat PIN_HASH
scripts/google-auth.mjs    Helper OAuth sekali jalan untuk refresh token
src/                       Frontend React + PWA
```

## Prasyarat

- Node.js 20 atau lebih baru (disarankan versi LTS terbaru).
- Akun Google pemilik spreadsheet dan Drive.
- API key Groq dari [Groq Console](https://console.groq.com/keys) beserta nama model yang tersedia di akunmu.
- Akun Vercel untuk deploy.

## 1. Siapkan Google Cloud dan spreadsheet

1. Buat project baru di [Google Cloud Console](https://console.cloud.google.com/).
2. Aktifkan **Google Sheets API** dan **Google Drive API** di menu *APIs & Services > Library*.
3. Buka *Google Auth Platform > OAuth consent screen* (nama menu bisa berbeda tergantung tampilan console). Pilih tipe **External**, isi nama aplikasi, email dukungan, dan email developer. Tambahkan akun Google pemilik sebagai **test user** kalau status masih *Testing*.
4. Buka *Credentials > Create Credentials > OAuth client ID*. Pilih tipe **Web application**. Tambahkan **Authorized redirect URI**:
   `http://localhost:53682/oauth2callback`
   (Nilai ini hanya dipakai oleh script lokal untuk mengambil refresh token; tidak perlu memakai domain Vercel.)
5. Salin **Client ID** dan **Client secret**.
6. Buat spreadsheet kosong baru di Google Sheets. Salin ID-nya dari URL (`https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit`). URL lengkap juga diterima, server akan mengekstrak ID-nya.
7. Spreadsheet harus berada di akun Google yang sama dengan yang nanti memberi izin OAuth, atau bisa diakses oleh akun tersebut.

Tab dan header (`Transaksi`, `Item`, `Kategori`, `Auth`) dibuat otomatis saat pertama kali dipakai. Jangan mengubah urutan kolom setelah terbentuk; server menolak jalan kalau header tidak cocok. Kategori default diisi otomatis jika sheet `Kategori` masih kosong.

## 2. Siapkan environment

```powershell
npm install
Copy-Item .env.example .env
```

Isi `.env`:

- `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET` dari langkah sebelumnya.
- `SPREADSHEET_ID` dari URL spreadsheet.
- Jalankan `npm run google-auth`, buka URL yang tercetak di terminal, setujui akses, lalu salin refresh token ke `GOOGLE_REFRESH_TOKEN`.
- Jalankan `npm run hash-pin -- 123456` (ganti `123456` dengan PIN 6–12 digit pilihanmu), lalu salin hasilnya ke `PIN_HASH`.
- Buat `SESSION_SECRET` minimal 32 karakter, misalnya:
  `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
- Isi `GROQ_API_KEY` dan `GROQ_MODEL`. `GROQ_VISION_MODEL` opsional; kalau kosong, model vision memakai `GROQ_MODEL`. Di Groq Console, API key dibuat di menu **API Keys**, sedangkan nama model ada di menu **Playground** atau dokumentasi model (`https://console.groq.com/docs/models`). Contoh model saat README ditulis: `openai/gpt-oss-120b` atau `openai/gpt-oss-20b` untuk teks, dan `qwen/qwen3.8-27b` untuk vision (JSON mode + gambar). Cek daftar model yang tersedia di akunmu karena ketersediaan model bisa berubah.
- `APP_ORIGIN` untuk lokal: `http://localhost:5173`; untuk produksi Vercel: `https://sakoo.vercel.app`.

Daftar lengkap environment:

| Variabel | Wajib | Keterangan |
| --- | --- | --- |
| `SESSION_SECRET` | Ya | Minimal 32 karakter. Dipakai untuk menandatangani cookie sesi dan challenge WebAuthn. |
| `PIN_HASH` | Ya | Hasil `npm run hash-pin -- <PIN>`. |
| `GROQ_API_KEY` | Ya | API key Groq. Hanya dipakai di server. |
| `GROQ_MODEL` | Ya | Model Groq untuk teks dan fallback vision. |
| `GOOGLE_CLIENT_ID` | Ya | OAuth client ID tipe Web application. |
| `GOOGLE_CLIENT_SECRET` | Ya | OAuth client secret. |
| `GOOGLE_REFRESH_TOKEN` | Ya | Refresh token dari `npm run google-auth`. |
| `SPREADSHEET_ID` | Ya | ID atau URL spreadsheet. |
| `APP_ORIGIN` | Opsional (disarankan) | Origin publik tanpa slash akhir. Produksi: `https://sakoo.vercel.app`. Local dev: `http://localhost:5173`. Dipakai untuk WebAuthn RP ID/origin dan flag `Secure` cookie. Kalau kosong, origin diambil dari URL request. |
| `GROQ_VISION_MODEL` | Opsional | Model vision Groq khusus foto struk. Default memakai `GROQ_MODEL`. |
| `DRIVE_FOLDER_NAME` | Opsional | Nama folder root di Drive. Default `pwa-finance`. |
| `GOOGLE_REDIRECT_URI` | Opsional | Hanya untuk script `google-auth`; default `http://localhost:53682/oauth2callback`. |

Catatan OAuth: kalau status aplikasi masih **Testing**, Google biasanya membuat refresh token kedaluwarsa setelah 7 hari untuk scope sensitif. Kamu bisa mempublikasikan aplikasi ke status *In production* (untuk pemakaian pribadi, abaikan peringatan "Google hasn't verified this app" saat consent) atau menjalankan ulang `npm run google-auth` saat token kedaluwarsa. Kalau muncul `403: access_denied`, pastikan akun Google yang dipakai sudah terdaftar di **Test users** pada project yang sama (atau status sudah *In production*).

## 3. Jalankan lokal

Butuh dua terminal:

```powershell
npm run dev:api   # API Hono di http://localhost:8787
npm run dev       # Vite di http://localhost:5173, proxy /api ke 8787
```

Buka `http://localhost:5173`, masuk dengan PIN, lalu coba input teks, suara, foto struk, atau manual. Selama mode ini, transaksi sungguhan akan ditulis ke spreadsheet dan Drive yang terhubung di `.env`.

Perintah lain:

```powershell
npm run typecheck   # cek TypeScript
npm test            # test server dengan store in-memory, tidak memanggil Google/Groq
npm run build       # build produksi + service worker PWA ke dist/
```

## 4. Deploy ke Vercel

1. Push project ke repositori Git, lalu impor di Vercel. Framework terdeteksi sebagai Vite; `vercel.json` sudah mengatur build (`npm run build`), output `dist`, function `api/index.ts` dengan `maxDuration: 60`, dan rewrite `/api/(.*)` ke `/api`.
2. Tambahkan semua environment wajib di Project Settings > Environment Variables, termasuk `APP_ORIGIN=https://sakoo.vercel.app` (tanpa slash akhir).
3. Deploy. Kunjungi URL publik, masuk dengan PIN yang sama, lalu daftarkan passkey dari menu **Atur** di perangkat yang dipakai.
4. Kalau memakai domain kustom, ubah `APP_ORIGIN` ke origin baru lalu redeploy. Passkey terikat ke domain (RP ID), jadi passkey yang didaftarkan di `localhost` atau domain lama tidak berlaku di domain baru dan perlu didaftarkan ulang.

## Keamanan dan perilaku data

- API key Groq dan kredensial Google hanya ada di environment server. Frontend tidak pernah menerima nilai tersebut.
- Semua rute privat dilindungi cookie sesi yang ditandatangani. Login PIN dan passkey dibatasi rate limit per IP.
- PIN disimpan sebagai hash scrypt bergaram; PIN asli tidak disimpan di mana pun.
- Semua penulisan ke Sheets memakai `valueInputOption: 'RAW'` untuk mencegah injeksi formula.
- Foto struk baru diunggah ke Drive setelah kamu menekan simpan, bukan saat parsing. Kalau penulisan ke Sheets gagal, file yang sudah terunggah dipindahkan ke trash.
- Hapus transaksi mengosongkan baris di sheet (bukan menghapus baris secara fisik, untuk menghindari pergeseran indeks) dan menghapus baris item terkait.
- Mode ini online-only. Tidak ada antrean tulis offline; PWA hanya menyimpan shell aplikasi untuk loading cepat.

## Batasan saat ini

- Satu pengguna per deployment (satu PIN, satu spreadsheet).
- Edit transaksi di Riwayat hanya untuk field inti (tipe, nominal, kategori, tanggal, merchant, catatan). Rincian item struk ditampilkan tetapi belum bisa diedit setelah tersimpan.
- Input suara memakai Web Speech API browser; dukungan dan kualitasnya berbeda antar browser dan umumnya butuh koneksi internet.
- Hasil parsing struk dan teks bergantung pada kualitas foto dan model Groq yang dipilih. Selalu cek draft sebelum menyimpan.
- Belum ada anggaran, transaksi berulang, ekspor laporan, atau multi-mata uang.
