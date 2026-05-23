import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  getObjectBufferFromS3,
  isS3Configured,
  parseS3KeyFromUrl,
} from "../services/s3.service.js";
import { withTimeout } from "./asyncTimeout.utils.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const legacyUploadDir =
  process.env.NODE_ENV === "production"
    ? "/tmp/uploads"
    : path.join(__dirname, "..", "uploads");

/** S3 key preferred; falls back to URL/path for legacy records. */
export function getUploadedFileRef(file) {
  if (!file) return "";
  return file.key || file.location || file.path || "";
}

/** Full public URL after multer + S3 middleware. */
export function getUploadedFileUrl(file) {
  return getUploadedFileRef(file);
}

function isHttpUrl(value) {
  return /^https?:\/\//i.test(String(value || ""));
}

function isLegacyLocalUpload(value) {
  const v = String(value || "");
  return v.startsWith("/uploads/") || v.startsWith("uploads/");
}

function resolveLegacyLocalPath(value) {
  const filename = path.basename(String(value).replace(/^\/uploads\//, ""));
  return path.join(legacyUploadDir, filename);
}

/**
 * Load file bytes from S3 URL/key or legacy disk path (for resume PDF parsing).
 */
export async function resolveFileBuffer(fileRef) {
  if (!fileRef) return null;

  const ref = String(fileRef).trim();

  if (isHttpUrl(ref) && isS3Configured()) {
    const key = parseS3KeyFromUrl(ref);
    if (key) {
      return withTimeout(
        getObjectBufferFromS3(key),
        30_000,
        "S3 download",
      );
    }
  }

  if (isS3Configured() && !isLegacyLocalUpload(ref)) {
    try {
      return await withTimeout(
        getObjectBufferFromS3(ref),
        30_000,
        "S3 download",
      );
    } catch (err) {
      console.warn("[fileStorage] S3 read failed:", err.message);
    }
  }

  if (isLegacyLocalUpload(ref)) {
    const localPath = resolveLegacyLocalPath(ref);
    if (fs.existsSync(localPath)) {
      return fs.readFileSync(localPath);
    }
  }

  if (fs.existsSync(ref)) {
    return fs.readFileSync(ref);
  }

  throw new Error(`Could not read file: ${ref}`);
}
