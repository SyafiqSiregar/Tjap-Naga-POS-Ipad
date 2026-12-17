// =======================================================
// Kopi Tjap Naga - Offline Multi-Mode Thermal Printer Driver
// Supports:
//  1. Direct Web Bluetooth BLE ESC/POS (Bluefy iPadOS 15 / Chrome Android & Desktop)
//  2. 58mm Receipt PNG Generator + iOS Share Sheet (100% Offline Safari PWA)
//  3. Native Android Bluetooth (Capacitor) & RawBT Intent fallback
//  4. System Print / AirPrint (window.print)
// =======================================================

import { registerPlugin, Capacitor } from '@capacitor/core';
import { TJAP_NAGA_LOGO_BLACK } from './logo-data.js';

const BluetoothPrinter = registerPlugin('BluetoothPrinter');

let connectedBluetoothDevice = null;
let bluetoothCharacteristic = null;

// Standard ESC/POS Constants
const ESC = '\x1b';
const GS = '\x1d';
const CMD = {
  INIT: ESC + '@',
  ALIGN_LEFT: ESC + 'a\x00',
  ALIGN_CENTER: ESC + 'a\x01',
  ALIGN_RIGHT: ESC + 'a\x02',
  BOLD_ON: ESC + 'E\x01',
  BOLD_OFF: ESC + 'E\x00',
  DOUBLE_ON: ESC + '!\x30',
  DOUBLE_OFF: ESC + '!\x00',
  FEED_3: ESC + 'd\x03',
  CUT: GS + 'V\x41\x00'
};

export function getDefaultStoreProfile() {
  return {
    name: 'KOPI TJAP NAGA',
    subtitle: 'Kopitiam & Specialty Coffee',
    address: 'Jl. Kopi Tjap Naga No. 1',
    footerNote: 'Terima kasih atas kunjungan Anda',
    socialNote: 'Follow IG: @kopitjapnaga'
  };
}

function resolveStoreProfile(storeProfile) {
  const def = getDefaultStoreProfile();
  if (!storeProfile || typeof storeProfile !== 'object') return def;
  return {
    name: (storeProfile.name || def.name).trim() || def.name,
    subtitle: (storeProfile.subtitle || '').trim(),
    address: (storeProfile.address || def.address).trim() || def.address,
    footerNote: (storeProfile.footerNote || def.footerNote).trim() || def.footerNote,
    socialNote: (storeProfile.socialNote || '').trim()
  };
}

/**
 * Format string into a fixed width 2-column receipt row
 * @param {string} leftText
 * @param {string} rightText
 * @param {number} width (32 for 58mm, 48 for 80mm)
 */
function formatTwoColumns(leftText, rightText, width = 32) {
  const maxLeft = Math.max(4, width - rightText.length - 1);
  let truncatedLeft = String(leftText || '');
  if (truncatedLeft.length > maxLeft) {
    truncatedLeft = truncatedLeft.substring(0, maxLeft);
  }
  const spaceCount = Math.max(1, width - truncatedLeft.length - rightText.length);
  return truncatedLeft + ' '.repeat(spaceCount) + rightText + '\n';
}

function formatDivider(char = '-', width = 32) {
  return char.repeat(width) + '\n';
}

/**
 * Generate ESC/POS Byte Buffer from Transaction or Cashbook Data
 */
