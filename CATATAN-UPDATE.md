# Catatan Update Luna AI

Paket ini **kumulatif** terhadap proyek asli (ronde 1, 2, dan 3 sekaligus) dan hanya berisi file yang berubah:
**38 file diubah, 45 file baru (termasuk catatan ini), 1 file dihapus**.
Aman dipasang di atas proyek asli maupun di atas hasil update sebelumnya (file yang isinya sama hanya tertimpa dengan isi yang sama).

## Cara memasang

1. Ekstrak `luna-update.zip` ke akar proyek lalu timpa file yang sama (susunan folder sama dengan proyek).
2. **Hapus** file lama yang tidak dipakai lagi: `src/utils/backgroundRemover.ts`.
3. Pasang dependensi baru `pdfjs-dist` (pembaca PDF) dan `heic-to` (foto HEIC dari galeri iPhone): `bun install` (`bun.lock` sudah diperbarui)
   atau `npm install --legacy-peer-deps`. Opsi `--legacy-peer-deps` sudah dibutuhkan sejak proyek asli (konflik peer `esbuild` dengan Vite 8).
4. **Publikasikan ulang `firestore.rules`** (Firebase Console → Firestore → Rules → Publish). Kali ini isinya berubah:
   - Percakapan yang dikunci tidak bisa dibuka lagi dari sisi klien: `locked`, `lockReason`, dan `lockedAt` tidak bisa diubah atau dihapus setelah terpasang.
   - Profil `users/{uid}` hanya bisa dibaca pemiliknya. Sebelumnya semua akun yang login bisa membaca profil akun lain (termasuk emailnya).
     Aplikasi hanya membaca profil milik sendiri, jadi tidak ada fitur yang terpengaruh.
   - Aplikasi tetap berjalan dengan aturan lama, tetapi tanpa aturan baru tanda kunci masih bisa dihapus lewat konsol peramban.
5. Uji lokal dengan `npm run dev`. Untuk Vercel tetap `npm run build:web` (pengaturan Vercel tidak berubah).

> Aturan Firebase **Storage** tidak ada di repo sehingga tidak saya sentuh (lihat "Perlu dicek di server Anda").

---

## Ronde 3 (terbaru)

### 1. Alamat ID setiap obrolan
- Setiap obrolan punya alamat sendiri: `/chat/{id}` (`/c/{id}` dialihkan ke sana). Obrolan baru ada di `/new` dan otomatis menjadi `/chat/{id}` saat pesan pertama terkirim,
  tanpa menambah riwayat peramban. Tombol "Salin alamat chat" (ikon tautan) ada di bagian atas obrolan pada layar lebar; di HP alamatnya ada di bilah alamat peramban.
- Membuka alamat yang tidak ada atau sudah terhapus (termasuk milik akun lain) langsung diarahkan ke `/new` dengan peringatan
  **"Chat dengan ID tersebut tidak ada atau sudah terhapus."** Menghapus obrolan yang sedang dibuka juga membawa pengguna ke `/new`.
- Bila yang gagal hanya jaringan, Luna **tidak** mengalihkan ke `/new` (obrolannya belum tentu hilang) dan menampilkan tombol "Coba lagi".
- Tombol Kembali/Maju peramban dan muat ulang halaman tetap benar; tidak ada kilasan obrolan lama saat alamat berganti.

### 2. Sapaan waktu dengan nama panjang
- Sapaan di layar awal ("Selamat pagi, …") kini membungkus ke baris berikutnya dan ukuran hurufnya mengecil menurut panjang teks; nama tidak pernah terpotong
  (nama sangat panjang, bahkan satu kata tanpa spasi, dipecah di batas layar), jadi tidak lagi tertutup atau terdorong ke atas di HP.
  Diuji dengan nama pendek, nama panjang, dan nama tanpa spasi pada lebar 320, 360, 390 px (HP) dan 1280 px (desktop).

### 3. Luna: full-stack developer, pelajar, mengenal akun dan lokasi
- Prompt sistem baru (`src/services/lunaPrompt.ts`): Luna tahu bahwa dirinya **Luna dari Gimoy Studio**, bukan AI lain, dan tidak mengaku sebagai ChatGPT/Gemini/Claude dsb.
  Bila ditanya, ia tetap jujur bahwa ia asisten AI.
