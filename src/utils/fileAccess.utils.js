// Turns private S3 file refs into short-lived presigned download URLs for API responses.
import {
  getPresignedDownloadUrl,
  isS3Configured,
  parseS3KeyFromUrl,
} from "../services/s3.service.js";

function isPrivateS3Ref(ref) {
  if (!ref) return false;
  const v = String(ref).trim();
  if (v.startsWith("/uploads") || v.startsWith("uploads/")) return false;
  if (v.startsWith("http") && parseS3KeyFromUrl(v)) return true;
  if (!v.startsWith("http") && v.includes("/")) return true;
  return false;
}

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