export function generateEscPosBytes(trx, paperWidth = 32, storeProfile = null) {
  const store = resolveStoreProfile(storeProfile);
  let esc = '';

  // 1. Initialize & Center Header
  esc += CMD.INIT;
  esc += CMD.ALIGN_CENTER;
  esc += CMD.BOLD_ON + CMD.DOUBLE_ON;
  esc += `${store.name.toUpperCase()}\n`;
  esc += CMD.DOUBLE_OFF + CMD.BOLD_OFF;
  if (store.subtitle) esc += `${store.subtitle}\n`;
  if (store.address) esc += `${store.address}\n`;
  esc += formatDivider('=', paperWidth);

  if (trx.isCashbookReceipt && trx.cashbookData) {
    const cb = trx.cashbookData;
    const fmtSign = (n) => (n < 0 ? '-' : '') + Math.abs(n || 0).toLocaleString('id-ID');

    esc += CMD.ALIGN_CENTER;
    esc += CMD.BOLD_ON + 'BUKU KAS & REKAP LACI\n' + CMD.BOLD_OFF;
    esc += formatDivider('-', paperWidth);

    esc += CMD.ALIGN_LEFT;
    esc += `Tanggal: ${trx.friendlyDate || trx.date}\n`;
    esc += `Kasir  : ${trx.cashierName || 'Kasir Tjap Naga'}\n`;
    esc += formatDivider('-', paperWidth);

    esc += CMD.BOLD_ON;
    esc += formatTwoColumns('MODAL AWAL LACI', (cb.modalAwal || 0).toLocaleString('id-ID'), paperWidth);
    esc += CMD.BOLD_OFF;

    if (cb.dayExpenses && cb.dayExpenses.length > 0) {
      cb.dayExpenses.forEach((e, idx) => {
        const isPending = e.fundSource === 'KARYAWAN' && e.reimbursementStatus === 'PENDING';
        const amtStr = isPending
          ? `(${e.amount.toLocaleString('id-ID')})`
          : `-${e.amount.toLocaleString('id-ID')}`;
        esc += formatTwoColumns(`${idx + 1}. ${e.desc}`, amtStr, paperWidth);
      });
    } else {
      esc += '  (Tidak ada pengeluaran kas)\n';
    }

    esc += formatDivider('-', paperWidth);
    esc += CMD.BOLD_ON;
    esc += formatTwoColumns(
      cb.sisaModal < 0 ? 'SISA MODAL (MINUS)' : 'SISA MODAL (SURPLUS)',
      fmtSign(cb.sisaModal),
      paperWidth
    );
    esc += CMD.BOLD_OFF;
    esc += formatDivider('=', paperWidth);

    esc += formatTwoColumns('Pendapatan', (cb.pendapatan || 0).toLocaleString('id-ID'), paperWidth);
    if (cb.sisaModal !== 0) {
      esc += formatTwoColumns(
        cb.sisaModal < 0 ? 'Kurang Modal' : 'Tambah Sisa Modal',
        (cb.sisaModal > 0 ? '+' : '') + fmtSign(cb.sisaModal),
        paperWidth
      );
    }
    esc += formatTwoColumns('Online (Non-Tunai)', '-' + (cb.online || 0).toLocaleString('id-ID'), paperWidth);
    esc += formatDivider('-', paperWidth);

    esc += CMD.BOLD_ON;
    esc += formatTwoColumns('TOTAL TUNAI LACI', 'Rp ' + fmtSign(cb.totalTunai), paperWidth);
    esc += CMD.BOLD_OFF;
    esc += formatDivider('-', paperWidth);

    esc += formatTwoColumns('Save (Setor Owner)', 'Rp ' + (cb.saveOwner || 0).toLocaleString('id-ID'), paperWidth);
    esc += CMD.BOLD_ON;
    esc += formatTwoColumns('MODAL ESOK (LACI)', 'Rp ' + (cb.modalEsok || 0).toLocaleString('id-ID'), paperWidth);
    esc += CMD.BOLD_OFF;

    if (cb.selisihFisik !== null && cb.selisihFisik !== undefined) {
      esc += formatDivider('-', paperWidth);
      esc += formatTwoColumns('Hitung Fisik Laci', 'Rp ' + (cb.fisikTotal || 0).toLocaleString('id-ID'), paperWidth);
      const selLabel = cb.selisihFisik === 0 ? 'SELISIH (COCOK)' : (cb.selisihFisik > 0 ? 'SELISIH (LEBIH)' : 'SELISIH (KURANG)');
      esc += formatTwoColumns(selLabel, (cb.selisihFisik > 0 ? '+' : '') + fmtSign(cb.selisihFisik), paperWidth);
    }

    esc += CMD.ALIGN_CENTER;
    esc += formatDivider('=', paperWidth);
    esc += `Dicetak: ${trx.time || ''}\n\n`;
    esc += CMD.FEED_3;
    esc += CMD.CUT;

    const cbUint8 = new Uint8Array(esc.length);
    for (let i = 0; i < esc.length; i++) {
      cbUint8[i] = esc.charCodeAt(i) & 0xff;
    }
    return cbUint8;
  }

  // 2. Transaction Metadata (Left-aligned)
  esc += CMD.ALIGN_LEFT;
  esc += `No   : ${trx.id}\n`;
  esc += `Waktu: ${trx.date} ${trx.time}\n`;
  esc += `Kasir: ${trx.cashierName || 'Kasir Tjap Naga'}\n`;
  esc += `Tipe : ${trx.type || 'Dine In'}${trx.ref ? ' (' + trx.ref + ')' : ''}\n`;
  esc += formatDivider('-', paperWidth);

  // 3. Items List
  if (trx.items && trx.items.length > 0) {
    trx.items.forEach(item => {
      const itemTitle = `${item.name}${item.notes ? ' (' + item.notes + ')' : ''}`;
      const itemPriceStr = (item.price * item.qty).toLocaleString('id-ID');
      esc += `${itemTitle}\n`;
      esc += formatTwoColumns(`  ${item.qty} x ${item.price.toLocaleString('id-ID')}`, itemPriceStr, paperWidth);
    });
  }
  esc += formatDivider('-', paperWidth);

  // 4. Totals & Payment Summary
  esc += formatTwoColumns('Subtotal', (trx.subtotal || 0).toLocaleString('id-ID'), paperWidth);
  if (trx.discount && trx.discount > 0) {
    esc += formatTwoColumns('Diskon', '-' + trx.discount.toLocaleString('id-ID'), paperWidth);
  }
  if (trx.tax && trx.tax > 0) {
    esc += formatTwoColumns('Pajak', trx.tax.toLocaleString('id-ID'), paperWidth);
  }
  esc += formatDivider('-', paperWidth);

  esc += CMD.BOLD_ON;
  esc += formatTwoColumns('TOTAL', 'Rp ' + (trx.total || 0).toLocaleString('id-ID'), paperWidth);
  esc += CMD.BOLD_OFF;

  esc += formatTwoColumns(trx.method || 'TUNAI', (trx.paid || trx.total || 0).toLocaleString('id-ID'), paperWidth);
  if (trx.method === 'TUNAI' && trx.change !== undefined) {
    esc += formatTwoColumns('Kembalian', (trx.change || 0).toLocaleString('id-ID'), paperWidth);
  }

  // 5. Footer & Paper Feed
  esc += CMD.ALIGN_CENTER;
  esc += formatDivider('=', paperWidth);
  if (store.footerNote) esc += `${store.footerNote}\n`;
  if (store.socialNote) esc += `${store.socialNote}\n`;
  esc += '\n';
  esc += CMD.FEED_3;
  esc += CMD.CUT;

  const uint8 = new Uint8Array(esc.length);
  for (let i = 0; i < esc.length; i++) {
    uint8[i] = esc.charCodeAt(i) & 0xff;
  }
  return uint8;
}