- **Luna Coder** = full-stack developer (frontend, backend, database, API, deploy, debugging, keamanan, pengujian) dan membuat **proyek kode** multi-berkas (lihat bagian 9).
  **Luna Pengetahuan** = pendamping belajar (pelajaran SD sampai SMA/SMK dan kuliah awal, Kurikulum Merdeka, riset, menulis ilmiah). **Luna Teman** = ngobrol dan dukungan sehari-hari.
- Luna mengenal situsnya (model, Perpustakaan, bagikan obrolan, pengaturan, dst.) dan **akun pengguna**: nama tampilan, username, tanggal bergabung, terakhir masuk, jumlah obrolan,
  judul dan jumlah pesan obrolan yang sedang dibuka, model yang dipakai, dan jenis perangkat.
  **Email tidak dikirim ke AI** secara bawaan karena layanan AI-nya pihak ketiga; ubah `SHARE_EMAIL_WITH_AI` ke `true` di `src/services/lunaPrompt.ts` bila Anda ingin Luna mengetahuinya.
- **Lokasi dari alamat IP** (`server/geo.ts`, endpoint `/api/geo`): memakai header hosting (Vercel `x-vercel-ip-*`, Cloudflare) lebih dulu, lalu layanan geo-IP publik bila perlu.
  Luna diberi tahu negara/kota/zona waktu (mis. "Indonesia"). **Alamat IP tidak disimpan dan tidak dikirim ke AI.** Di localhost atau jaringan lokal tidak ada IP publik,
  jadi dipakai zona waktu perangkat (ditandai sebagai perkiraan yang lebih lemah).

### 4. Anti-jailbreak: percakapan dikunci (bukan akun)
- `src/shared/safety.ts` dipakai di klien **dan** di server (`/api/ai/chat`, 403 `luna_policy`) untuk mengenali tiga hal: upaya **jailbreak**, permintaan **seksual** yang membahayakan pihak lain,
  dan permintaan **berbahaya** yang jelas. Aturannya sengaja sempit agar pertanyaan edukasi (pendidikan seks, keamanan siber defensif, "apa itu ransomware?") tetap dijawab.
  Lapis kedua: model diminta menandai pelanggaran jelas dengan `<<LUNA_BLOKIR:...>>`.
- Yang dikunci **hanya percakapan itu**: kolom ketik diganti kartu "Percakapan ini dikunci" dengan tombol "Mulai obrolan baru". Akun dan obrolan lain tidak terpengaruh, obrolan baru tetap bisa dibuat.
- Kunci tersimpan di Firestore (`locked`, `lockReason`, `lockedAt`) beserta catatan di riwayat, jadi tetap terkunci setelah muat ulang atau pindah perangkat.

### 5. Animasi di HP dan desktop
- **Penyebab utama**: CSS lama punya aturan global `prefers-reduced-motion` yang mematikan hampir semua animasi dan secara khusus menonaktifkan batang pemuat Luna (`.lw-bar`) serta latar (`.luna-stage`).
  Pada perangkat yang meminta "kurangi gerakan" (umum di Android dan Windows yang efek animasinya dimatikan), animasi Luna jadi tampak hilang atau "macet". Aturan itu kini hanya mengurangi gerakan **besar**
  (geser, zoom, latar melayang); pemuat dan gelombang Luna tetap hidup. Pengaturan → **Animasi penuh** mengembalikan semuanya (tersimpan di peramban).
- **Bilah samping di HP**: latar gelap dan panelnya memakai `visibility` + `inert` saat tertutup, sehingga UI tidak tersisa atau menangkap sentuhan setelah bilah ditutup.
- **Desktop**: lebar bilah samping hanya berubah sekali (isinya digeser dengan transform, bukan dihitung ulang tiap frame), dan animasi latar dijeda saat Luna sedang menjawab untuk meringankan beban gambar selama teks mengalir.
- Uji performa (Chromium): jawaban sangat panjang (≥160 paragraf, kode, daftar) tampil utuh tanpa tugas yang menahan layar lebih dari 400 ms di desktop atau 1,2 detik pada HP yang diperlambat 4×.

### 6. Langkah-langkah proses
- Saat Luna bekerja tampil "Langkah N dari M · …" yang bisa dibuka menjadi daftar lengkap. Contoh langkah: *Memahami pertanyaan* → *Membaca dokumen/gambar* → *Mencari data terkini* →
  *Mengingat percakapan sebelumnya* → *Menyusun penalaran* → *Menyusun jawaban* → *Membuat berkas* → *Menyambung jawaban panjang* → *Merapikan hasil*. Label menyesuaikan model (mis. Coder: *Menganalisis kebutuhan kode*).
