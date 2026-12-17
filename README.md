<p align="center">
  <img src="public/tjap-naga-logo.png" width="160" alt="Logo Kopi Tjap Naga" />
</p>

<h1 align="center">Kopi Tjap Naga — Point of Sale (POS) &amp; Inventory System</h1>

<p align="center">
  Aplikasi Point of Sale (Kasir), Monitor Bahan Baku &amp; Resep (BOM), Buku Kas Laci, dan Analitik Profit HPP khusus kedai kopi <strong>Kopi Tjap Naga</strong> dengan arsitektur <strong>100% Offline-First PWA</strong>. Dioptimalkan khusus untuk perangkat tablet <strong>iPad Air 2 (iPadOS 15.8)</strong> dan kompatibel dengan desktop maupun perangkat mobile.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-iPadOS%2015%20PWA%20%7C%20Web-231A16?style=flat-square" alt="Platform" />
  <img src="https://img.shields.io/badge/Build%20Tool-Vite%208%20%2B%20Workbox%20PWA-B00020?style=flat-square" alt="Vite PWA" />
  <img src="https://img.shields.io/badge/Design-Modern%20Heritage%2060--30--10-5C4E47?style=flat-square" alt="Design System" />
  <img src="https://img.shields.io/badge/Database-Offline%20LocalStorage%20%2B%20JSON-16795A?style=flat-square" alt="Database" />
  <img src="https://img.shields.io/badge/Thermal%20Print-RPP%2058mm%20PNG%20%2F%20BLE%20%2F%20AirPrint-B45309?style=flat-square" alt="Thermal Print" />
  <img src="https://img.shields.io/badge/Version-1.0.0-B00020?style=flat-square" alt="Version" />
</p>

---