/**
 * Convert Uint8Array to Base64 String
 */
export function uint8ArrayToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Render Receipt to crisp 58mm Monochrome PNG Blob (384px wide) for iPadOS 15 Safari PWA Share Sheet / BLE App / WhatsApp
 */
export async function renderReceiptToPngBlob(trx, storeProfile = null) {
  const store = resolveStoreProfile(storeProfile);
  const width = 384;
  const padX = 16;
  const lineH = 22;
  const fmtRp = (n) => 'Rp ' + (Math.round(n || 0)).toLocaleString('id-ID');

  // Load monochrome logo image
  const logoImg = await new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = TJAP_NAGA_LOGO_BLACK;
  });

  // Build rows to compute exact dynamic height
  const rows = [];
  if (trx.isCashbookReceipt && trx.cashbookData) {
    const cb = trx.cashbookData;
    const fmtSign = (n) => (n < 0 ? '-' : '') + 'Rp ' + Math.abs(Math.round(n || 0)).toLocaleString('id-ID');
    rows.push({ type: 'center-bold', text: 'BUKU KAS & REKAP LACI' });
    rows.push({ type: 'divider' });
    rows.push({ type: 'pair', left: 'Tanggal', right: trx.friendlyDate || trx.date || '-' });
    rows.push({ type: 'pair', left: 'Kasir', right: trx.cashierName || 'Kasir' });
    rows.push({ type: 'divider' });
    rows.push({ type: 'pair-bold', left: 'Modal Awal Laci', right: fmtRp(cb.modalAwal) });
    (cb.dayExpenses || []).forEach((e, i) => {
      rows.push({ type: 'pair', left: `${i + 1}. ${e.desc}`.slice(0, 24), right: '-' + fmtRp(e.amount) });
    });
    rows.push({ type: 'divider' });
    rows.push({ type: 'pair-bold', left: 'Sisa Modal', right: fmtSign(cb.sisaModal) });
    rows.push({ type: 'pair', left: 'Pendapatan', right: fmtRp(cb.pendapatan) });
    rows.push({ type: 'pair', left: 'Non-Tunai', right: '-' + fmtRp(cb.online) });
    rows.push({ type: 'divider' });
    rows.push({ type: 'pair-bold', left: 'TOTAL TUNAI LACI', right: fmtSign(cb.totalTunai) });
    rows.push({ type: 'pair', left: 'Setor Owner', right: fmtRp(cb.saveOwner) });
    rows.push({ type: 'pair-bold', left: 'Modal Esok', right: fmtRp(cb.modalEsok) });
  } else {
    rows.push({ type: 'pair', left: 'No. Struk', right: trx.id || '-' });
    rows.push({ type: 'pair', left: 'Waktu', right: `${trx.date || ''} ${trx.time || ''}`.trim() });
    rows.push({ type: 'pair', left: 'Kasir', right: trx.cashierName || 'Kasir' });
    rows.push({ type: 'pair', left: 'Tipe', right: `${trx.type || 'Dine In'}${trx.ref ? ' (' + trx.ref + ')' : ''}`.slice(0, 24) });
    rows.push({ type: 'divider' });
    (trx.items || []).forEach(item => {
      const title = `${item.name}${item.notes ? ' (' + item.notes + ')' : ''}`;
      rows.push({ type: 'left-bold', text: title.slice(0, 34) });
      rows.push({ type: 'pair', left: `  ${item.qty} x ${(item.price || 0).toLocaleString('id-ID')}`, right: fmtRp((item.price || 0) * (item.qty || 1)) });
    });
    rows.push({ type: 'divider' });
    rows.push({ type: 'pair', left: 'Subtotal', right: fmtRp(trx.subtotal) });
    if (trx.discount > 0) rows.push({ type: 'pair', left: 'Diskon', right: '-' + fmtRp(trx.discount) });
    if (trx.tax > 0) rows.push({ type: 'pair', left: 'Pajak', right: fmtRp(trx.tax) });
    rows.push({ type: 'divider' });
    rows.push({ type: 'pair-total', left: 'TOTAL', right: fmtRp(trx.total) });
    rows.push({ type: 'pair', left: trx.method || 'TUNAI', right: fmtRp(trx.paid || trx.total) });
    if (trx.method === 'TUNAI' && trx.change !== undefined) {
      rows.push({ type: 'pair', left: 'Kembalian', right: fmtRp(trx.change) });
    }
  }

  const logoDrawH = logoImg ? 96 : 0;
  const headerH = 24 + logoDrawH + 62;
  const bodyH = rows.reduce((acc, r) => acc + (r.type === 'divider' ? 14 : (r.type === 'pair-total' ? 30 : lineH)), 0);
  const footerH = 66;
  const totalH = headerH + bodyH + footerH;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalH;
  const ctx = canvas.getContext('2d');

  // Crisp thermal white background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, totalH);
  ctx.fillStyle = '#111111';

  let y = 18;
  if (logoImg) {
    const drawW = Math.round(logoImg.width * (logoDrawH / logoImg.height));
    ctx.drawImage(logoImg, Math.round((width - drawW) / 2), y, drawW, logoDrawH);
    y += logoDrawH + 10;
  }

  ctx.textAlign = 'center';
  ctx.font = 'bold 17px monospace';
  ctx.fillText(store.name.toUpperCase(), width / 2, y);
  y += 18;
  ctx.font = '12px monospace';
  if (store.address) {
    ctx.fillText(store.address.slice(0, 42), width / 2, y);
    y += 16;
  }
  ctx.fillText('================================', width / 2, y + 4);
  y += 20;

  rows.forEach(r => {
    if (r.type === 'divider') {
      ctx.textAlign = 'center';
      ctx.font = '12px monospace';
      ctx.fillText('--------------------------------', width / 2, y);
      y += 14;
      return;
    }
    if (r.type === 'center-bold') {
      ctx.textAlign = 'center';
      ctx.font = 'bold 14px monospace';
      ctx.fillText(r.text, width / 2, y);
      y += lineH;
      return;
    }
    if (r.type === 'left-bold') {
      ctx.textAlign = 'left';
      ctx.font = 'bold 13px monospace';
      ctx.fillText(r.text, padX, y);
      y += lineH;
      return;
    }
    if (r.type === 'pair-total') {
      ctx.font = 'bold 16px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(r.left, padX, y + 2);
      ctx.textAlign = 'right';
      ctx.fillText(r.right, width - padX, y + 2);
      y += 30;
      return;
    }
    ctx.font = r.type === 'pair-bold' ? 'bold 13px monospace' : '13px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(String(r.left || ''), padX, y);
    ctx.textAlign = 'right';
    ctx.fillText(String(r.right || ''), width - padX, y);
    y += lineH;
  });

  ctx.textAlign = 'center';
  ctx.font = '12px monospace';
  ctx.fillText('================================', width / 2, y + 4);
  y += 22;
  if (store.footerNote) {
    ctx.fillText(store.footerNote.slice(0, 42), width / 2, y);
    y += 16;
  }
  if (store.socialNote) {
    ctx.fillText(store.socialNote.slice(0, 42), width / 2, y);
  }

  return await new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('Gagal merender gambar struk 58mm.'));
    }, 'image/png');
  });
}