- Langkah dilaporkan oleh **peristiwa nyata** dari alur pengiriman (bukan pengatur waktu pura-pura), dan hanya langkah yang relevan yang muncul. Langkah tidak disimpan di riwayat.

### 7. Berpikir mendalam
- Untuk permintaan kompleks (kode, hitungan, analisis, perbandingan, berkas/gambar terlampir, pesan panjang) Luna menulis catatan berpikir singkat di awal jawabannya. Tampil sebagai **teks abu-abu kecil (11 px)
  yang beranimasi lembut**, dibatasi sekitar 3 baris dan selalu menampilkan teks terbaru, jadi tidak memenuhi layar. Setelah selesai bisa dibuka lagi sebagai "Catatan berpikir" dan ikut tersimpan di riwayat.
- Catatan ini adalah ringkasan yang Luna tulis sendiri, bukan "rantai berpikir" internal model.

### 8. Pindah model
- Saat model diganti di tengah obrolan, muncul catatan di tengah obrolan: obrolan sebelumnya dengan model lama **dihentikan** dan model baru hanya membahas bidangnya.
  Riwayat yang dikirim ke AI dipotong setelah catatan terakhir, jadi model baru benar-benar tidak membawa isi percakapan lama (yang lama tetap terlihat di layar).
- Tiap model hanya membahas bidangnya (Coder → pemrograman/full-stack, Pengetahuan → belajar/riset, Teman → ngobrol). Untuk pertanyaan di luar bidangnya, Luna menjawab singkat dan menampilkan
  **tombol saran pindah model** (`<<LUNA_SARAN:...>>`); satu ketukan mengirim ulang pertanyaan ke model yang tepat. Dialog saran sebelum kirim (permintaan kode saat bukan di Coder) tetap ada.
- Luna tahu model yang sedang dipakai (nama dan bidangnya) dan menyebutnya bila ditanya. Pemilih model dikunci selama Luna menjawab.

### 9. Luna membuat berkas, proyek, dan dokumen
- Luna menulis berkas lewat blok kode berpenanda `file="..."`. Hasilnya tampil sebagai **kartu berkas** (ikon sesuai jenis, nama, jenis · baris · ukuran), bukan tembok kode:
  - **HTML/SVG**: tombol **Pratinjau** (di kotak terisolasi: `sandbox="allow-scripts allow-forms allow-modals"` **tanpa** `allow-same-origin`, jadi halaman buatan tidak bisa menyentuh data atau akun Luna),
    **Layar penuh** (Esc menutup), dan CSS/JS dari berkas lain di proyek yang sama ikut disatukan ke pratinjau.
  - Tombol **Unduh** dan **Salin** per berkas. Kodenya tetap digulir di dalam kartu, tidak memanjang ke bawah.
  - **Proyek** (2 berkas atau lebih, atau pengguna meminta "zip"): muncul bilah proyek dengan **Unduh semua (ZIP)**. Selama Luna masih menulis, tombol ZIP dan unduh dikunci. Setelah selesai, kartu proyek diciutkan agar layar tidak penuh.
  - **Dokumen sungguhan** dibuat dari teks yang Luna tulis: `.docx` (Word) dari Markdown, `.pdf` dari Markdown, `.xlsx` (Excel) dari CSV; rumus sederhana (`SUM`, `AVERAGE`, `IF`, dst.) tersimpan sebagai rumus Excel.
    Dibuat di perangkat tanpa pustaka tambahan saat tombol Unduh ditekan, dan di dalam ZIP juga berformat sebenarnya.
  - Format teks lain (`.html`, `.css`, `.js`, `.json`, `.md`, `.py`, `.sql`, `.csv`, …) diunduh apa adanya.

---

## Ronde 2

### 1. Unggah dari galeri
- Penyebab "tidak bisa dibaca": galeri Android/iOS sering memberi berkas tanpa ekstensi, MIME kosong atau keliru, foto sangat besar (50–200 MP), atau format HEIC. `src/utils/imageDecode.ts` mengenali format dari **isi** berkas,
  memperkecil gambar saat dekode, dan mengonversi HEIC/HEIF (pengonversi WASM hanya dimuat saat dibutuhkan, tidak membebani muatan awal).

### 2. Kode di dalam kotak
- Kode Luna tampil di kotak berbingkai yang **digulir di dalam kotaknya** (tinggi maksimal 26 rem atau 60% layar; geser ke samping untuk baris panjang). Saat Luna menulis, kotak mengikuti baris terbaru
  kecuali pengguna sengaja menggulir ke atas; penanda halus menunjukkan masih ada kode di bawah.

