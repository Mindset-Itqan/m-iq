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

type AppsScriptUploadResponse = {
  status?: string;
  message?: string;
  fileId?: string;
  fileName?: string;
  fileUrl?: string;
};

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

/**
 * Apps Script ContentService redirects its response to googleusercontent.com.
 * Browser fetch cannot reliably read that cross-origin response even though
 * doPost has already stored the file. A form-targeted iframe plus postMessage
 * avoids that CORS response-reading failure. The Apps Script doPost must read
 * e.parameter.payload and return an HTML postMessage bridge (not JSON).
 */
function postUploadThroughAppsScript(payload: Record<string, unknown>): Promise<AppsScriptUploadResponse> {
  return new Promise((resolve, reject) => {
    const requestId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `miq-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const iframeName = `miq-drive-frame-${requestId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const iframe = document.createElement('iframe');
    iframe.name = iframeName;
    iframe.title = 'Sambungan muat naik Google Drive';
    iframe.style.display = 'none';

    const form = document.createElement('form');
    form.method = 'POST';
    form.action = MIQ_DRIVE_WEB_APP_URL;
    form.target = iframeName;
    form.style.display = 'none';

    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = 'payload';
    input.value = JSON.stringify({ ...payload, requestId });
    form.appendChild(input);

    let settled = false;
    const cleanup = () => {
      window.removeEventListener('message', handleMessage);
      window.clearTimeout(timeout);
      form.remove();
      iframe.remove();
    };
    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(message));
    };
    const handleMessage = (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow || !event.data) return;
      const data = event.data as {
        type?: string;
        requestId?: string;
        result?: AppsScriptUploadResponse;
      };
      if (data.type !== 'MIQ_DRIVE_RESPONSE' || data.requestId !== requestId) return;
      if (settled) return;
      settled = true;
      cleanup();
      resolve(data.result || {});
    };

    const timeout = window.setTimeout(() => {
      fail('Google Drive mengambil masa terlalu lama untuk memberi pengesahan. Semak folder discussion sebelum cuba hantar semula supaya fail tidak berganda.');
    }, 120000);

    window.addEventListener('message', handleMessage);
    document.body.appendChild(iframe);
    document.body.appendChild(form);
    form.submit();
  });
}

export async function uploadToMiqDrive(
  file: File,
  uploadType: 'discussion' | 'submission'
): Promise<MiqDriveUploadResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Sesi log masuk tamat. Sila log masuk semula.');
  }
  if (file.size > MAX_DRIVE_UPLOAD_BYTES) {
    throw new Error('Saiz fail maksimum untuk Google Drive ialah 50 MB.');
  }
  if (!DRIVE_ALLOWED_TYPES.has(file.type)) {
    throw new Error('Format fail tidak disokong. Gunakan PDF, DOC, DOCX, PPT, PPTX, JPG atau PNG.');
  }

  const idToken = await currentUser.getIdToken();
  const fileData = await fileToBase64(file);
  const result = await postUploadThroughAppsScript({
    action: 'upload',
    idToken,
    uploadType,
    fileName: file.name,
    mimeType: file.type,
    fileData,
  });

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
