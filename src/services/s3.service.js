import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getS3Config } from "../config/s3.config.js";

let s3Client = null;

function getS3Client() {
  if (s3Client) return s3Client;

  const { region, accessKeyId, secretAccessKey } = getS3Config();

  if (!region || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "S3 is not configured. Set AWS_REGION, AWS_ACCESS_KEY_ID, and AWS_SECRET_ACCESS_KEY.",
    );
  }

  s3Client = new S3Client({
    region,
    credentials: { accessKeyId, secretAccessKey },
  });

  return s3Client;
}

export function getS3Bucket() {
  const { bucket } = getS3Config();
  if (!bucket) {
    throw new Error(
      "S3 bucket is not set. Use AWS_S3_BUCKET or AWS_BUCKET_NAME.",
    );
  }
  return bucket;
}

function sanitizeFilename(name) {
  return String(name || "file")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 180);
}

export function buildS3Key(folder, originalName) {
  const safeFolder = String(folder || "uploads").replace(/[^a-zA-Z0-9/_-]/g, "");
  const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
  return `${safeFolder}/${unique}-${sanitizeFilename(originalName)}`;
}

/** Public URL for an object (virtual-hosted style). */
export function getPublicObjectUrl(key) {
  const bucket = getS3Bucket();
  const { region, publicUrl } = getS3Config();

  if (publicUrl) {
    return `${publicUrl.replace(/\/$/, "")}/${key}`;
  }

  return `https://${bucket}.s3.${region}.amazonaws.com/${key}`;
}

export function parseS3KeyFromUrl(urlOrKey) {
  if (!urlOrKey) return null;
  const value = String(urlOrKey).trim();

  if (!value.startsWith("http://") && !value.startsWith("https://")) {
    return value.replace(/^\//, "");
  }

  try {
    const url = new URL(value);
    const bucket = getS3Bucket();
    const host = url.hostname;

    if (host.startsWith(`${bucket}.s3.`)) {
      return decodeURIComponent(url.pathname.replace(/^\//, ""));
    }

    if (host.startsWith("s3.") && url.pathname.startsWith(`/${bucket}/`)) {
      return decodeURIComponent(url.pathname.slice(bucket.length + 2));
    }

    const { publicUrl } = getS3Config();
    const publicBase = publicUrl?.replace(/\/$/, "");
    if (publicBase && value.startsWith(publicBase)) {
      return decodeURIComponent(value.slice(publicBase.length + 1));
    }
  } catch {
    return null;
  }

  return null;
}

export async function uploadBufferToS3({
  buffer,
  key,
  contentType,
  metadata = {},
}) {
  const client = getS3Client();
  const bucket = getS3Bucket();

  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: buffer,
      ContentType: contentType || "application/octet-stream",
      Metadata: metadata,
    }),
  );

  return {
    key,
    url: getPublicObjectUrl(key),
    bucket,
  };
}

/** Time-limited HTTPS URL for private bucket objects (browser download/view). */
export async function getPresignedDownloadUrl(keyOrUrl, expiresInSeconds = 3600) {
  const key = parseS3KeyFromUrl(keyOrUrl);
  if (!key) {
    throw new Error("Invalid S3 key or URL for presign");
  }

  const client = getS3Client();
  const command = new GetObjectCommand({
    Bucket: getS3Bucket(),
    Key: key,
  });

  return getSignedUrl(client, command, { expiresIn: expiresInSeconds });
}

export async function getObjectBufferFromS3(keyOrUrl) {
  const key = parseS3KeyFromUrl(keyOrUrl);
  if (!key) {
    throw new Error("Invalid S3 key or URL");
  }

  const client = getS3Client();
  const response = await client.send(
    new GetObjectCommand({
      Bucket: getS3Bucket(),
      Key: key,
    }),
  );

  const chunks = [];
  for await (const chunk of response.Body) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export { isS3Configured } from "../config/s3.config.js";
