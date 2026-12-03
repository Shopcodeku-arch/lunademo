# Catatan Update Luna AI

Paket ini hanya berisi file yang berubah, bukan seluruh proyek: **36 file diubah, 17 file baru, 1 file dihapus**.

## Cara memasang

1. Ekstrak `luna-update.zip` ke akar proyek, lalu timpa file yang sama (susunan foldernya sudah sama dengan proyek).
2. **Hapus** file lama yang tidak dipakai lagi: `src/utils/backgroundRemover.ts`.
3. Pasang dependensi baru `pdfjs-dist` (pembaca PDF): `bun install` (`bun.lock` sudah diperbarui) atau `npm install --legacy-peer-deps`.
   Opsi `--legacy-peer-deps` sudah dibutuhkan sejak proyek asli (konflik peer `esbuild` dengan Vite 8), bukan akibat update ini.
4. Uji lokal dengan `npm run dev`. Untuk Vercel tetap `npm run build:web` (pengaturan Vercel tidak berubah).

> **`firestore.rules` TIDAK berubah, jadi tidak perlu dipublikasikan ulang.**
> Aturan Firebase **Storage** tidak ada di repo sehingga tidak saya sentuh; lihat "Perlu dicek di server Anda" di bawah.

## Yang diminta dan yang dikerjakan

### 1. Tampilan & font
- Font Plus Jakarta Sans dimuat lengkap (termasuk huruf miring dan bobot yang dipakai), JetBrains Mono untuk kode. Font Awesome dari CDN dihapus karena tidak ada lagi yang memakainya.
- Tipografi jawaban dirapikan: judul, daftar, kutipan, garis pemisah, kode sebaris, dan tabel yang bisa digeser di layar kecil. Kontras teks tebal, tautan, dan kode dinaikkan; scrollbar tipis kini juga berlaku di Firefox.
- Obrolan dipecah menjadi komponen kecil di `src/components/chat/` (pesan pengguna, pesan Luna, kartu alat, pratinjau gambar, layar awal).
- Pemilih model, layar awal per model (saran pertanyaan sesuai model), dan dialog "pindah ke Luna Coder" didesain ulang.
- Dialog hapus obrolan di bilah samping punya tiga keadaan: konfirmasi, "Menghapus…", dan pesan galat dengan tombol "Coba lagi".

### 2. Animasi chat
- Hanya pesan yang baru (usia di bawah 4 detik) yang masuk dengan animasi. Riwayat lama yang dibuka langsung tampil, tidak bergerak-gerak.
- Teks yang mengalir dihaluskan (laju menyesuaikan antrean, pembaruan layar dibatasi ±30 kali per detik) dan tiap baris pesan di-memo, jadi halaman tetap ringan pada jawaban panjang.
- Kursor mengetik berada di ujung baris terakhir. Blok kode menampilkan "menulis kode…" selama masih mengalir.
- Layar mengikuti jawaban dan berhenti mengikuti hanya bila pengguna sengaja menggulir ke atas. Tombol panah "ke pesan terbaru" muncul bila posisi jauh dari dasar.
- Sorotan kata tebal hanya beranimasi pada jawaban yang baru selesai, bukan setiap kali riwayat dibuka.

### 3. Bug
- Pembaca Markdown ditulis ulang: pemisah blok kode yang tahan terhadap blok yang belum ditutup saat streaming, pagar ``` / ~~~ dengan panjang berbeda, dan indentasi. HTML mentah dari AI/pengguna di-escape dan hanya tautan http(s)/mailto/tel yang aktif (mencegah XSS).
- Unduh kode memakai ekstensi sesuai bahasa (`c++` menjadi `.cpp`, `c#` menjadi `.cs`, dan seterusnya).
- Tombol "Dengarkan" disembunyikan di peramban yang tidak mendukung suara.
- Tombol "Obrolan baru" tidak lagi langsung membuat obrolan kosong di database; obrolan dibuat saat pesan pertama dikirim, jadi tidak ada lagi deretan "Percakapan Baru" kosong di riwayat.
- Obrolan lama yang menyimpan nama model lama (`standard` / `pro`) otomatis dipetakan ke Luna Pengetahuan; label lama (Luna Vision, Luna TikTok) tetap dikenali.
- Teks persona bawaan lama yang tersimpan di profil pengguna tidak lagi ikut terkirim sebagai "instruksi tambahan" (sebelumnya menggandakan identitas Luna).
- Pustaka: data lama yang rusak di localStorage tidak lagi membuat halaman error, dan perubahan dari tab lain ikut tersinkron.