## Daftar Isi
- [Gambaran Umum](#gambaran-umum)
- [Fitur Utama](#fitur-utama)
- [Tangkapan Layar](#tangkapan-layar)
- [Kredensial Akun Awal](#kredensial-akun-awal)
- [Dukungan Printer Thermal RPP (iPadOS 15.8)](#dukungan-printer-thermal-rpp-ipados-158)
- [Teknologi yang Digunakan](#teknologi-yang-digunakan)
- [Struktur Direktori](#struktur-direktori)
- [Panduan Instalasi &amp; Menjalankan](#panduan-instalasi--menjalankan)
- [Instalasi PWA Offline di iPad Air 2](#instalasi-pwa-offline-di-ipad-air-2)
- [Dokumentasi Terkait](#dokumentasi-terkait)
- [Lisensi &amp; Hak Cipta](#lisensi--hak-cipta)

---

## Gambaran Umum

**Kopi Tjap Naga POS** dirancang untuk operasional kasir kedai kopi sehari-hari secara **100% luring (*full-offline*)** tanpa ketergantungan server cloud maupun kuota internet. Seluruh aset antarmuka, ikon, dan font `DM Sans` di-bundel secara lokal ke dalam cache *Service Worker* PWA agar tetap berjalan cepat dan responsif di **iPad Air 2 (iPadOS 15.8, RAM 2 GB, layar 9,7 inci `1024×768`)**.

Identitas visualnya mengusung palet **Modern Heritage Kopitiam (60-30-10)** yang dikalibrasi langsung dari warna stempel resmi Kopi Tjap Naga (`#FAF7F2` Warm Cream Canvas, `#231A16` Deep Espresso Sidebar, dan `#B00020` Tjap Naga Crimson). Selain transaksi kasir dan pembukuan kas harian, sistem ini memiliki **Mesin Inventori & Resep (Bill of Materials / BOM)** yang otomatis memotong bahan baku setiap kali pesanan dibayar serta menampilkan kesehatan stok lewat **Grafik Lingkaran (Donut Chart)** di Dashboard.

---

## Fitur Utama

### 1. Monitor Bahan Baku, Resep Menu (BOM) &amp; Grafik Lingkaran Dashboard
- **Dashboard Donut Chart Kesehatan Stok**: Kartu bergaya `shadcn/ui` di Dashboard menampilkan rasio status **Aman (`#16795A`)**, **Menipis (`#B45309`)**, dan **Habis (`#9F1239`)** lengkap dengan persentase sehat di tengah ring, legend klik-untuk-filter, serta daftar **Top-5 Prioritas Restok &amp; Estimasi Sisa Porsi** dengan tombol cepat `+ Restok`.
- **Database Resep &amp; Bahan Asli Kedai**: Membawa *seed* bawaan **28 bahan baku** (termasuk pemisahan dua merek *Whip Cream Cair* untuk Dirty &amp; Montblack dan *Whip Cream Bubuk* untuk Caramel &amp; Butterscotch) serta **21 menu asli Kopi Tjap Naga** dengan takaran batas atas (*upper-bound*).
- **2-Level Live POS Stock Guard &amp; Cart Guard**:
  - **Level 1 (`Menipis`)**: Kartu menu di layar kasir menampilkan lencana *Amber* (`Menipis · ~N porsi`) namun tetap dapat dipesan.
  - **Level 2 (`Habis`)**: Jika ada minimal satu bahan resep dengan sisa `< 1` porsi, kartu menu otomatis terkunci dengan label eksplisit `Habis: [Nama Bahan]`.
  - **Shared-Ingredient Cart Guard**: Mencegah *over-order* lintas menu di keranjang aktif apabila dua menu berbagi bahan yang sama (misalnya `Susu UHT` pada *Magic* dan *Latte*).
- **Potong Otomatis &amp; Rekonsiliasi Transaksi**: Checkout langsung memotong seluruh komposisi bahan resep dan mencatatnya ke log; bila transaksi diedit atau dihapus di **Riwayat Transaksi**, selisih stok otomatis dikembalikan.
- **Halaman Khusus `Bahan Baku` (3 Tab)**:
  - **Monitor Stok**: Filter status &amp; kategori, indikator progress bar, estimasi sisa porsi per bahan, modal `+ Restok` (preset cepat), serta `Opname / Waste` (dial-in espresso, tumpah, basi, atau set stok fisik aktual).
  - **Resep Menu (BOM)**: Tampilan komposisi per gelas &amp; modal Editor Resep dinamis per menu.
  - **Log Mutasi &amp; Waste**: Audit trail terperinci (`Penjualan`, `Restok`, `Waste / Opname`, `Revisi Trx`, `Hapus Trx`) yang dibatasi 500 entri terbaru agar aman terhadap limit `localStorage` Safari 15.

### 2. Kasir POS Cepat &amp; Multi-Kategori F&amp;B
- Mendukung 4 kategori F&amp;B kedai kopi: **Kopi**, **Non-Kopi**, **Makanan**, dan **Add-on**.
- Pemilihan tipe pesanan (**Dine In** dengan nomor meja, **Takeaway**, dan **Delivery**), catatan khusus per item, serta pencarian menu cepat.
- Kalkulasi otomatis subtotal, diskon (persentase atau nominal + preset cepat), dan pajak PB1 / Service Charge.
- Mendukung pembayaran **Tunai** (numpad interaktif + tombol nominal pas/pecahan cepat), **QRIS**, dan **Transfer Bank**.

### 3. Dashboard Keuangan, Analitik HPP &amp; Laba Kotor
- Pemilih tanggal operasional global untuk meninjau omset, jumlah transaksi, estimasi laba bersih, dan biaya keluar.
- Grafik SVG interaktif **Indeks Tren Penjualan &amp; Jam Sibuk** (Hari Ini vs 7 Hari Terakhir) serta **Komposisi Penjualan** (Kategori vs Metode Bayar).
- Panel **Performa Modal &amp; Keuntungan Menu**: menghitung rincian total modal (HPP), omset, dan margin kotor per menu menggunakan snapshot `costPrice` historis pada setiap transaksi.

### 4. Pembukuan Biaya Operasional &amp; Rekonsiliasi Kas Laci (Cashbook)
- Pencatatan pengeluaran kas harian (*Kas Toko* vs *Talangan Karyawan* dengan status *Pending / Lunas* reimbursement).
- **Cashbook Laci 3-Tahap**: modal awal pagi, hitung fisik uang pecahan (*Blind Count Mode*), hingga alokasi setor ke owner &amp; modal tinggal untuk shift berikutnya.
- Lembar audit kas laci siap cetak struk serta ekspor ke PDF dan Excel.

### 5. Kontrol Akses Berbasis Peran (RBAC) &amp; Backup JSON Offline
- **Administrator**: Akses penuh ke Dashboard, Kelola Menu &amp; Editor Resep BOM, Riwayat Transaksi, Biaya Operasional, Bahan Baku, Laporan Omset (PDF/Excel), Manajemen Anggota, serta Pengaturan &amp; Backup.
- **Kasir**: Layar POS, Riwayat Transaksi, Biaya Operasional, dan Monitor Stok (`Restok` &amp; `Opname / Waste`).
- **Backup &amp; Restore JSON 1-Klik**: Mencadangkan seluruh menu, bahan baku, resep BOM, log mutasi, transaksi, biaya, profil kedai/struk, dan kas laci ke berkas `.json` lokal (disimpan di aplikasi *Files* iPad) lengkap dengan meteran pemakaian kapasitas storage.

---

## Tangkapan Layar

| Dashboard Ringkasan Operasional | Monitor Kesehatan Stok (Donut Chart) |
| :---: | :---: |
| ![Dashboard Ringkasan](docs/screenshots/01-dashboard-ringkasan.png) | ![Dashboard Donut Stok](docs/screenshots/02-dashboard-donut-stok.png) |

| POS 2-Level Stock Guard | Pratinjau Struk Thermal 58mm |
| :---: | :---: |
| ![POS Stock Guard](docs/screenshots/03-pos-stock-guard.png) | ![Struk Thermal 58mm](docs/screenshots/04-struk-thermal-58mm.png) |

| Halaman Monitor Stok Bahan Baku | Editor Resep Menu (BOM) |
| :---: | :---: |
| ![Monitor Stok Bahan Baku](docs/screenshots/05-bahan-baku-monitor.png) | ![Resep Menu BOM](docs/screenshots/06-resep-bom.png) |

---

## Kredensial Akun Awal

Aplikasi menyertakan akun bawaan untuk pengujian awal:

| Peran (Role) | Username | Password / PIN | Cakupan Hak Akses |
| :--- | :--- | :--- | :--- |
| **Admin Utama** | `admin` | `admin` | Seluruh modul, Dashboard, Editor Resep BOM, Laporan, &amp; Backup |
| **Kasir** | `kasir` | `kasir` | Kasir POS, Riwayat Transaksi, Biaya Operasional, Monitor Stok &amp; Restok/Waste |

> **Catatan Keamanan:** Kata sandi/PIN operator dapat diubah atau ditambahkan kapan saja melalui menu **Manajemen Anggota** oleh akun Admin.

---

## Dukungan Printer Thermal RPP (iPadOS 15.8)

Karena Safari iPadOS 15 tidak mendukung Web Bluetooth secara langsung, modul `thermal-printer.js` menyediakan beberapa mode pencetakan untuk printer **RPP / RPP02N (58mm / 80mm)** agar tetap bisa mencetak nota dalam kondisi *offline*:

1. **Unduh / Share Gambar Struk 58mm (PNG — Rekomendasi Safari iPad):** Merender struk tajam berlogo monokrom hitam menjadi file gambar PNG 58mm melalui *iOS Share Sheet* untuk dikirim langsung ke aplikasi cetak Bluetooth RPP di iPad (atau dikirim via WhatsApp ke pelanggan).
2. **Web Bluetooth ESC/POS Langsung:** Dapat digunakan jika menjalankan aplikasi lewat browser **Bluefy** di iPadOS (untuk printer RPP Dual-Mode BLE) atau Chrome/Edge di Android &amp; Desktop.
3. **System Print / AirPrint (`window.print()`):** Mencetak layout struk bawaan melalui dialog cetak sistem.
4. **RawBT Intent:** Fallback cetak langsung untuk tablet/ponsel Android.

---

## Teknologi yang Digunakan

- **Frontend Core**: HTML5 Semantic, Modern Vanilla CSS3 (Safari 15 compatible, tanpa `@container`), JavaScript ES6+ Modules.
- **Build &amp; Offline PWA**: [Vite 8](https://vite.dev/) + `vite-plugin-pwa` (Workbox *Service Worker* dengan 45+ aset ter-precache untuk eksekusi offline penuh).
- **Tipografi &amp; Ikon Lokal**: Self-hosted `@fontsource/dm-sans` + `public/lucide.min.js` (zero CDN).
- **Dokumen &amp; Struk**: `jspdf` &amp; `jspdf-autotable` (dimuat *lazy-load* agar memori iPad 2 GB tetap ringan), `html2canvas` / Canvas 58mm PNG renderer, serta ESC/POS byte encoder (`thermal-printer.js`).
- **Penyimpanan Data**: `localStorage` terstruktur (`tjapnaga_pos_*`) dengan fitur Export/Restore JSON penuh.

---

## Struktur Direktori

```text
Tjap-Naga-POS-Ipad/
├── docs/
│   └── screenshots/          # Tangkapan layar antarmuka untuk dokumentasi
├── public/                   # Aset statis PWA, logo Kopi Tjap Naga, & lucide.min.js lokal
│   ├── apple-touch-icon.png
│   ├── pwa-192x192.png / pwa-512x512.png
│   ├── tjap-naga-logo.png
│   ├── tjap-naga-logo-light.png
│   └── tjap-naga-logo-black.png
├── .gitignore
├── DESIGN.md                 # Spesifikasi palet 60-30-10 & ergonomi iPadOS 15
├── PRODUCT.md                # Ringkasan spesifikasi produk & target perangkat
├── README.md                 # Dokumentasi utama repositori
├── index.html                # Single Page Application (Dashboard, POS, Bahan Baku, Modal)
├── inventory.js              # Mesin inventori bahan baku, BOM resep, stock guard, & log mutasi
├── local-file-saver.js       # Utilitas penyimpanan berkas lokal (JSON, PNG, PDF, XLS)
├── logo-data.js              # Asset logo Base64 untuk struk thermal & ekspor PDF
├── main.js                   # Logika utama aplikasi, state, cart, cashbook, analitik, & UI
├── package.json              # Daftar dependensi & skrip Vite
├── style.css                 # Sistem desain Modern Heritage Kopitiam & gaya shadcn/ui
├── thermal-printer.js        # Driver multi-mode printer thermal (PNG 58mm, BLE ESC/POS, RawBT)
└── vite.config.js            # Konfigurasi target Safari 15 & Workbox PWA precache
```

---

## Panduan Instalasi &amp; Menjalankan

### Prasyarat
- **Node.js** versi 18 atau lebih baru
- **NPM** versi 9 atau lebih baru

### Langkah Menjalankan Secara Lokal
1. **Clone repositori:**
   ```bash
   git clone https://github.com/SyafiqSiregar/Tjap-Naga-POS-Ipad.git
   cd Tjap-Naga-POS-Ipad
   ```

2. **Install dependensi:**
   ```bash
   npm install
   ```

3. **Jalankan server pengembangan:**
   ```bash
   npm run dev
   ```
   Buka `http://localhost:5173/` melalui browser.

4. **Build versi produksi (PWA full-offline):**
   ```bash
   npm run build
   npm run preview
   ```

---

## Instalasi PWA Offline di iPad Air 2

1. Deploy hasil build folder `dist/` ke hosting statis HTTPS (misalnya **Vercel**, **Cloudflare Pages**, atau server lokal HTTPS).
2. Buka tautan aplikasi melalui browser **Safari** di **iPad Air 2 (iPadOS 15.8)**.
3. Tunggu beberapa detik hingga *Service Worker* selesai mengunduh aset offline ke perangkat.
4. Ketuk ikon **Share** di Safari lalu pilih **Add to Home Screen** (*Tambahkan ke Layar Utama*).
5. Buka ikon **Tjap Naga** dari *Home Screen* — aplikasi akan berjalan layar penuh dan tetap berfungsi normal walaupun Wi-Fi dimatikan (**Airplane Mode**).

> **Tips Keamanan Data Offline:** Lakukan **Backup JSON** secara berkala melalui menu **Pengaturan &amp; Backup** dan simpan hasilnya ke aplikasi *Files* di iPad agar seluruh transaksi, resep, dan stok aman bila cache Safari suatu saat dibersihkan.

---

## Dokumentasi Terkait

- [Spesifikasi Produk (`PRODUCT.md`)](PRODUCT.md)
- [Panduan Desain &amp; Palet (`DESIGN.md`)](DESIGN.md)

---

## Lisensi &amp; Hak Cipta

Dikembangkan oleh **SyafiqLabs** untuk operasional **Kopi Tjap Naga**.  
Hak cipta dilindungi undang-undang.
