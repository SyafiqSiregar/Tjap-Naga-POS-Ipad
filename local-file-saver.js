import { registerPlugin, Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';

const BluetoothPrinter = registerPlugin('BluetoothPrinter');

/**
 * Save text/HTML/JSON/Base64 content locally (iPadOS Safari PWA Share/Download & Android Capacitor fallback).
 * 100% Offline, no external APIs required.
 *
 * @param {string} fileName - e.g. "Rekap_Kopi_Tjap_Naga_2026-12-17.pdf" or ".xls" or ".json"
 * @param {string} fileContent - Plain text or Base64 string
 * @param {string} mimeType - e.g. "application/pdf", "application/vnd.ms-excel", "application/json"
 * @param {boolean} isBase64 - true if saving binary (like PDF or PNG base64)
 * @returns {Promise<{success: boolean, path: string, message: string}>}
 */
export async function saveFileToLocalDevice(fileName, fileContent, mimeType = 'application/vnd.ms-excel', isBase64 = false) {
  const safeFolder = 'KopiTjapNaga';

  // 1. Native Android Tablet (Capacitor MediaStore Downloads)
  if (Capacitor.isNativePlatform()) {
    try {
      const nativeRes = await BluetoothPrinter.saveFileToDownloads({
        fileName,
        content: fileContent,
        mimeType,
        isBase64: Boolean(isBase64)
      });
      if (nativeRes && nativeRes.success) {
        return {
          success: true,
          path: nativeRes.path || `Download/${safeFolder}/${fileName}`,
          message: nativeRes.message || `File berhasil disimpan: Download/${safeFolder}/${fileName}`
        };
      }
    } catch (mediaStoreErr) {
      console.warn('MediaStore saveFileToDownloads fallback to Capacitor Filesystem:', mediaStoreErr);
    }

    try {
      const writeOptions = {
        path: `${safeFolder}/${fileName}`,
        data: fileContent,
        directory: Directory.Documents,
        recursive: true
      };
      if (!isBase64) {
        writeOptions.encoding = Encoding.UTF8;
      }
      const result = await Filesystem.writeFile(writeOptions);
      return {
        success: true,
        path: result.uri || `Documents/${safeFolder}/${fileName}`,
        message: `File berhasil disimpan ke memori internal: Documents/${safeFolder}/${fileName}`
      };
    } catch (nativeErr) {
      console.warn('Capacitor Filesystem Documents failed, trying External:', nativeErr);
      try {
        const extWriteOptions = {
          path: `${safeFolder}/${fileName}`,
          data: fileContent,
          directory: Directory.External,
          recursive: true
        };
        if (!isBase64) {
          extWriteOptions.encoding = Encoding.UTF8;
        }
        const extRes = await Filesystem.writeFile(extWriteOptions);
        return {
          success: true,
          path: extRes.uri || `Files/${safeFolder}/${fileName}`,
          message: `File berhasil disimpan di memori aplikasi: ${safeFolder}/${fileName}`
        };
      } catch (extErr) {
        console.warn('Capacitor External directory also failed:', extErr);
      }
    }
  }

  // 2. Web / iPadOS 15 Safari PWA: Build Blob -> Share Sheet (if supported on iOS) or Direct Download
  try {
    let blob;
    if (isBase64) {
      const byteCharacters = atob(fileContent);
      const byteNumbers = new Array(byteCharacters.length);
      for (let i = 0; i < byteCharacters.length; i++) {
        byteNumbers[i] = byteCharacters.charCodeAt(i);
      }
      blob = new Blob([new Uint8Array(byteNumbers)], { type: mimeType });
    } else {
      blob = new Blob([fileContent], { type: `${mimeType};charset=utf-8` });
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

    return {
      success: true,
      path: `Downloads/${fileName}`,
      message: `File ${fileName} berhasil disimpan / diunduh!`
    };
  } catch (browserErr) {
    console.error('All download methods failed:', browserErr);
    throw new Error(`Gagal menyimpan file: ${browserErr.message}`);
  }
}