### 4. Kode yang tidak dipakai
- Dihapus: `src/utils/backgroundRemover.ts` (tidak pernah diimpor), impor `React` yang tidak terpakai di `App.tsx`, `isUsable` di `komikApi.ts`, kelas CSS yang tidak punya pemakai, dan tautan Font Awesome.
- Pemeriksaan `tsc` dengan `noUnusedLocals` dan `noUnusedParameters`: 0 temuan.
- Muatan awal JavaScript turun dari 391 KB ke 370 KB (gzip) walau fitur bertambah, karena Perpustakaan (140 KB), halaman tautan bagikan, "Update terbaru", dan pembaca PDF (±500 KB) kini dimuat hanya saat dibutuhkan.

### 5. Komik
- Detail komik dan daftar halaman bab disimpan sementara di memori (10 dan 8 menit): bolak-balik antar bab terasa cepat, dan permintaan yang dipakai bersama tidak ikut batal bila satu halaman ditinggalkan.
- Katalog terakhir diingat 5 menit, jadi kembali dari halaman detail langsung menampilkan hasil yang sama. Bahasa, urutan, dan "Kualitas tinggi" diingat antar kunjungan.
- Hasil permintaan lama dibuang saat pencarian, urutan, atau bahasa berubah; "Muat lebih banyak" berhenti bila tidak ada hasil baru.
- Halaman dipramuat 1200 px sebelum terlihat. Sebelumnya jarak pramuat tidak berlaku karena pengamat tidak memakai area gulir sebagai acuan.
- Gambar yang gagal memuat: batas waktu 25 detik per sumber, lalu meminta alamat gambar baru dari server; bila tetap gagal, bab disembunyikan sementara (20 menit) dan versi alternatifnya dipakai bila ada.
- Pembaca dimulai dari keadaan bersih setiap pindah bab atau bahasa.

### 6. Gambar dongeng
- Sampul kartu = ilustrasi tokoh buatan Luna (SVG): selalu tampil, tanpa jaringan, dan sesuai ceritanya. Foto umum yang tidak menggambarkan cerita (mis. sebutir bawang untuk "Bawang Merah Bawang Putih") tidak dipakai lagi.
- Foto tempat asli (Wikimedia Commons, lisensi terbuka, tanpa NC/ND) hanya untuk 11 cerita bertema tempat nyata (Danau Toba, Candi Prambanan, Gunung Bromo, dst.) dan tampil di halaman cerita dengan atribusi. Cerita hewan/tokoh sengaja tidak diberi foto karena foto umum tidak menggambarkan ceritanya.
- `server/covers.ts` mencari foto utama artikel Wikipedia yang relevan; `scripts/fetch-covers.ts` menuliskan `dist/covers.json` saat build. Bila jaringan build bermasalah, skrip aman dilewati dan peramban memakai `/api/library/cover/:slug`.
- Pindah cerita (Sebelumnya / Berikutnya) menghentikan suara dan mengatur ulang pembaca.

### 7. Model Luna
- Tiga model di `src/models.ts`: **Luna Pengetahuan** (bawaan; belajar dan riset, bahasa baku, tanpa emoji), **Luna Teman** (santai "aku/kamu", empati, emoji ringan sesekali), dan **Luna Coder** (kode lengkap, debugging, suhu rendah, bahasa baku-teknis).
- Tiap model punya prompt persona sendiri (`PERSONA_PROMPTS` di `src/services/lunaAI.ts`), suhu sendiri, dan saran pertanyaan sendiri.
- Pilihan terakhir tersimpan di perangkat (`luna_model`) dan tiap obrolan mengingat modelnya.
- Permintaan kode saat memakai model lain memunculkan tawaran pindah ke Luna Coder (`src/utils/codeDetector.ts`), bukan penolakan.
- Prompt identitas diubah menjadi jujur: Luna menyebut dirinya dari Gimoy Studio, tetapi tidak lagi diperintah menyembunyikan teknologi di baliknya dan tidak menyangkal sebagai AI.

