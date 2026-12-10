import { auth } from './firebase';

const MIQ_DRIVE_WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbz8GfBIYetlFFK47YSgm5dfOPrQBj-uvCahUrhbb_zSEmOu8o_59jHr8hB5ik7oYv6lCQ/exec';
const MAX_DRIVE_UPLOAD_BYTES = 50 * 1024 * 1024;
const DRIVE_ALLOWED_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/jpeg',
  'image/png',
]);

export interface MiqDriveUploadResult {
  url: string;
  fileName: string;
  storagePath: string;
  size: number;
  fileId: string;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Fail tidak dapat dibaca. Sila cuba semula.'));
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      if (comma < 0) {
        reject(new Error('Format fail tidak dapat diproses.'));
        return;
      }
      resolve(result.slice(comma + 1));
    };
    reader.readAsDataURL(file);
  });
}

export async function uploadToMiqDrive(
  file: File,
  uploadType: 'discussion' | 'submission'
): Promise<MiqDriveUploadResult> {
  if (!auth.currentUser) {
    throw new Error('Sesi log masuk tamat. Sila log masuk semula.');
  }
  if (file.size > MAX_DRIVE_UPLOAD_BYTES) {
    throw new Error('Saiz fail maksimum untuk Google Drive ialah 50 MB.');
  }
  if (!DRIVE_ALLOWED_TYPES.has(file.type)) {
    throw new Error('Format fail tidak disokong. Gunakan PDF, DOC, DOCX, PPT, PPTX, JPG atau PNG.');
  }

  const idToken = await auth.currentUser.getIdToken();
  const fileData = await fileToBase64(file);
  let response: Response;

  try {
    response = await fetch(MIQ_DRIVE_WEB_APP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      redirect: 'follow',
      body: JSON.stringify({
        idToken,
        uploadType,
        fileName: file.name,
        mimeType: file.type,
        fileData,
      }),
    });
  } catch {
    throw new Error('Sambungan ke Google Drive tidak berjaya. Jika konsol memaparkan ralat CORS, kita perlu ubah kaedah komunikasi Apps Script sebelum muat naik boleh digunakan.');
  }

  if (!response.ok) {
    throw new Error('Google Drive gagal menerima fail (HTTP ' + response.status + ').');
  }

  let result: { status?: string; message?: string; fileId?: string; fileName?: string; fileUrl?: string };
  try {
    result = await response.json();
  } catch {
    throw new Error('Respons Google Drive tidak dapat dibaca. Sila cuba sekali lagi.');
  }

  if (result.status !== 'success' || !result.fileId || !result.fileUrl) {
    throw new Error(result.message || 'Google Drive tidak mengesahkan penghantaran fail.');
  }

  return {
    url: result.fileUrl,
    fileName: result.fileName || file.name,
    storagePath: 'drive:' + result.fileId,
    size: file.size,
    fileId: result.fileId,
  };
}