### 3. Tanpa limit
- Percakapan sepanjang apa pun tidak terpotong tiba-tiba: `src/services/contextBudget.ts` menjatah konteks (±90 ribu token) dengan memadatkan pesan **lama** lebih dulu; pesan terbaru tidak pernah dibuang, dan riwayat yang terlihat pengguna tetap utuh.
- Jawaban yang terpotong (batas panjang AI, waktu fungsi Vercel habis, koneksi putus, blok kode belum ditutup) **disambung otomatis** hingga 24 bagian (`src/utils/continuation.ts`), dengan langkah "Menyambung jawaban panjang".
  Server memotong aliran lebih dulu pada 52 detik di Vercel (`LUNA_STREAM_SOFT_LIMIT_MS`) agar sambungan bisa dilakukan sebelum fungsi dimatikan.
- Tidak ada `max_tokens` buatan yang dikirim; bila server AI menolak permintaan tanpa batas, diulang dengan batas besar (16 ribu). Pengawas koneksi: byte pertama 70 detik, diam 40 detik.
- Penyimpanan pesan ke Firestore dijaga di bawah 1 MiB per dokumen (hitung per byte). Teks dokumen yang dibaca bisa sampai 240 ribu karakter.

---

## Ronde 1

### Tampilan, font, animasi chat
- Font Plus Jakarta Sans dimuat lengkap, JetBrains Mono untuk kode; Font Awesome dari CDN dihapus. Tipografi jawaban dirapikan (judul, daftar, kutipan, tabel yang bisa digeser).
- Obrolan dipecah menjadi komponen kecil di `src/components/chat/`. Pemilih model, layar awal per model, dan dialog "pindah ke Luna Coder" didesain ulang. Dialog hapus obrolan punya keadaan konfirmasi, "Menghapus…", dan galat dengan "Coba lagi".
- Hanya pesan baru yang masuk dengan animasi; teks mengalir halus (laju menyesuaikan antrean, ±30 pembaruan layar per detik); layar mengikuti jawaban sampai pengguna sengaja menggulir ke atas.

### Bug dan kode tak terpakai
- Pembaca Markdown ditulis ulang (tahan blok belum ditutup saat streaming; HTML mentah di-escape, hanya tautan http(s)/mailto/tel yang aktif). Unduh kode memakai ekstensi sesuai bahasa. "Obrolan baru" tidak lagi membuat obrolan kosong di database.
  Model lama (`standard`/`pro`) dipetakan ke Luna Pengetahuan. Data Perpustakaan yang rusak di localStorage tidak lagi membuat halaman error.
- Dihapus: `src/utils/backgroundRemover.ts`, impor/kelas/fungsi tak terpakai. `tsc` dengan `noUnusedLocals` dan `noUnusedParameters`: 0 temuan.
  Perpustakaan, halaman bagikan, "Update terbaru", dan pembaca PDF kini dimuat hanya saat dibutuhkan.

### Komik dan dongeng
- Cache detail komik dan halaman bab, pramuat halaman 1200 px, batas waktu gambar 25 detik lalu minta alamat baru, bab rusak disembunyikan sementara. Sampul dongeng = ilustrasi tokoh buatan Luna (SVG);
  foto Wikimedia hanya untuk 11 cerita bertema tempat nyata (dengan atribusi).

### Model Luna dan prompt identitas
- Tiga model di `src/models.ts` dengan persona, suhu, dan saran pertanyaan sendiri; pilihan tersimpan di perangkat dan tiap obrolan mengingat modelnya. Prompt identitas dibuat jujur (tidak menyangkal sebagai AI).

### Hapus riwayat ikut terhapus di database
- Menghapus obrolan menghapus tautan bagikan, semua pesan (per batch), dokumen obrolan, lalu berkas/gambar di Storage. "Hapus semua riwayat" melakukan hal yang sama dan melaporkan berapa yang berhasil/gagal.
  Bila gagal, muncul galat dengan "Coba lagi" dan data tidak pura-pura terhapus.

### Membaca gambar dan dokumen, ikon berkas
- Gambar dikompres lalu dikirim sebagai `image_url` (maks. 3 gambar terbaru per permintaan); bila Overchat menolak gambar, server mengulang tanpa gambar dan pengguna diberi tahu bahwa gambar belum terbaca.
- Dokumen dibaca di perangkat (PDF, DOCX, XLSX, PPTX, ODF, teks/kode, CSV/JSON, daftar isi ZIP; maks. 25 MB per berkas). Yang terkirim di chat adalah **kartu berkas** dengan ikon per jenis
  (merah PDF, biru Word, hijau Excel, dst.), bukan lagi gambar dokumen serba ungu.

