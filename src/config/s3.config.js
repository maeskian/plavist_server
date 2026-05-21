/** Read first non-empty env var (trimmed). Supports common naming variants. */
function envFirst(...keys) {
  for (const key of keys) {
    const value = process.env[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

export function getS3Config() {
  return {
    region: envFirst("AWS_REGION", "AWS_DEFAULT_REGION"),
    accessKeyId: envFirst("AWS_ACCESS_KEY_ID"),
    secretAccessKey: envFirst("AWS_SECRET_ACCESS_KEY"),
    bucket: envFirst("AWS_S3_BUCKET", "AWS_BUCKET_NAME", "S3_BUCKET"),
    publicUrl: envFirst("AWS_S3_PUBLIC_URL"),
  };
}

export function isS3Configured() {
  const { region, accessKeyId, secretAccessKey, bucket } = getS3Config();
  return Boolean(region && accessKeyId && secretAccessKey && bucket);
}

/** For debugging in production — never exposes secret values. */
export function getS3ConfigStatus() {
  const cfg = getS3Config();
  return {
    configured: isS3Configured(),
    region: Boolean(cfg.region),
    accessKeyId: Boolean(cfg.accessKeyId),
    secretAccessKey: Boolean(cfg.secretAccessKey),
    bucket: Boolean(cfg.bucket),
    bucketName: cfg.bucket || null,
    regionValue: cfg.region || null,
  };
}