### 8. Hapus riwayat ikut terhapus di database
- Firestore tidak menghapus sub-koleksi secara otomatis, jadi sebelumnya pesan tertinggal. Kini menghapus satu obrolan berarti: tautan bagikan (`sharedChats`) dihapus, semua pesan dihapus per batch (maks. 450 per batch), dokumen obrolan dihapus, lalu berkas dan gambar di Storage (beserta foldernya) dihapus.
- "Hapus semua riwayat" di Pengaturan melakukan hal yang sama untuk semua obrolan (3 obrolan sekaligus) dan melaporkan berapa yang berhasil dan gagal.
- Obrolan baru hilang dari daftar setelah benar-benar terhapus dari database. Bila gagal, muncul pesan galat dengan tombol "Coba lagi" dan data tidak pura-pura terhapus.
- Bila hanya tautan bagikan yang gagal dihapus (mis. aturan Firestore lama), obrolan tetap terhapus dan muncul catatan info. Mode Tamu memakai `DELETE /api/chats` di server.

### 9. API AI: membaca gambar dan dokumen
- **Gambar**: dikompres di perangkat lalu dikirim sebagai `image_url` (format OpenAI-compatible). Maksimal 3 gambar terbaru per permintaan (yang lebih lama diganti catatan teks), ukurannya dijaga di bawah batas body Vercel 4,5 MB, dan gambar yang tidak valid ditolak dengan pesan jelas.
- Bila Overchat menolak gambar (HTTP 400/413/415/422), server mengulang tanpa gambar dan memberi header `X-Luna-Vision: unsupported`. Aplikasi lalu memberi tahu pengguna bahwa gambar belum terbaca, bukan berpura-pura melihatnya. Galat 429/5xx diulang sekali.
- **Dokumen** dibaca di perangkat (`src/utils/fileText.ts`): PDF (pdf.js, dimuat saat dibutuhkan), DOCX, XLSX, PPTX, ODF (odt/ods/odp), teks, kode, CSV/JSON, dan daftar isi ZIP. Maks. 25 MB per berkas; 40.000 karakter pertama dikirim ke AI, dan isinya diperlakukan sebagai data (bukan perintah).
- Yang terkirim di chat adalah **kartu berkas**, bukan isi dokumen yang ditempel sebagai teks. Obrolan lama yang memakai format lama (`[File Terlampir: ...]`) tetap tampil sebagai kartu berkas.
- Gambar dan berkas yang dikirim diunggah ke Firebase Storage dan pesan hanya menyimpan tautannya (`src/services/messageMedia.ts`). Data URL besar tidak pernah disimpan ke Firestore (batas dokumen 1 MiB) maupun localStorage (±5 MB).

### 10. Ikon berkas
- Ikon dibuat per jenis berkas (`src/components/FileTypeIcon.tsx`): PDF, Word, Excel, PowerPoint, CSV, teks, kode, data, arsip, gambar, audio, video, dan berkas lain. Warnanya mengikuti jenisnya (merah untuk PDF, biru untuk Word, hijau untuk Excel, dst.), tidak ada lagi gambar dokumen serba ungu.
- Kartu berkas (`src/components/FileCard.tsx`) menampilkan ikon, nama, jenis, dan ukuran (serta jumlah halaman bila ada); dipakai di kolom ketik (sebelum dikirim) dan di gelembung pesan.

## Hasil pengujian
- `tsc`: 0 galat. `vite build`: berhasil.
- Uji otomatis: 56 uji Markdown, 45 uji API dan gambar (termasuk jalur cadangan tanpa gambar), 27 uji penghapusan (SDK Firebase ditiru), pembaca dokumen (PDF, DOCX, XLSX, PPTX, ODF, ZIP, teks/kode), dan detektor kode.
- Pemeriksaan tampilan dengan Playwright: pemilih model, kartu dan ikon berkas, dialog hapus, serta perilaku gulir saat jawaban mengalir.