/**
 * Share or Download 58mm Receipt Image (100% Offline iPadOS 15 Safari PWA Friendly)
 */
export async function shareReceiptImage(trx, storeProfile = null) {
  const blob = await renderReceiptToPngBlob(trx, storeProfile);
  const fileName = `Struk_${(trx.id || 'KopiTjapNaga').replace(/[^a-zA-Z0-9_-]/g, '')}.png`;
  const file = new File([blob], fileName, { type: 'image/png' });

  // Prefer native iOS/iPadOS Share Sheet if file sharing is supported
  if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({
        title: `Struk ${trx.id || 'Kopi Tjap Naga'}`,
        files: [file]
      });
      return { mode: 'share', fileName };
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return { mode: 'cancelled', fileName };
      }
      // Fall through to direct download
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return { mode: 'download', fileName };
}

/**
 * Connect/Select Bluetooth Thermal Printer
 * Supports Native Android Bluetooth (Capacitor) & Web Bluetooth BLE (Bluefy iPad / Chrome)
 */
export async function connectBluetoothPrinter() {
  if (Capacitor.isNativePlatform()) {
    const res = await BluetoothPrinter.listPairedDevices();
    const list = res.devices || [];
    if (list.length === 0) {
      throw new Error('Tidak ada printer Bluetooth yang tersambung (paired). Buka Pengaturan Bluetooth perangkat dan pasangkan printer thermal terlebih dahulu.');
    }

    const target = list.find(d => {
      const n = (d.name || '').toLowerCase();
      return n.includes('print') || n.includes('pos') || n.includes('rpp') ||
             n.includes('mtp') || n.includes('58') || n.includes('80') ||
             n.includes('xp') || n.includes('vsc') || n.includes('panda') ||
             n.includes('eppos') || n.includes('thermal') || n.includes('bt');
    }) || list[0];

    localStorage.setItem('tjapnaga_thermal_printer_mac', target.address);
    localStorage.setItem('tjapnaga_thermal_printer_name', target.name || 'Printer Thermal');
    return target.name || target.address;
  }

  // Web Bluetooth BLE (Bluefy on iPadOS 15 or Chrome on Android/Desktop)
  if (!navigator.bluetooth) {
    throw new Error('Safari iPadOS tidak mendukung Web Bluetooth langsung. Gunakan tombol "Share PNG 58mm" (ke app printer BLE / WA) atau buka aplikasi via browser Bluefy.');
  }

  try {
    const device = await navigator.bluetooth.requestDevice({
      optionalServices: [
        '000018f0-0000-1000-8000-00805f9b34fb',
        'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
        '49535343-fe7d-4ae5-8fa9-9fafd205e455',
        '0000ffe0-0000-1000-8000-00805f9b34fb',
        '0000ff00-0000-1000-8000-00805f9b34fb'
      ],
      acceptAllDevices: true
    });

    const server = await device.gatt.connect();
    connectedBluetoothDevice = device;

    const services = await server.getPrimaryServices();
    for (const service of services) {
      const characteristics = await service.getCharacteristics();
      for (const char of characteristics) {
        if (char.properties.write || char.properties.writeWithoutResponse) {
          bluetoothCharacteristic = char;
          break;
        }
      }
      if (bluetoothCharacteristic) break;
    }

    if (!bluetoothCharacteristic) {
      throw new Error('Tidak dapat menemukan jalur tulis (write characteristic) pada printer BLE ini.');
    }

    return device.name || 'Printer Bluetooth BLE';
  } catch (err) {
    if (err.name === 'NotFoundError') {
      throw new Error('Pencarian printer dibatalkan.');
    }
    throw err;
  }
}

