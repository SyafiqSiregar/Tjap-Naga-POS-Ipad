# PRODUCT.md — Kopi Tjap Naga POS

## Product Truth
- **Product Name:** Kopi Tjap Naga POS
- **Category:** Point of Sale (POS), Buku Kas, Biaya Operasional, & Analitik HPP/Profit khusus Kedai Kopi (F&B)
- **Primary Hardware Target:** iPad Air 2 (iPadOS 15.8, layar 9,7 inci `1024×768` landscape / `768×1024` portrait, RAM 2 GB) — berjalan **100% full-offline** sebagai Safari PWA (*Add to Home Screen*), juga kompatibel dengan desktop & mobile (`390×844`).
- **Printer Reality:** Printer thermal Bluetooth 58mm (**RPP / RPP02N**). Mendukung cetak multi-mode:
  1. **Web Bluetooth ESC/POS** (langsung 1 klik di browser *Bluefy* iPad jika RPP02N Dual-Mode BLE, atau Chrome Android/Desktop).
  2. **Share / Unduh Struk Gambar 58mm (PNG)** via *iOS Share Sheet* (100% offline di Safari PWA, bisa dikirim ke aplikasi printer BLE iOS atau WhatsApp pelanggan).
  3. **System Print / AirPrint (`window.print()`)** + fallback **RawBT Intent** untuk Android.

## Users & Roles
- **Kasir:** Fokus kecepatan transaksi di layar POS, filter 4 kategori menu, keranjang & diskon, numpad pembayaran, cetak/share struk, riwayat transaksi, dan pencatatan Buku Kas + pengeluaran operasional.
- **Admin / Owner:** Akses penuh ke Dashboard eksekutif (omset, breakdown 4 kategori menu, performa modal HPP & keuntungan kotor), Kelola Menu & Harga Modal, Laporan PDF/Excel, Pengaturan (Pajak, Profil Kedai/Struk, Backup & Restore JSON offline), serta Manajemen User.

## Menu Categories (100% F&B)
- `KOPI` — Kopi (Signature, Espresso-based, Kopitiam klasik)
- `NON_KOPI` — Non-Kopi (Teh, Matcha, Cokelat, Susu)
- `MAKANAN` — Makanan & Snack (Roti bakar, pastry, camilan)
- `ADD_ON` — Add-on (Extra shot, oat milk, syrup, topping)

Seluruh kategori mendukung pencatatan **Harga Modal (HPP)**, snapshot historis `costPrice` per transaksi, dan perhitungan margin kotor otomatis.

## Offline Data Safety
- Semua data disimpan secara lokal (`tjapnaga_pos_*`) tanpa ketergantungan server/internet.
- Tersedia fitur **Backup & Restore JSON** 1-klik di Pengaturan (simpan ke app *Files* iPad) untuk melindungi data dari risiko pembersihan cache iPadOS 15.