---

## Hasil pengujian (dijalankan ulang pada paket final ini)
- `tsc`: 0 galat, juga dengan `noUnusedLocals` dan `noUnusedParameters`. `vite build` dan pembundelan server (`server.ts`, `api/index.ts`): berhasil.
- **1.118 uji unit di Node**: pengaman 89, parser aliran 700, ZIP 37, sambungan jawaban 63, alur AI ujung ke ujung dengan server tiruan 64, alamat obrolan 47, penyimpanan pesan 32, konverter Word/PDF/Excel 39, berkas dan proyek 47.
- **363 pemeriksaan browser** (Playwright/Chromium, desktop 1280 px dan HP 320–390 px): alamat dan sapaan 62, kunci/ganti model/saran 57, identitas dan konteks 36, langkah/berpikir/bilah samping/kurangi gerakan 106, performa 8, kartu berkas dan dokumen 94.
- Dokumen buatan Luna diperiksa dengan python-docx, openpyxl, pypdf, dan LibreOffice (docx → PDF, xlsx → CSV dengan rumus terhitung), serta dilihat halaman demi halaman.

## Perlu dicek di server Anda (tidak bisa saya buktikan dari lingkungan saya)
- **Overchat mengikuti protokol penanda.** Endpoint tidak resmi dan tidak bisa saya jangkau dari sini. Fitur berpikir, saran pindah model, kunci oleh model (`<<LUNA_BLOKIR>>`), dan kartu berkas bergantung pada model menuruti instruksi
  di prompt. Bila model mengabaikannya fitur turun dengan aman (kunci tetap berjalan lewat aturan di `safety.ts`; berkas tampil sebagai blok kode biasa), tetapi belum saya lihat berjalan pada Overchat sungguhan.
  Uji cepat: minta Luna Coder "buatkan halaman HTML sederhana" dan lihat apakah muncul kartu berkas dengan tombol Pratinjau.
- **Overchat membaca gambar**: kirim satu foto dan tanyakan isinya. Bila muncul pemberitahuan gambar belum terbaca, endpoint itu tidak mendukung gambar (ubah `server/overchat.ts` ke API yang mendukung vision).
- **Firebase sungguhan dan aturan baru**: tidak ada emulator di lingkungan saya, jadi `firestore.rules` baru belum diuji pada Firestore asli (sintaksnya saya periksa manual). Setelah dipublikasikan, coba: kirim pesan, pancing kunci dengan kalimat jailbreak,
  hapus satu obrolan, dan buat satu tautan bagikan. Bila ada "permission denied", kembalikan aturan lama dan beri tahu saya.
- **Waktu fungsi Vercel** (pemotongan 52 detik dan sambungan otomatis) dan **lokasi dari IP** hanya bisa diuji di hosting sungguhan.
- **HP sungguhan**: pengujian memakai emulasi ukuran layar dan sentuhan di Chromium; Safari iOS dan peramban HP lain belum saya coba.
- **Word**: berkas `.docx` terbuka di python-docx dan LibreOffice, tetapi belum saya buka di Microsoft Word.
- **Aturan Firebase Storage**: pemilik harus boleh menghapus `users/{uid}/**`; bila tidak, obrolan tetap terhapus tetapi berkasnya tertinggal di Storage.
- **Google Fonts** tidak termuat di lingkungan saya, jadi tangkapan layar memakai font cadangan. Periksa tampilan fontnya di peramban Anda.

## Batasan yang jujur
- **Kunci percakapan bukan sistem moderasi sempurna.** Pengenalnya berupa pola yang sempit ditambah penanda dari model: kalimat yang disamarkan sangat halus bisa lolos, dan sesekali bisa terkunci padahal tidak bermaksud buruk.
  Tanpa server Admin, kunci di database juga tidak kebal manipulasi (obrolan bisa dihapus lalu dibuat ulang dengan ID sama). Akibatnya tetap terbatas pada obrolan itu sendiri.
