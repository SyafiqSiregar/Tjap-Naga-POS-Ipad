# DESIGN.md — Kopi Tjap Naga POS

## Surface Mode
- **Mode:** `Operate` (aplikasi kasir operasional harian di tablet iPad).
- **Principle:** Scanability, kecepatan klik, konsistensi kontrol standar, dan kenyamanan mata 8–12 jam lebih utama daripada dekorasi. *The tool disappears into the task.*

## Committed Palette (Opsi 1 — Modern Heritage Kopitiam, 60-30-10)
Kalibrasi langsung dari warna merah asli logo resmi Kopi Tjap Naga (`#B00020`).

### 60% Dominant — Calm Warm Canvas
- `--bg-color`: `#FAF7F2` (Warm Cream Canvas)
- `--surface`: `#FFFFFF` (Elevated Cards, Tables, POS Items)
- `--surface-subtle`: `#F2ECE1` (Subtle Strips, Input Fills, Table Footers)
- `--border-color`: `#E6DDD0`
- `--border-subtle`: `#F0E9DE`

### 30% Secondary — Espresso Structure & Ink
- `--sidebar-bg`: `#231A16` (Deep Espresso Rail)
- `--sidebar-border`: `#3A2C25`
- `--espresso-hover`: `#332620`
- `--text-main`: `#231A16`
- `--text-secondary`: `#5C4E47`
- `--text-muted`: `#7A6B63`
- `--text-on-sidebar`: `#FAF7F2`
- `--text-on-sidebar-muted`: `#C2B3AA`

### 10% Accent — Tjap Naga Crimson (Restrained & Functional Only)
- `--primary`: `#B00020` (Primary CTA `Bayar`, active tab/nav indicator, cart count badge)
- `--primary-hover`: `#8F001A`
- `--primary-active`: `#730015`
- `--primary-light`: `#FCECEF`
- `--primary-border`: `#F2B8C2`

### Semantic States (Terpisah Jelas dari Brand Crimson)
- **Success / Profit / Lunas:** `--success: #16795A`, `--success-light: #E6F4EE`, `--success-border: #9FD5C1`
- **Warning / Pending / Margin Tipis:** `--warning: #B45309`, `--warning-light: #FEF3C7`, `--warning-border: #FCD34D`
- **Destructive / Delete / Rugi:** `--danger: #9F1239`, `--danger-light: #FFF1F2`, `--danger-border: #FECDD3` (selalu pakai gaya *outline*/sekunder + modal konfirmasi agar tidak pernah tertukar dengan tombol primer `Bayar`).

### Category Badges (WCAG AA >= 4.5:1)
- `KOPI`: bg `#F5ECE4`, text `#5C3218`, border `#E2CEBC`
- `NON_KOPI`: bg `#E6F4EE`, text `#145A43`, border `#A7DFCA`
- `MAKANAN`: bg `#FEF3C7`, text `#92400E`, border `#FCD34D`
- `ADD_ON`: bg `#EFECE8`, text `#4A433D`, border `#D9D2C9`

## Typography & Numerals
- **Font Family:** Self-hosted `DM Sans` (`@fontsource/dm-sans`, zero CDN) dengan fallback `-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`.
- **Numerals:** Semua harga, KPI, total, dan kolom angka tabel wajib `font-variant-numeric: tabular-nums`.

## Signature Detail (1 Move)
- **Stempel Medali Kopi Tjap Naga:** Header sidebar gelap Espresso menampilkan logo naga merah original di atas medali krem hangat (`#FAF7F2`, `border-radius: 12px`) yang menghadirkan identitas cap kopitiam secara rapi, serta header struk 58mm monokrom hitam tajam.

## iPad Air 2 (iPadOS 15.8) Ergonomics & Constraints
- **Zero `@container` queries** (tidak didukung Safari 15) — gunakan `@media` + Flexbox/Grid.
- **Viewport height fallback:** `100vh` → `-webkit-fill-available` → `100dvh`, serta `env(safe-area-inset-*)`.
- **Touch targets:** Minimal `44×44px` dengan jarak ≥ `8px` antar elemen yang dapat disentuh.
- **Motion:** Transisi cepat `150–220ms`, hormati `@media (prefers-reduced-motion: reduce)`.
- **Focus:** `:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }`.
