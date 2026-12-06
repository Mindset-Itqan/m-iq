import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  getStorage,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const PRIMARY_ADMIN_EMAIL = 'muslehapuo@gmail.com';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client is offline.');
    }
  }
}

void testConnection();

export interface UploadResult {
  url: string;
  storagePath: string;
  fileName: string;
  size: number;
}

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const ALLOWED_DOC_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
];

export function validateUploadFile(file: File, kind: 'image' | 'document' | 'any'): string | null {
  const maxBytes = 15 * 1024 * 1024; // 15 MB
  if (file.size > maxBytes) {
    return 'Saiz fail melebihi had 15 MB.';
  }
  if (kind === 'image' && !ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return 'Hanya fail imej (JPG, PNG, WEBP, GIF) dibenarkan.';
  }
  if (kind === 'document' && !ALLOWED_DOC_TYPES.includes(file.type)) {
    return 'Format dokumen disokong: PDF, DOC, DOCX, PPT, PPTX, TXT.';
  }
  if (
    kind === 'any' &&
    !ALLOWED_IMAGE_TYPES.includes(file.type) &&
    !ALLOWED_DOC_TYPES.includes(file.type)
  ) {
    return 'Jenis fail tidak disokong.';
  }
  return null;
}

const GOOGLE_DRIVE_WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbxqT85_x6Y97DHuJUfIFHSV-7a0fwHh9vUPvHGBT5V8kNOL3o2BYCqIvmSeI3Saw0JRfA/exec';
const GOOGLE_DRIVE_MAX_FILE_SIZE = 15 * 1024 * 1024;

async function postToGoogleDrive(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await fetch(GOOGLE_DRIVE_WEB_APP_URL, {
    method: 'POST',
    redirect: 'follow',
    // text/plain avoids an OPTIONS preflight; Apps Script reads the JSON body from postData.contents.
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
  });

  const responseText = await response.text();
  let result: Record<string, unknown>;
  try {
    result = JSON.parse(responseText) as Record<string, unknown>;
  } catch {
    throw new Error('Respons Google Drive tidak dapat dibaca. Semak URL Web App dan tetapan deployment.');
  }

  if (!response.ok || result.status !== 'success') {
    throw new Error(String(result.message || 'Operasi Google Drive gagal.'));
  }
  return result;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const commaIndex = dataUrl.indexOf(',');
      if (commaIndex < 0) {
        reject(new Error('Fail tidak dapat dibaca.'));
        return;
      }
      resolve(dataUrl.slice(commaIndex + 1));
    };
    reader.onerror = () => reject(new Error('Gagal membaca fail yang dipilih.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadResourceToGoogleDrive(
  file: File,
  onProgress?: (percent: number) => void
): Promise<UploadResult> {
  if (file.size > GOOGLE_DRIVE_MAX_FILE_SIZE) {
    throw new Error('Saiz fail maksimum untuk Google Drive ialah 15 MB.');
  }
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error('Sesi log masuk tamat. Sila log masuk semula.');
  if (!file.type) throw new Error('Jenis fail tidak dapat dikenal pasti. Sila pilih PDF, DOC, DOCX, PPT, PPTX, TXT atau imej.');

  onProgress?.(5);
  const fileData = await readFileAsBase64(file);
  onProgress?.(20);
  const idToken = await currentUser.getIdToken();
  const result = await postToGoogleDrive({
    action: 'upload',
    uploadType: 'resources',
    idToken,
    fileData,
    fileName: file.name,
    mimeType: file.type,
  });
  onProgress?.(100);

  const fileId = String(result.fileId || '');
  const fileUrl = String(result.fileUrl || '');
  if (!fileId || !fileUrl) throw new Error('Google Drive tidak memulangkan ID atau pautan fail.');

  return {
    url: fileUrl,
    storagePath: `drive:${fileId}`,
    fileName: String(result.fileName || file.name),
    size: file.size,
  };
}

export async function deleteResourceFromGoogleDrive(fileId: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error('Sesi log masuk tamat. Sila log masuk semula.');
  if (!fileId) return;
  const idToken = await currentUser.getIdToken();
  await postToGoogleDrive({ action: 'delete', idToken, fileId });
}

export async function uploadMediaToStorage(
  file: File,
  folder: 'topics' | 'resources' | 'covers' | 'itemu',
  onProgress?: (percent: number) => void
): Promise<UploadResult> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
  const storagePath = `miq/${folder}/${Date.now()}_${safeName}`;
  const storageRef = ref(storage, storagePath);

  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, file, {
      contentType: file.type || 'application/octet-stream',
    });
    let settled = false;
    const finishError = (error: unknown) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      reject(error);
    };
    const timeoutId = window.setTimeout(() => {
      task.cancel();
      finishError(new Error('Muat naik melebihi 60 saat. Semak sambungan internet dan Firebase Storage Rules.'));
    }, 60000);

    task.on(
      'state_changed',
      (snapshot) => {
        if (onProgress && snapshot.totalBytes > 0) {
          onProgress(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
        }
      },
      (error) => finishError(error),
      async () => {
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          if (settled) return;
          settled = true;
          window.clearTimeout(timeoutId);
          resolve({ url, storagePath, fileName: safeName, size: file.size });
        } catch (err) {
          finishError(err);
        }
      }
    );
  });
}

export async function deleteMediaFromStorage(storagePath: string): Promise<void> {
  if (!storagePath) return;
  const storageRef = ref(storage, storagePath);
  await deleteObject(storageRef);
}