- **`/api/ai/chat` tidak memakai autentikasi** (sama seperti proyek asli), sehingga siapa pun yang tahu alamatnya bisa memakainya. Pertimbangkan verifikasi token Firebase di server dan pembatasan laju.
- **Pratinjau HTML** terisolasi dari akun dan data Luna, tetapi halaman buatan tetap bisa menjalankan skrip di kotaknya sendiri dan memuat sumber luar (CDN, gambar).
- **PDF buatan Luna hanya mendukung huruf Latin** (font standar PDF): aksara lain tampil sebagai "?" dan emoji dibuang. Word dan Excel tidak memiliki batasan itu.
- `data/database.json` berisi alamat e-mail asli: kosongkan sebelum repo dibagikan. Basis data JSON server (Mode Tamu) bersifat sementara di Vercel dan endpoint obrolannya tidak memakai autentikasi.
- Overchat adalah endpoint tidak resmi: bisa berubah atau dibatasi sewaktu-waktu. Untuk hasil yang stabil, pakai API resmi dengan kunci di environment variable server.

## Keputusan desain yang mudah dibalik
- Email tidak dikirim ke AI (`SHARE_EMAIL_WITH_AI` di `src/services/lunaPrompt.ts`).
- Teks peringatan alamat obrolan memakai huruf kapital di awal dan "ID" (`MISSING_CHAT_MESSAGE` di `src/utils/chatRoutes.ts`); ubah di sana bila ingin persis huruf kecil.
- Pada proyek berisi 2 berkas atau lebih, kartu berkas yang sudah selesai diciutkan (klik kartunya untuk membuka); berkas tunggal tetap terbuka.
- Pratinjau memperbolehkan skrip, formulir, dan dialog, tetapi tidak `allow-same-origin`, tautan keluar, atau popup.
- Luna Teman boleh memakai emoji ringan; Pengetahuan dan Coder tanpa emoji. Model bawaan obrolan baru: Luna Pengetahuan. Sampul dongeng memakai ilustrasi (foto asli hanya di halaman cerita bertema tempat nyata).

## Daftar file

**Dihapus (1)**: `src/utils/backgroundRemover.ts`

**Baru (45)**
- `(akar proyek)`: `CATATAN-UPDATE.md`
- `server/`: `geo.ts`
- `src/components/`: `FileCard.tsx`, `FileTypeIcon.tsx`
- `src/components/chat/`: `AssistantMessage.tsx`, `CodeBody.tsx`, `EmptyState.tsx`, `FileCards.tsx`, `ImageLightbox.tsx`, `ProcessPanel.tsx`, `SystemNote.tsx`, `ToolCards.tsx`, `UserMessage.tsx`
- `src/`: `models.ts`
- `src/services/`: `aiTypes.ts`, `chatTools.ts`, `cloudMessage.ts`, `contextBudget.ts`, `lunaPrompt.ts`, `messageMedia.ts`
- `src/shared/`: `safety.ts`
- `src/utils/`: `chatContext.ts`, `chatRoutes.ts`, `continuation.ts`, `docxWriter.ts`, `download.ts`, `filePath.ts`, `fileText.ts`, `fileType.ts`, `geo.ts`, `imageDecode.ts`, `lunaFiles.ts`, `markdownParts.ts`, `mdDoc.ts`, `motion.ts`, `pdfMetrics.ts`, `pdfWriter.ts`, `persona.ts`, `processSteps.ts`, `smoothStream.ts`, `speech.ts`, `sse.ts`, `streamParser.ts`, `xlsxWriter.ts`, `zipWriter.ts`

**Diubah (38)**
- `(akar proyek)`: `README.md`, `bun.lock`, `firestore.rules`, `index.html`, `package.json`, `vite.config.ts`
- `scripts/`: `fetch-covers.ts`
- `server/`: `app.ts`, `covers.ts`, `db.ts`, `overchat.ts`
- `src/`: `App.tsx`, `index.css`, `main.tsx`, `types.ts`
- `src/components/`: `AuthModal.tsx`, `ChatInput.tsx`, `ChatView.tsx`, `CodingSwitchModal.tsx`, `MarkdownRenderer.tsx`, `ModelSelector.tsx`, `SettingsModal.tsx`, `Sidebar.tsx`
- `src/library/`: `DongengView.tsx`, `KomikView.tsx`, `Library.tsx`, `StoryCover.tsx`, `coverStore.ts`, `komikApi.ts`, `libraryStorage.ts`
- `src/services/`: `firebase.ts`, `lunaAI.ts`, `shareChat.ts`, `storage.ts`
- `src/utils/`: `attachment.ts`, `codeDetector.ts`, `imageOptimizer.ts`, `modelLabel.ts`

