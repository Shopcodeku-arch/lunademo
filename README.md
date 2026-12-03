# Luna AI

Asisten AI berbahasa Indonesia dari Gimoy Studio, plus **Perpustakaan Luna** (komik & dongeng Indonesia).
Situs: https://luna.gimoystudio.my.id

## Fitur
- Obrolan AI (Overchat API lewat server sendiri), data real-time (waktu, berita, cuaca, kurs, kripto), unduh TikTok tanpa watermark.
- **Perpustakaan** `/perpustakaan`
  - `/perpustakaan/komik`: katalog komik (sumber: API publik MangaDex, hanya konten *safe*), pembaca, favorit, lanjutkan membaca.
  - `/perpustakaan/dongengid`: 23 dongeng Indonesia (Si Kancil, Malin Kundang, Timun Mas, dll.), sampul bergambar tokoh, mode dengarkan, pesan moral, "Tanya Luna".
- Slide "Update terbaru" untuk pengguna yang sudah login Google, sekali per akun (`src/library/WhatsNew.tsx`).
- Sapaan "Ingin membaca apa, {Nama}?" dengan ikon buku yang menyebar saat masuk ke beranda perpustakaan (`src/library/LibraryIntro.tsx`).
- **Bagikan obrolan**: menu "Bagikan" pada riwayat chat membuat tautan publik `/s/{id}` (salinan teks, hanya-baca). Data di Firestore `sharedChats/{id}`.

## Model Luna
- **Luna Pengetahuan** (bawaan): belajar, riset, penjelasan terstruktur. **Luna Teman**: ngobrol santai dan berempati. **Luna Coder**: kode lengkap, debugging, suhu jawaban rendah.
- Definisi (nama, deskripsi, suhu, saran pertanyaan) ada di `src/models.ts`. Pilihan terakhir tersimpan di perangkat (`luna_model`) dan tiap obrolan mengingat modelnya.
- Permintaan kode saat memakai model lain memunculkan tawaran pindah ke Luna Coder (`src/utils/codeDetector.ts`), bukan penolakan.

## Gambar & dokumen
- **Gambar**: dikompres di perangkat lalu dikirim sebagai `image_url` (format OpenAI-compatible). Bila API menolak gambar, server mengulang tanpa gambar dan memberi
  header `X-Luna-Vision: unsupported`; pengguna diberi tahu bahwa gambar belum terbaca.
- **Dokumen**: dibaca di perangkat (`src/utils/fileText.ts`): PDF (pdf.js, dimuat saat dibutuhkan), DOCX, XLSX, PPTX, ODF, teks/kode, dan daftar isi ZIP.
  Yang terkirim di chat adalah **kartu berkas** (ikon sesuai jenis, nama, ukuran), bukan isi dokumen yang ditempel sebagai teks. Maks. 25 MB per berkas; 40.000 karakter pertama dikirim ke AI.
- Ikon berkas per jenis: `src/components/FileTypeIcon.tsx`, kartunya: `src/components/FileCard.tsx`.

## Hapus riwayat
- Menghapus satu obrolan juga menghapus pesannya di Firestore (per batch), berkas & gambar di Storage, dan tautan bagikan (`sharedChats`) miliknya, lalu dokumen obrolan.
  "Hapus semua riwayat" di Pengaturan melakukan hal yang sama untuk semua obrolan. Bila gagal, pesan galat tampil dan data tetap ada (tidak pura-pura terhapus).

## Bagikan obrolan (wajib: terbitkan aturan Firestore)
`firestore.rules` sudah memuat blok `sharedChats`. Salin isinya ke Firebase Console -> Firestore -> **Rules** (pada database yang dipakai
aplikasi), lalu **Publish**. Tanpa ini tombol Bagikan menampilkan pesan "Firestore belum mengizinkan fitur berbagi".
Tautan bisa dibaca siapa pun yang memilikinya; hanya pemilik yang dapat membuat, memperbarui, atau menghentikan.

## Komik: penyaringan gambar rusak
- Server memeriksa gambar halaman awal/tengah/akhir sebelum menyajikan bab, mencoba node lain, lalu mengingat bab rusak (memori server, 3 jam)
  dan menyembunyikannya dari daftar. Komik tanpa bab terbaca disembunyikan dari katalog.
- Di perangkat pengguna, bab yang gagal dimuat juga disembunyikan sementara (localStorage, 20 menit). Batas waktu muat gambar 25 detik.
- Halaman komik dimuat 1200 px sebelum terlihat (pramuat di dalam area gulir). Pilihan bahasa, urutan katalog, dan "Kualitas tinggi" diingat.
- Matikan verifikasi server bila perlu dengan environment variable `KOMIK_VERIFY=0`.

## Sampul dongeng
- Sampul kartu = ilustrasi tokoh buatan Luna (`src/library/storyArt.tsx`, SVG): selalu tampil, tanpa jaringan, dan sesuai ceritanya.
- Foto tempat asli (Wikimedia Commons, lisensi terbuka diverifikasi, tanpa NC/ND) hanya untuk 11 cerita bertema tempat nyata
  (Danau Toba, Prambanan, Bromo, ...) dan tampil di halaman cerita dengan atribusi. `server/covers.ts` mencari artikel Wikipedia yang relevan;
  `scripts/fetch-covers.ts` menuliskan `dist/covers.json` saat build; sisanya lewat `/api/library/cover/:slug`.
- Menambah cerita bertema tempat: tambahkan slug ke `COVER_SOURCES` (`server/covers.ts`) dan `PHOTO_SLUGS` (`src/library/coverStore.ts`).

## Menambah / mengganti dongeng
- Tambah objek baru di `src/library/dongengData.ts` (slug, judul, kategori, `paragraphs`, `moral`, ...). Halaman statis SEO & sitemap ikut dibuat otomatis saat build.
- Sampul = ilustrasi tokoh di `src/library/storyArt.tsx` (`ART[slug]`). Cerita tanpa entri di sana memakai latar pemandangan saja.
- Ingin sampul buatan sendiri? Taruh gambar di `public/covers/nama.webp` (rasio 3:4) lalu isi `image: '/covers/nama.webp'` pada ceritanya.

## Struktur singkat
- `src/library/` — Perpustakaan (data dongeng di `dongengData.ts`).
- `src/utils/router.tsx` — router ringan berbasis History API.
- `server/` — Express: `overchat.ts`, `realtime.ts`, `tiktok.ts`, `komik.ts`; dipanggil lewat `api/index.ts` di Vercel.
- `scripts/seo-pages.ts` — setelah `vite build`, membuat HTML statis per rute + `sitemap.xml`.
- `public/` — favicon, manifest, `robots.txt`, `og-image.png`.

## Menjalankan
```
npm install
npm run dev        # server + Vite
npm run build:web  # untuk Vercel
```

## Deploy Vercel
1. Import repo (framework: Vite). Build command sudah diatur di `vercel.json` (`npm run build:web`).
2. Login Google: lihat bagian domain login di `src/services/firebase.ts` dan `vercel.json` (`/__/auth/*`).
   Firebase Authorized domains harus memuat domain situs; OAuth client harus memuat redirect URI `https://login.gimoystudio.my.id/__/auth/handler`.
3. Opsional: `RAPIDAPI_KEY` sebagai cadangan pengunduh TikTok (jangan ditulis di kode).

## SEO
Setelah deploy, daftarkan situs di Google Search Console (properti URL prefix `https://luna.gimoystudio.my.id`),
kirim `https://luna.gimoystudio.my.id/sitemap.xml`, lalu minta pengindeksan halaman utama.
