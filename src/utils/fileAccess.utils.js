import {
  getPresignedDownloadUrl,
  isS3Configured,
  parseS3KeyFromUrl,
} from "../services/s3.service.js";

/** True if value looks like a private S3 object (not legacy /uploads). */
export function isPrivateS3Ref(ref) {
  if (!ref) return false;
  const v = String(ref).trim();
  if (v.startsWith("/uploads") || v.startsWith("uploads/")) return false;
  if (v.startsWith("http") && parseS3KeyFromUrl(v)) return true;
  if (!v.startsWith("http") && v.includes("/")) return true;
  return false;
}

/**
 * Replace stored S3 key/URL with a short-lived presigned HTTPS link for browsers.
 */
export async function toDownloadableUrl(fileRef) {
  if (!fileRef || !isS3Configured() || !isPrivateS3Ref(fileRef)) {
    return fileRef;
  }
  try {
    return await getPresignedDownloadUrl(fileRef, 3600);
  } catch (err) {
    console.warn("[fileAccess] presign failed:", err.message);
    return fileRef;
  }
}

export async function enrichApplicationDoc(app) {
  const obj = app?.toObject ? app.toObject() : { ...app };
  if (obj.resume) {
    obj.resume = await toDownloadableUrl(obj.resume);
  }
  return obj;
}

export async function enrichApplicationList(apps) {
  return Promise.all(apps.map((a) => enrichApplicationDoc(a)));
}
