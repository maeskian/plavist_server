import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";

let s3Client = null;

function getS3Client() {
  if (s3Client) return s3Client;

  const region = process.env.AWS_REGION;
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;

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
  const bucket = process.env.AWS_S3_BUCKET;
  if (!bucket) {
    throw new Error("AWS_S3_BUCKET is not set.");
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
  const region = process.env.AWS_REGION;

  if (process.env.AWS_S3_PUBLIC_URL) {
    return `${process.env.AWS_S3_PUBLIC_URL.replace(/\/$/, "")}/${key}`;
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

    // https://bucket.s3.region.amazonaws.com/key
    if (host.startsWith(`${bucket}.s3.`)) {
      return decodeURIComponent(url.pathname.replace(/^\//, ""));
    }

    // https://s3.region.amazonaws.com/bucket/key
    if (host.startsWith("s3.") && url.pathname.startsWith(`/${bucket}/`)) {
      return decodeURIComponent(url.pathname.slice(bucket.length + 2));
    }

    // Custom CDN base in AWS_S3_PUBLIC_URL
    const publicBase = process.env.AWS_S3_PUBLIC_URL?.replace(/\/$/, "");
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

export function isS3Configured() {
  return Boolean(
    process.env.AWS_S3_BUCKET &&
      process.env.AWS_REGION &&
      process.env.AWS_ACCESS_KEY_ID &&
      process.env.AWS_SECRET_ACCESS_KEY,
  );
}
