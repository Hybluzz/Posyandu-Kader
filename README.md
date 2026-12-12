# Portal Belajar Kader – Posyandu Mawar 3 Made

Portal belajar mobile-first untuk Ibu-Ibu Kader Posyandu: video pelatihan, Buku Saku, Asisten Hafalan (AI tutor) dan Kuis, dengan login per kader.

## Menjalankan

Syarat: **Node.js 22.13 atau lebih baru** (memakai SQLite bawaan Node, `node:sqlite`). Tidak ada paket npm yang perlu dipasang.

```bash
npm start
# buka http://localhost:3000
```

Variabel lingkungan (opsional):

| Variabel | Fungsi |
|---|---|
| `PORT` | Port server (default `3000`) |
| `JWT_SECRET` | Kunci penanda token login. Jika kosong, dibuat otomatis dan disimpan di `data/.secret` |
| `GEMINI_API_KEY` | Mengaktifkan Asisten Hafalan berbasis Gemini (bisa membaca PDF/foto). Jika kosong, dipakai penjelasan bawaan |
| `GEMINI_MODEL` | Model Gemini (default `gemini-2.5-flash`) |
| `COOKIE_SECURE` | Isi `1` bila situs dilayani lewat HTTPS |
| `DB_FILE` | Lokasi file database SQLite |

## Akun demo (ganti kata sandinya sebelum dipakai sungguhan)

| Peran | Email | Kata sandi |
|---|---|---|
| Admin | `admin@posyandu.id` | `Kader123!` |
| Kader | `kader@posyandu.id` | `Kader123!` |

Kader baru mendaftar sendiri di `/register.html`. Hanya **admin** yang dapat menambah/menghapus video.

## Fitur admin & kuis

- **Buku Saku:** admin melihat tombol *Tambah Buku Saku* dan tombol *Edit/Hapus* di setiap kartu. Isi mendukung format Markdown (**tebal**, daftar, kutipan).
- **Bank Soal:** admin membuka *Kelola Bank Soal* di tab Kuis untuk membuat, mengedit, dan menghapus soal (2-5 pilihan, satu jawaban benar, pembahasan opsional). Soal disimpan di database.
- **Pengaturan kuis (semua pengguna):** pilih jumlah soal (1 sampai jumlah soal di bank), *Acak urutan soal*, dan *Acak pilihan jawaban*. Pengacakan dan penilaian dilakukan di server.

## Struktur

```
server.js        Server HTTP, auth (cookie JWT HS256), skema SQLite, seed, API
public/
  login.html  register.html  index.html   Halaman (index.html dilindungi login)
  style.css                               Gaya kustom, scrollbar, markdown, print
  script.js                               Auth guard, API client, video, Buku Saku, AI tutor, kuis
data/                                     Dibuat otomatis (database + secret) – jangan di-commit
```

## API singkat

`POST /api/auth/register|login|logout`, `GET /api/auth/me`, `GET /api/videos`, `POST /api/videos` (admin), `POST /api/videos/reset` (admin), `DELETE /api/videos/:id` (admin), `POST /api/videos/:id/watched`, `GET /api/saku`, `POST|PUT|DELETE /api/saku[/:id]` (admin), `GET /api/quiz/meta`, `GET /api/quiz?n=&shuffle=&shuffleOptions=`, `POST /api/quiz/submit`, `GET /api/quiz/history`, `GET|POST|PUT|DELETE /api/admin/questions[/:id]` (admin), `POST /api/tutor`.

## Catatan

- Server memakai modul bawaan Node (tanpa Express) agar jalan tanpa instalasi dan tanpa kompiler C++.
- Password di-hash dengan scrypt; token disimpan di cookie `HttpOnly`; jawaban kuis dinilai di server; login dibatasi 10 percobaan gagal / 15 menit per IP.
- Tailwind, Lucide, Marked, DOMPurify dan Google Fonts dimuat dari CDN (perlu internet).
- Isi Buku Saku dan kuis adalah ringkasan untuk belajar; rujuk panduan resmi Kemenkes dan arahan bidan/Puskesmas untuk keputusan layanan.
- Cadangkan folder `data/` secara berkala.
