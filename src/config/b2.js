// Backblaze B2 through its S3-compatible API.
// Files go straight from the browser to B2 with short-lived signed URLs,
// so big videos never pass through the Render server.
import crypto from 'crypto';
import path from 'path';
import {
  S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

let client;
function s3() {
  if (!client) {
    client = new S3Client({
      endpoint: process.env.B2_ENDPOINT,
      region: process.env.B2_REGION || 'us-east-005',
      // Newer AWS SDKs add checksum headers to signed URLs; B2 does not need them.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: {
        accessKeyId: process.env.B2_KEY_ID,
        secretAccessKey: process.env.B2_APP_KEY,
      },
    });
  }
  return client;
}

const BUCKET = () => process.env.B2_BUCKET;

export function makeKey(folder, originalName) {
  const ext = path.extname(originalName || '').toLowerCase().replace(/[^.a-z0-9]/g, '');
  const id = crypto.randomBytes(12).toString('hex');
  const d = new Date();
  return `${folder}/${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${id}${ext}`;
}

export async function presignUpload(key, contentType) {
  const cmd = new PutObjectCommand({ Bucket: BUCKET(), Key: key, ContentType: contentType });
  return getSignedUrl(s3(), cmd, { expiresIn: 60 * 60 }); // 1 hour for large videos
}

export async function presignDownload(key, fileName, inline = true) {
  const safe = (fileName || 'file').replace(/["\\\r\n]/g, '');
  const cmd = new GetObjectCommand({
    Bucket: BUCKET(),
    Key: key,
    ResponseContentDisposition: `${inline ? 'inline' : 'attachment'}; filename="${safe}"`,
  });
  return getSignedUrl(s3(), cmd, { expiresIn: 60 * 30 });
}

export async function deleteObject(key) {
  try {
    await s3().send(new DeleteObjectCommand({ Bucket: BUCKET(), Key: key }));
  } catch (e) {
    console.error('B2 delete failed', key, e.message);
  }
}