/**
 * Print Directly to Connected Bluetooth Device
 */
export async function printDirectBluetooth(trx, paperWidth = 32, storeProfile = null) {
  const bytes = generateEscPosBytes(trx, paperWidth, storeProfile);

  if (Capacitor.isNativePlatform()) {
    const base64Data = uint8ArrayToBase64(bytes);
    const savedMac = localStorage.getItem('tjapnaga_thermal_printer_mac') || null;

    const res = await BluetoothPrinter.printRaw({
      data: base64Data,
      address: savedMac
    });

    if (res && res.deviceName) {
      localStorage.setItem('tjapnaga_thermal_printer_name', res.deviceName);
    }
    return res.deviceName || 'Printer Thermal';
  }

  if (!bluetoothCharacteristic) {
    await connectBluetoothPrinter();
  }

  if (!bluetoothCharacteristic) {
    throw new Error('Printer Bluetooth belum terhubung.');
  }

  // Smaller 180-byte chunks for maximum stability on iPadOS Bluefy BLE & RPP02N buffers
  const CHUNK_SIZE = 180;
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.slice(i, i + CHUNK_SIZE);
    if (bluetoothCharacteristic.writeValueWithoutResponse) {
      await bluetoothCharacteristic.writeValueWithoutResponse(chunk);
    } else {
      await bluetoothCharacteristic.writeValue(chunk);
    }
    await new Promise(r => setTimeout(r, 35));
  }
  return (connectedBluetoothDevice && connectedBluetoothDevice.name) || 'Printer BLE';
}

/**
 * Print via Universal Android POS Intent (RawBT Protocol)
 */
export function printViaRawBtIntent(trx, paperWidth = 32, storeProfile = null) {
  const bytes = generateEscPosBytes(trx, paperWidth, storeProfile);
  const base64Data = uint8ArrayToBase64(bytes);
  const rawBtUrl = `rawbt:data:base64,${base64Data}`;
  window.location.href = rawBtUrl;
}

/**
 * Trigger Native PrintManager or AirPrint / window.print()
 */
export async function printViaSystemWebView(jobName = 'Kopi_Tjap_Naga_Struk') {
  if (Capacitor.isNativePlatform()) {
    await BluetoothPrinter.printSystemWebView({ jobName });
    return;
  }
  window.print();
}
