'use strict';
/**
 * Portal Belajar Kader - Posyandu Mawar 3 Made
 * Zero-dependency server: Node.js built-ins only (http, crypto, node:sqlite).
 * Requires Node >= 22.13.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT) || 3000;
const PUB = path.join(__dirname, 'public');
let DATA = path.join(__dirname, 'data');
const COOKIE = 'kader_token';
const TOKEN_TTL = 7 * 24 * 3600; // seconds
const MAX_BODY = 25 * 1024 * 1024;
// Hosting serverless (mis. Vercel) hanya mengizinkan tulis ke folder sementara.
// Data di sana HILANG saat instance berganti: cukup untuk demo, bukan untuk data nyata.
try {
  fs.mkdirSync(DATA, { recursive: true });
  fs.accessSync(DATA, fs.constants.W_OK);
} catch {
  DATA = path.join(os.tmpdir(), 'posyandu-data');
  fs.mkdirSync(DATA, { recursive: true });
  console.warn('[data] Folder ./data tidak bisa ditulis, memakai', DATA, '(data tidak permanen)');
}

// ---------- Secret ----------
let SECRET = process.env.JWT_SECRET;
if (!SECRET) {
  const f = path.join(DATA, '.secret');
  try { SECRET = fs.readFileSync(f, 'utf8'); } catch {
    SECRET = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(f, SECRET, { mode: 0o600 });
  }
}

// ---------- Database ----------
const db = new DatabaseSync(process.env.DB_FILE || path.join(DATA, 'posyandu.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'kader', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS videos (
  id INTEGER PRIMARY KEY AUTOINCREMENT, badge TEXT NOT NULL, duration TEXT DEFAULT '', title TEXT NOT NULL,
  url TEXT NOT NULL, description TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS video_progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  watched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (user_id, video_id));
CREATE TABLE IF NOT EXISTS saku (
  id INTEGER PRIMARY KEY AUTOINCREMENT, category TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS quiz_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, question TEXT NOT NULL, options TEXT NOT NULL,
  answer INTEGER NOT NULL, explanation TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS quiz_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  score INTEGER NOT NULL, total INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
`);

// ---------- Auth helpers ----------
const b64 = (b) => Buffer.from(b).toString('base64url');
function signToken(payload) {
  const h = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = b64(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL }));
  const s = crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${s}`;
}
function verifyToken(t) {
  try {
    const [h, p, s] = String(t).split('.');
    const exp = crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest();
    const got = Buffer.from(s || '', 'base64url');
    if (got.length !== exp.length || !crypto.timingSafeEqual(got, exp)) return null;
    const data = JSON.parse(Buffer.from(p, 'base64url').toString());
    return data.exp > Date.now() / 1000 ? data : null;
  } catch { return null; }
}
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
function checkPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  const got = crypto.scryptSync(pw, salt, 64);
  const exp = Buffer.from(hash, 'hex');
  return got.length === exp.length && crypto.timingSafeEqual(got, exp);
}
function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function cookieHeader(value, maxAge) {
  return `${COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${process.env.COOKIE_SECURE === '1' ? '; Secure' : ''}`;
}
function currentUser(req) {
  const data = verifyToken(parseCookies(req)[COOKIE]);
  if (!data) return null;
  return db.prepare('SELECT id, name, email, role FROM users WHERE id = ?').get(data.uid) || null;
}

// Simple in-memory login throttle (10 attempts / 15 min / IP)
const attempts = new Map();
function throttled(ip) {
  const now = Date.now();
  const rec = (attempts.get(ip) || []).filter((t) => now - t < 15 * 60 * 1000);
  attempts.set(ip, rec);
  return rec.length >= 10;
}

// ---------- Seed ----------
const DEFAULT_VIDEOS = [
  ['Modul 1', 'Kemenkes RI', 'Posyandu Integrasi Layanan Primer (ILP): Posyandu Masa Kini', 'https://www.youtube.com/watch?v=pCwzUY3NqN0', 'Mengenal transformasi layanan Posyandu ILP untuk seluruh siklus hidup: Ibu Hamil & Nifas, Bayi & Balita, Usia Sekolah & Remaja, Usia Dewasa, hingga Lansia, mulai dari pendaftaran hingga penyuluhan kesehatan.'],
  ['Modul 2', 'Panduan KMS', 'Cara Membaca Grafik KMS Balita & Buku KIA untuk Kader', 'https://www.youtube.com/watch?v=3mGYTNPzA5I', 'Pastikan titik berat badan balita diplot tepat sesuai bulan umurnya. Perhatikan arah garis: Naik (N) bila mengikuti pita warna atau pindah ke pita di atasnya; Tidak Naik (T) bila garis mendatar, menurun, atau memotong pita warna di bawahnya.'],
  ['Modul 3', 'Tutorial Aplikasi', 'Tutorial Penggunaan Aplikasi Sehat Indonesiaku (ASIK) Kader Posyandu', 'https://www.youtube.com/watch?v=-75qUm0CW9A', 'Langkah-langkah login menggunakan nomor WhatsApp kader terdaftar, memilih menu skrining/pencatatan Posyandu, menginput NIK sasaran, dan memastikan data tersimpan hingga terkirim ke sistem Puskesmas.'],
  ['Modul 4', 'Kemenkes RI', 'Pemberian Makanan Tambahan (PMT) Berbahan Pangan Lokal', 'https://www.youtube.com/watch?v=QvuKxRSIuBA', 'Panduan edukasi gizi seimbang bagi ibu balita menggunakan bahan pangan lokal kaya protein hewani (telur, ikan, ayam) untuk mencegah balita gizi kurang dan stunting.'],
];
const SAKU = [
  ['Gizi', 'Kapsul Vitamin A: Jadwal & Dosis', '**Jadwal:** setiap **Februari** dan **Agustus** (ingat: *FE-AG*).\n\n* **Kapsul BIRU (100.000 IU):** bayi usia **6-11 bulan**.\n* **Kapsul MERAH (200.000 IU):** anak balita **12-59 bulan** dan **ibu nifas**.\n* Ibu nifas mendapat **2 kapsul merah**: 1 segera setelah melahirkan, 1 lagi 24 jam kemudian.\n\n> Jembatan keledai: **B**iru = **B**ayi, **M**erah = **M**ak & balita **M**akin besar.'],
  ['Alur Posyandu', 'Sistem 5 Meja Posyandu', '1. **Meja 1:** Pendaftaran\n2. **Meja 2:** Penimbangan & pengukuran\n3. **Meja 3:** Pencatatan (Buku KIA / KMS)\n4. **Meja 4:** Penyuluhan & konseling\n5. **Meja 5:** Pelayanan kesehatan (oleh tenaga kesehatan)\n\nPencatatan segera setelah penimbangan membuat grafik pertumbuhan langsung terbaca sehingga penyuluhan di Meja 4 tepat sasaran.'],
  ['Pertumbuhan', 'Membaca Grafik KMS: Naik (N) atau Tidak Naik (T)', 'Plot titik berat badan sesuai **bulan umur** balita, lalu lihat arah garisnya.\n\n* **Naik (N):** garis mengikuti pita warna, atau pindah ke pita warna di atasnya.\n* **Tidak naik (T):** garis **mendatar**, **menurun**, atau **memotong pita warna di bawahnya**.\n\nBalita dengan hasil T perlu konseling dan dirujuk/dikonsultasikan ke tenaga kesehatan.'],
  ['Gizi', 'ASI Eksklusif & MP-ASI', '* **ASI eksklusif** diberikan sejak lahir sampai usia **6 bulan** (tanpa makanan/minuman lain).\n* **MP-ASI** mulai diberikan pada usia **6 bulan**, ASI tetap dilanjutkan.\n* Utamakan **protein hewani** (telur, ikan, ayam, hati) di setiap porsi MP-ASI.'],
  ['Gizi', 'PMT Berbahan Pangan Lokal', 'Gunakan bahan yang mudah didapat di kampung: **telur, ikan, ayam**, sayur, dan umbi-umbian.\n\nTujuannya mencegah balita gizi kurang dan **stunting**. Berikan edukasi gizi seimbang kepada ibu balita saat penyuluhan di Meja 4.'],
  ['Ibu Hamil', 'Tablet Tambah Darah (TTD) Ibu Hamil', 'Ibu hamil dianjurkan minum **minimal 90 tablet tambah darah** selama kehamilan untuk mencegah anemia.\n\nIngatkan ibu untuk rutin memeriksakan kehamilan dan membawa **Buku KIA** setiap kunjungan.'],
  ['Aplikasi', 'Aplikasi Sehat Indonesiaku (ASIK)', '1. **Login** memakai nomor **WhatsApp** kader yang terdaftar.\n2. Pilih menu **skrining / pencatatan Posyandu**.\n3. Input **NIK** sasaran.\n4. Pastikan data **tersimpan dan terkirim** ke sistem Puskesmas.'],
  ['Alur Posyandu', 'Posyandu ILP: Siklus Hidup', 'Posyandu ILP melayani seluruh siklus hidup: **ibu hamil & nifas, bayi & balita, usia sekolah & remaja, usia dewasa, dan lansia**.\n\nSaat sasaran datang, kenali dulu kelompok siklus hidupnya, lalu arahkan ke meja yang sesuai.'],
];
const QUIZ = [
  ['Kapsul Vitamin A warna biru diberikan untuk bayi usia berapa?', ['0-5 bulan', '6-11 bulan', '12-23 bulan', '24-59 bulan'], 1, 'Kapsul biru (100.000 IU) untuk bayi 6-11 bulan. Ingat: Biru = Bayi.'],
  ['Kapsul Vitamin A dibagikan pada bulan...', ['Januari dan Juli', 'Maret dan September', 'Februari dan Agustus', 'April dan Oktober'], 2, 'Jadwal Vitamin A: Februari dan Agustus (FE-AG).'],
  ['Berapa dosis kapsul Vitamin A merah?', ['50.000 IU', '100.000 IU', '200.000 IU', '400.000 IU'], 2, 'Kapsul merah berdosis 200.000 IU, untuk balita 12-59 bulan dan ibu nifas.'],
  ['Ibu nifas mendapat berapa kapsul Vitamin A merah?', ['1 kapsul', '2 kapsul', '3 kapsul', 'Tidak mendapat'], 1, '2 kapsul: satu segera setelah melahirkan, satu lagi 24 jam kemudian.'],
  ['Garis berat badan balita di KMS mendatar. Artinya?', ['Naik (N)', 'Tidak naik (T)', 'Gizi lebih', 'Pasti sehat'], 1, 'Garis mendatar, menurun, atau memotong pita warna di bawahnya = Tidak naik (T).'],
  ['Penimbangan balita dilakukan di meja berapa?', ['Meja 1', 'Meja 2', 'Meja 4', 'Meja 5'], 1, 'Meja 1 pendaftaran, Meja 2 penimbangan, Meja 3 pencatatan, Meja 4 penyuluhan, Meja 5 pelayanan kesehatan.'],
  ['ASI eksklusif diberikan sampai bayi berusia...', ['3 bulan', '4 bulan', '6 bulan', '12 bulan'], 2, 'ASI eksklusif sejak lahir sampai 6 bulan, lalu dilanjutkan MP-ASI dengan ASI tetap berjalan.'],
  ['Ibu hamil dianjurkan minum tablet tambah darah minimal...', ['30 tablet', '60 tablet', '90 tablet', '120 tablet'], 2, 'Minimal 90 tablet selama kehamilan untuk mencegah anemia.'],
  ['Kader login ke aplikasi ASIK menggunakan...', ['Nomor WhatsApp terdaftar', 'Nomor KTP', 'Akun Instagram', 'Nomor rekening'], 0, 'Login ASIK memakai nomor WhatsApp kader yang sudah terdaftar.'],
  ['Bahan PMT lokal yang utama untuk mencegah stunting adalah yang kaya...', ['Gula', 'Protein hewani', 'Garam', 'Minyak goreng'], 1, 'Telur, ikan, dan ayam adalah sumber protein hewani untuk mencegah gizi kurang dan stunting.'],
];
function seedVideos() {
  const ins = db.prepare('INSERT INTO videos (badge, duration, title, url, description, sort) VALUES (?,?,?,?,?,?)');
  DEFAULT_VIDEOS.forEach((v, i) => ins.run(...v, i));
}
function seed() {
  if (!db.prepare('SELECT COUNT(*) c FROM users').get().c) {
    const ins = db.prepare('INSERT INTO users (name, email, pass_hash, role) VALUES (?,?,?,?)');
    ins.run('Admin Posyandu', 'admin@posyandu.id', hashPassword('Kader123!'), 'admin');
    ins.run('Ibu Kader Demo', 'kader@posyandu.id', hashPassword('Kader123!'), 'kader');
  }
  if (!db.prepare('SELECT COUNT(*) c FROM videos').get().c) seedVideos();
  if (!db.prepare('SELECT COUNT(*) c FROM saku').get().c) {
    const ins = db.prepare('INSERT INTO saku (category, title, body) VALUES (?,?,?)');
    SAKU.forEach((s) => ins.run(...s));
  }
  if (!db.prepare('SELECT COUNT(*) c FROM quiz_questions').get().c) {
    const ins = db.prepare('INSERT INTO quiz_questions (question, options, answer, explanation) VALUES (?,?,?,?)');
    QUIZ.forEach((q) => ins.run(q[0], JSON.stringify(q[1]), q[2], q[3]));
  }
}
seed();

// ---------- AI Tutor ----------
function escapeHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

function generateOfflineHelper(textInput, style, mode, fileName = '', ctx = '') {
    const lower = (textInput + ' ' + (fileName)).toLowerCase();
    const isVitA = lower.includes('vitamin a') || lower.includes('kapsul biru') || lower.includes('kapsul merah');

    if (mode === 'quiz') {
        if (isVitA) {
            return `### 📝 Tes Hafalan Kilat (2 Soal)

1. **Soal 1:** Ibu Siti membawa bayi berumur **8 bulan** ke Posyandu pada bulan **Agustus**. Kapsul Vitamin A warna apa dan berapa dosis yang harus diberikan?
   * **Jawaban:** **Kapsul Biru (100.000 IU)** — karena usianya masuk kelompok bayi **6–11 bulan**.

2. **Soal 2:** Seorang balita umur **2 tahun (24 bulan)** dan seorang **ibu nifas** datang ke Posyandu. Berapa dosis kapsul Vitamin A mereka?
   * **Jawaban:** Keduanya mendapat **Kapsul Merah (200.000 IU)**. Khusus ibu nifas mendapat total **2 kapsul merah** (1 segera setelah melahirkan, 1 lagi 24 jam kemudian).`;
        }

        return `### 📝 Tes Hafalan Kilat (2 Soal)

1. **Soal 1:** Apa langkah pertama yang wajib dilakukan kader saat sasaran datang di **Meja 1 Posyandu**?
   * **Jawaban:** **Pendaftaran**, pencatatan identitas (NIK/Buku KIA), dan menentukan kelompok siklus hidup sasaran.

2. **Soal 2:** Mengapa pencatatan di Buku KIA harus dilakukan segera setelah penimbangan?
   * **Jawaban:** Agar grafik pertumbuhan (**N** atau **T**) langsung terbaca sehingga penyuluhan di **Meja 4** tepat sasaran.`;
    }

    if (mode === 'simpler') {
        if (isVitA) {
            return `### ⚡ Versi Super Simpel (3 Detik Langsung Hafal!)

* **Bulan:** Ingat **FE-AG** (**Fe**bruari & **Ag**ustus).
* **Biru = Bayi Kecil:** **6–11 bulan** (dosis **100.000 IU**).
* **Merah = Kakak Balita & Ibu Nifas:** **12–59 bulan** + Ibu Nifas (dosis **200.000 IU**).

> **Trik Hafalan:** **B**iru untuk **B**ayi (**6-11 bln**), **M**erah untuk **M**ak/Ibu Nifas & Balita besar!`;
        }

        return `### ⚡ Versi Super Simpel

* **Inti Materi:** Fokus pada ketepatan sasaran, pencatatan rapi, dan edukasi ramah kepada ibu/keluarga.
* **Kata Kunci:** **Cek Usia → Catat Akurat → Edukasi Jelas**.
* **Catatan:** ${escapeHtml(ctx.slice(0, 140))}${ctx.length > 140 ? '...' : ''}`;
    }

    // Mode Normal
    if (isVitA) {
        const intro = style === 'suroboyo'
            ? `Tenang Bu, gak usah mumet baca buku kandel! Iki carane ngapalno **Vitamin A** ben langsung nempel nang sirah:`
            : style === 'singkatan'
            ? `Ini rumus cepat & jembatan keledai untuk menghafal materi **Kapsul Vitamin A**:`
            : `Mari kita pelajari pelan-pelan ya Bu, materi **Kapsul Vitamin A** ini sebenarnya sangat mudah diingat:`;

        return `${intro}

### 1. Kapan Jadwalnya?
* Ingat singkatan **FE-AG**: **Februari** dan **Agustus** (setahun 2 kali).

### 2. Bedanya Kapsul Biru vs Merah
* **Kapsul BIRU (100.000 IU):** Khusus untuk **Bayi usia 6–11 bulan**.
  * *Perumpamaan:* Bayi kecil masih belajar duduk/merangkak, dosisnya cukup separuhnya (**100 ribu**), warnanya adem seperti langit (**Biru**).
* **Kapsul MERAH (200.000 IU):** Untuk **Anak Balita 12–59 bulan** DAN **Ibu Nifas**.
  * *Perumpamaan:* Balita sudah lari-lari & Ibu Nifas butuh tenaga ekstra, jadi dosisnya dobel (**200 ribu**), warnanya berani (**Merah**).

### 3. Jembatan Keledai Anti Lupa
* **B**iru = **B**ayi (**6–11 bulan**, **100.000 IU**)
* **M**erah = **M**ak (Ibu Nifas) & Balita **M**akin besar (**12–59 bulan**, **200.000 IU**)
* Khusus **Ibu Nifas** dapat **2 kapsul merah**: 1 diminum langsung setelah melahirkan, 1 lagi diminum 24 jam berikutnya.`;
    }

    const fileNote = fileName ? `\n* **File Terlampir:** \`${escapeHtml(fileName)}\` siap dibahas. *(Tip: isi PDF/foto baru dibaca otomatis jika admin memasang GEMINI_API_KEY di server).*` : '';

    return `### Ringkasan Mudah Dipahami untuk Ibu Kader

${style === 'suroboyo' ? 'Iki intine materi sing panjenengan lebokno, Bu — wis diringkes ben gampang diapalno:' : 'Berikut poin-poin inti dari materi yang Anda masukkan agar lebih mudah dihafal:'}
${fileNote}

* **Pokok Bahasan:** ${escapeHtml(textInput || 'Dokumen panduan Posyandu')}
* **Langkah Hafalan 1 (Kelompokkan Sasaran):** Pisahkan dulu siapa sasarannya (Bayi, Balita, Ibu Hamil, Ibu Nifas, Remaja, atau Lansia).
* **Langkah Hafalan 2 (Tandai Angka Penting):** Lingkari batas umur, dosis, atau jadwal bulan pelaksanaan karena bagian ini paling sering ditanyakan saat uji kader.
* **Langkah Hafalan 3 (Praktikkan dengan Bahasa Sehari-hari):** Bayangkan Ibu sedang menjelaskan materi ini ke tetangga di Meja 4 Posyandu.`;
}

const STYLES = {
  suroboyo: 'Gunakan bahasa Suroboyoan santai, akrab, hangat untuk ibu-ibu kader Posyandu (sapa "Bu" atau "Rek"), dan pakai perumpamaan kehidupan sehari-hari di kampung/pasar biar gampang dihafal.',
  bapakibu: 'Gunakan Bahasa Indonesia yang lembut, keibuan, sabar, dan terstruktur poin per poin agar mudah dipahami kader Posyandu.',
  singkatan: 'Fokuskan penjelasan pada jembatan keledai, singkatan lucu, dan rumus cepat menghafal angka atau aturan.',
};
const MODES = ['normal', 'quiz', 'simpler'];
const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

async function callGemini(text, style, mode, file) {
  let task = 'Jelaskan materi Posyandu berikut ini menjadi poin-poin super gampang diingat untuk persiapan ujian/pelantikan koordinator kader.';
  if (mode === 'quiz') task = 'Buatkan 2 soal latihan pilihan ganda atau studi kasus singkat Posyandu dari materi berikut, lengkap dengan kunci jawaban dan pembahasan singkat di bagian bawah.';
  if (mode === 'simpler') task = 'Ringkas ulang materi ini menjadi 3 poin super pendek (maksimal 1 kalimat per poin) dan 1 trik hafalan kilat.';
  const parts = [{ text: `${STYLES[style]}\n${task}\n\nMateri:\n${text || 'Pelajari isi file terlampir.'}` }];
  if (file) parts.push({ inline_data: { mime_type: file.type, data: file.base64 } });
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ parts }] }),
    signal: AbortSignal.timeout(45000),
  });
  if (!r.ok) throw new Error(`Gemini HTTP ${r.status}`);
  const d = await r.json();
  return d?.candidates?.[0]?.content?.parts?.[0]?.text || 'Maaf Bu, belum ada jawaban yang muncul. Coba ulangi lagi ya.';
}

// ---------- HTTP plumbing ----------
function send(res, code, obj, headers = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}
const fail = (res, code, msg) => send(res, code, { error: msg });
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('Ukuran data terlalu besar.'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('Format data tidak valid.'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const setAuth = (user) => cookieHeader(signToken({ uid: user.id }), TOKEN_TTL);

function userStats(uid) {
  return {
    watched: db.prepare('SELECT COUNT(*) c FROM video_progress WHERE user_id = ?').get(uid).c,
    total: db.prepare('SELECT COUNT(*) c FROM videos').get().c,
    bestQuiz: db.prepare('SELECT MAX(ROUND(score * 100.0 / total)) b FROM quiz_results WHERE user_id = ?').get(uid).b,
  };
}

// ---------- Routes ----------
const routes = [];
const route = (method, p, opts, handler) =>
  routes.push({ method, re: new RegExp('^' + p.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), opts, handler });

route('POST', '/api/auth/register', {}, async (c) => {
  const name = str(c.body.name, 60), email = str(c.body.email, 120).toLowerCase(), pw = typeof c.body.password === 'string' ? c.body.password : '';
  if (name.length < 2) return fail(c.res, 400, 'Nama minimal 2 huruf.');
  if (!EMAIL_RE.test(email)) return fail(c.res, 400, 'Format email tidak valid.');
  if (pw.length < 6 || pw.length > 100) return fail(c.res, 400, 'Kata sandi minimal 6 karakter.');
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) return fail(c.res, 409, 'Email sudah terdaftar. Silakan masuk.');
  const r = db.prepare('INSERT INTO users (name, email, pass_hash) VALUES (?,?,?)').run(name, email, hashPassword(pw));
  const user = { id: Number(r.lastInsertRowid), name, email, role: 'kader' };
  send(c.res, 201, { user }, { 'Set-Cookie': setAuth(user) });
});

route('POST', '/api/auth/login', {}, async (c) => {
  if (throttled(c.ip)) return fail(c.res, 429, 'Terlalu banyak percobaan. Coba lagi 15 menit lagi.');
  const email = str(c.body.email, 120).toLowerCase(), pw = typeof c.body.password === 'string' ? c.body.password : '';
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!row || !checkPassword(pw, row.pass_hash)) {
    attempts.get(c.ip).push(Date.now());
    return fail(c.res, 401, 'Email atau kata sandi salah.');
  }
  const user = { id: row.id, name: row.name, email: row.email, role: row.role };
  send(c.res, 200, { user }, { 'Set-Cookie': setAuth(user) });
});

route('POST', '/api/auth/logout', {}, (c) => send(c.res, 200, { ok: true }, { 'Set-Cookie': cookieHeader('', 0) }));

route('GET', '/api/auth/me', { auth: true }, (c) => send(c.res, 200, { user: c.user, stats: userStats(c.user.id) }));

route('GET', '/api/videos', { auth: true }, (c) => {
  const rows = db.prepare(`SELECT v.id, v.badge, v.duration, v.title, v.url, v.description AS "desc",
      (p.video_id IS NOT NULL) AS watched FROM videos v
      LEFT JOIN video_progress p ON p.video_id = v.id AND p.user_id = ? ORDER BY v.sort, v.id`).all(c.user.id);
  send(c.res, 200, { videos: rows.map((r) => ({ ...r, watched: !!r.watched })) });
});

route('POST', '/api/videos', { auth: true, admin: true }, (c) => {
  const b = str(c.body.badge, 40), t = str(c.body.title, 160), u = str(c.body.url, 500), d = str(c.body.desc, 1500);
  if (!b || !t || !d) return fail(c.res, 400, 'Label, judul, dan catatan wajib diisi.');
  if (!/^https?:\/\//i.test(u)) return fail(c.res, 400, 'Link video harus diawali http:// atau https://');
  const min = db.prepare('SELECT COALESCE(MIN(sort), 0) m FROM videos').get().m;
  const r = db.prepare('INSERT INTO videos (badge, duration, title, url, description, sort) VALUES (?,?,?,?,?,?)').run(b, 'Materi Baru', t, u, d, min - 1);
  send(c.res, 201, { id: Number(r.lastInsertRowid) });
});

route('POST', '/api/videos/reset', { auth: true, admin: true }, (c) => {
  db.exec('DELETE FROM video_progress; DELETE FROM videos;');
  seedVideos();
  send(c.res, 200, { ok: true });
});

route('DELETE', '/api/videos/:id', { auth: true, admin: true }, (c) => {
  db.prepare('DELETE FROM videos WHERE id = ?').run(Number(c.params.id));
  send(c.res, 200, { ok: true });
});

route('POST', '/api/videos/:id/watched', { auth: true }, (c) => {
  const id = Number(c.params.id);
  if (!db.prepare('SELECT id FROM videos WHERE id = ?').get(id)) return fail(c.res, 404, 'Video tidak ditemukan.');
  db.prepare('INSERT OR IGNORE INTO video_progress (user_id, video_id) VALUES (?,?)').run(c.user.id, id);
  send(c.res, 200, { stats: userStats(c.user.id) });
});

route('GET', '/api/saku', { auth: true }, (c) =>
  send(c.res, 200, { items: db.prepare('SELECT id, category, title, body FROM saku ORDER BY category, id').all() }));

const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const MAX_QUIZ = 100;
const countQuestions = () => db.prepare('SELECT COUNT(*) c FROM quiz_questions').get().c;

route('GET', '/api/quiz/meta', { auth: true }, (c) => {
  const total = countQuestions();
  send(c.res, 200, { total, max: Math.min(total, MAX_QUIZ) });
});

// ?n=jumlah soal &shuffle=0|1 (acak urutan soal) &shuffleOptions=0|1 (acak pilihan jawaban)
route('GET', '/api/quiz', { auth: true }, (c) => {
  const total = countQuestions();
  if (!total) return fail(c.res, 404, 'Belum ada soal. Minta admin menambahkan soal dulu.');
  const n = Math.min(Math.max(parseInt(c.query.get('n'), 10) || 5, 1), Math.min(total, MAX_QUIZ));
  let rows = db.prepare('SELECT id, question, options FROM quiz_questions ORDER BY id').all();
  if (c.query.get('shuffle') !== '0') shuffle(rows);
  rows = rows.slice(0, n);
  const mixOptions = c.query.get('shuffleOptions') === '1';
  send(c.res, 200, {
    total,
    questions: rows.map((r) => {
      const options = JSON.parse(r.options).map((t, k) => ({ k, t })); // k = nomor pilihan asli
      return { id: r.id, question: r.question, options: mixOptions ? shuffle(options) : options };
    }),
  });
});

route('POST', '/api/quiz/submit', { auth: true }, (c) => {
  const answers = Array.isArray(c.body.answers) ? c.body.answers.slice(0, 20) : [];
  if (!answers.length) return fail(c.res, 400, 'Belum ada jawaban.');
  const get = db.prepare('SELECT id, question, options, answer, explanation FROM quiz_questions WHERE id = ?');
  let score = 0; const review = [];
  for (const a of answers) {
    const q = get.get(Number(a.id));
    if (!q) continue;
    const options = JSON.parse(q.options), correct = Number.isInteger(Number(a.choice)) && Number(a.choice) === q.answer;
    if (correct) score++;
    review.push({ id: q.id, question: q.question, options, choice: Number(a.choice), answer: q.answer, correct, explanation: q.explanation });
  }
  if (!review.length) return fail(c.res, 400, 'Soal tidak dikenali.');
  db.prepare('INSERT INTO quiz_results (user_id, score, total) VALUES (?,?,?)').run(c.user.id, score, review.length);
  send(c.res, 200, { score, total: review.length, review, stats: userStats(c.user.id) });
});

route('GET', '/api/quiz/history', { auth: true }, (c) =>
  send(c.res, 200, { results: db.prepare('SELECT score, total, created_at FROM quiz_results WHERE user_id = ? ORDER BY id DESC LIMIT 10').all(c.user.id) }));

route('POST', '/api/tutor', { auth: true }, async (c) => {
  const text = str(c.body.text, 8000), style = STYLES[c.body.style] ? c.body.style : 'suroboyo';
  const mode = MODES.includes(c.body.mode) ? c.body.mode : 'normal';
  const f = c.body.file;
  const file = f && typeof f.base64 === 'string' && FILE_TYPES.includes(f.type) ? { name: str(f.name, 120), type: f.type, base64: f.base64 } : null;
  if (!text && !file) return fail(c.res, 400, 'Masukkan teks materi atau upload foto/PDF dulu ya Bu!');
  const ctx = text || `Materi dari file: ${file.name}`;
  if (process.env.GEMINI_API_KEY) {
    try { return send(c.res, 200, { markdown: await callGemini(text, style, mode, file), source: 'ai' }); }
    catch (e) { console.warn('[tutor] Gemini gagal, memakai mode bawaan:', e.message); }
  }
  send(c.res, 200, { markdown: generateOfflineHelper(text, style, mode, file ? file.name : '', ctx), source: 'offline' });
});


// ---------- Admin: Buku Saku ----------
function parseSaku(b) {
  const category = str(b.category, 40), title = str(b.title, 120), body = str(b.body, 5000);
  if (category.length < 2) return { error: 'Kategori minimal 2 huruf.' };
  if (title.length < 3) return { error: 'Judul minimal 3 huruf.' };
  if (!body) return { error: 'Isi Buku Saku tidak boleh kosong.' };
  return { category, title, body };
}
route('POST', '/api/saku', { auth: true, admin: true }, (c) => {
  const d = parseSaku(c.body);
  if (d.error) return fail(c.res, 400, d.error);
  const r = db.prepare('INSERT INTO saku (category, title, body) VALUES (?,?,?)').run(d.category, d.title, d.body);
  send(c.res, 201, { id: Number(r.lastInsertRowid) });
});
route('PUT', '/api/saku/:id', { auth: true, admin: true }, (c) => {
  const d = parseSaku(c.body);
  if (d.error) return fail(c.res, 400, d.error);
  const r = db.prepare('UPDATE saku SET category = ?, title = ?, body = ? WHERE id = ?').run(d.category, d.title, d.body, Number(c.params.id));
  if (!r.changes) return fail(c.res, 404, 'Buku Saku tidak ditemukan.');
  send(c.res, 200, { ok: true });
});
route('DELETE', '/api/saku/:id', { auth: true, admin: true }, (c) => {
  db.prepare('DELETE FROM saku WHERE id = ?').run(Number(c.params.id));
  send(c.res, 200, { ok: true });
});

// ---------- Admin: Bank Soal ----------
function parseQuestion(b) {
  const question = str(b.question, 300), explanation = str(b.explanation, 500), answer = Number(b.answer);
  const options = Array.isArray(b.options) ? b.options.map((o) => str(o, 150)).filter(Boolean) : [];
  if (question.length < 5) return { error: 'Pertanyaan minimal 5 huruf.' };
  if (options.length < 2 || options.length > 5) return { error: 'Isi 2 sampai 5 pilihan jawaban.' };
  if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return { error: 'Pilih jawaban yang benar.' };
  return { question, options, answer, explanation };
}
route('GET', '/api/admin/questions', { auth: true, admin: true }, (c) => {
  const rows = db.prepare('SELECT id, question, options, answer, explanation FROM quiz_questions ORDER BY id').all();
  send(c.res, 200, { questions: rows.map((r) => ({ ...r, options: JSON.parse(r.options) })) });
});
route('POST', '/api/admin/questions', { auth: true, admin: true }, (c) => {
  const d = parseQuestion(c.body);
  if (d.error) return fail(c.res, 400, d.error);
  const r = db.prepare('INSERT INTO quiz_questions (question, options, answer, explanation) VALUES (?,?,?,?)').run(d.question, JSON.stringify(d.options), d.answer, d.explanation);
  send(c.res, 201, { id: Number(r.lastInsertRowid) });
});
route('PUT', '/api/admin/questions/:id', { auth: true, admin: true }, (c) => {
  const d = parseQuestion(c.body);
  if (d.error) return fail(c.res, 400, d.error);
  const r = db.prepare('UPDATE quiz_questions SET question = ?, options = ?, answer = ?, explanation = ? WHERE id = ?').run(d.question, JSON.stringify(d.options), d.answer, d.explanation, Number(c.params.id));
  if (!r.changes) return fail(c.res, 404, 'Soal tidak ditemukan.');
  send(c.res, 200, { ok: true });
});
route('DELETE', '/api/admin/questions/:id', { auth: true, admin: true }, (c) => {
  db.prepare('DELETE FROM quiz_questions WHERE id = ?').run(Number(c.params.id));
  send(c.res, 200, { ok: true });
});

// ---------- Static files ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
function serveStatic(req, res, pathname, user) {
  if (pathname === '/') pathname = '/index.html';
  if (pathname === '/index.html' && !user) { res.writeHead(302, { Location: '/login.html' }); return res.end(); }
  if ((pathname === '/login.html' || pathname === '/register.html') && user) { res.writeHead(302, { Location: '/' }); return res.end(); }
  const file = path.normalize(path.join(PUB, pathname));
  if (!file.startsWith(PUB + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404 - Halaman tidak ditemukan');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': pathname.endsWith('.html') ? 'no-store' : 'no-cache' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  try {
    const url = new URL(req.url, 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);
    const user = currentUser(req);
    if (!pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'Metode tidak diizinkan.');
      return serveStatic(req, res, pathname, user);
    }
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = r.re.exec(pathname);
      if (!m) continue;
      if (r.opts.auth && !user) return fail(res, 401, 'Silakan masuk terlebih dahulu.');
      if (r.opts.admin && user.role !== 'admin') return fail(res, 403, 'Hanya admin yang boleh melakukan ini.');
      const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await readBody(req);
      const ip = req.socket.remoteAddress || 'unknown';
      if (!attempts.has(ip)) attempts.set(ip, []);
      return await r.handler({ req, res, user, body, params: m.groups || {}, query: url.searchParams, ip });
    }
    fail(res, 404, 'Endpoint tidak ditemukan.');
  } catch (e) {
    if (!e.status) console.error(e);
    if (!res.headersSent) fail(res, e.status || 500, e.status ? e.message : 'Terjadi kesalahan di server.');
  }
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`Portal Belajar Kader berjalan di http://localhost:${PORT}`));
}
// Untuk hosting serverless: ekspor handler (req, res).
module.exports = (req, res) => server.emit('request', req, res);
module.exports.server = server;