## Perlu dicek di server Anda (tidak bisa saya buktikan dari lingkungan saya)
- **Overchat membaca gambar.** Endpoint Overchat tidak resmi dan tidak bisa saya jangkau dari sini. Uji: kirim satu foto dan tanyakan "apa isi gambar ini?". Bila Luna menjelaskannya, vision jalan. Bila muncul pemberitahuan gambar belum terbaca, endpoint itu tidak mendukung gambar dan perlu diganti ke API yang mendukung vision (cukup ubah `server/overchat.ts`).
- **MangaDex dan Wikimedia** juga tidak bisa dijangkau dari sini: logika klien sudah diperiksa dan dibangun, tetapi pengambilan data langsungnya belum saya lihat berjalan.
- **Firebase sungguhan**: penghapusan sudah diuji dengan tiruan SDK, belum dengan proyek Anda. Setelah memasang, coba hapus satu obrolan yang berisi gambar lalu periksa Firestore dan Storage.
- **Aturan Firebase Storage**: pemilik harus boleh menghapus `users/{uid}/**`. Bila tidak, obrolan tetap terhapus tetapi berkasnya tertinggal di Storage.
- **Google Fonts** tidak termuat di lingkungan saya, jadi tangkapan layar saya memakai font cadangan. Periksa tampilan fontnya di peramban Anda.

## Saran (tidak saya ubah)
- `firestore.rules`: `users/{userId}` memakai `allow read: if isAuthenticated()`, sehingga pengguna login mana pun bisa membaca profil pengguna lain bila tahu UID-nya. Bila aplikasi tidak membaca profil orang lain, ganti menjadi `isOwner(userId)` lalu publikasikan ulang.
- `data/database.json` berisi alamat e-mail asli. Kosongkan sebelum repo dibagikan.
- Basis data JSON di server (dipakai Mode Tamu) bersifat sementara di Vercel dan endpoint obrolannya tidak memakai autentikasi: siapa pun yang tahu "nama pengguna" tamu bisa membaca atau menghapus obrolannya. Pertimbangkan menyimpan obrolan tamu hanya di perangkat.
- Overchat adalah endpoint tidak resmi: bisa berubah atau dibatasi sewaktu-waktu. Untuk vision yang stabil, pakai API resmi dengan kunci di environment variable server.

## Keputusan desain yang mudah dibalik
- Sampul dongeng memakai ilustrasi, dan foto asli hanya di halaman cerita bertema tempat nyata. Ingin foto di semua sampul? Beri tahu saya.
- Luna Teman boleh memakai emoji ringan; Pengetahuan dan Coder tanpa emoji.
- Model bawaan untuk obrolan baru adalah Luna Pengetahuan.
- Tautan bagikan ikut dihapus bersama obrolannya.

## Daftar file

**Dihapus**: `src/utils/backgroundRemover.ts`

**Baru (17)**: `src/models.ts`, `src/components/FileCard.tsx`, `src/components/FileTypeIcon.tsx`, `src/components/chat/` (`AssistantMessage`, `UserMessage`, `ToolCards`, `ImageLightbox`, `EmptyState`), `src/services/chatTools.ts`, `src/services/messageMedia.ts`, `src/utils/download.ts`, `src/utils/fileText.ts`, `src/utils/fileType.ts`, `src/utils/markdownParts.ts`, `src/utils/persona.ts`, `src/utils/smoothStream.ts`, `src/utils/speech.ts`

**Diubah (36)**: `README.md`, `bun.lock`, `index.html`, `package.json`, `vite.config.ts`, `scripts/fetch-covers.ts`, `server/app.ts`, `server/covers.ts`, `server/db.ts`, `server/overchat.ts`, `src/App.tsx`, `src/index.css`, `src/types.ts`,
`src/components/` (`AuthModal`, `ChatInput`, `ChatView`, `CodingSwitchModal`, `MarkdownRenderer`, `ModelSelector`, `SettingsModal`, `Sidebar`),
`src/library/` (`DongengView`, `KomikView`, `Library`, `StoryCover`, `coverStore.ts`, `komikApi.ts`, `libraryStorage.ts`),
`src/services/` (`firebase`, `lunaAI`, `shareChat`, `storage`),
`src/utils/` (`attachment`, `codeDetector`, `imageOptimizer`, `modelLabel`)
