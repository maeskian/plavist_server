import multer from "multer";
import { isS3Configured, getS3ConfigStatus } from "../config/s3.config.js";
import { buildS3Key, uploadBufferToS3 } from "../services/s3.service.js";

const MAX_FILE_SIZE_MB = Number(process.env.UPLOAD_MAX_FILE_SIZE_MB || 10);
const MAX_VIDEO_SIZE_MB = Number(process.env.UPLOAD_MAX_VIDEO_SIZE_MB || 500);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_MB * 1024 * 1024 },
});

export const videoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_VIDEO_SIZE_MB * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    // What: accept real video mime OR webm/mp4 by filename.
    // Why: some browsers send empty/octet-stream for MediaRecorder blobs.
    const mime = (file.mimetype || "").toLowerCase();
    const name = (file.originalname || "").toLowerCase();
    if (mime.startsWith("video/")) return cb(null, true);
    if (name.endsWith(".webm") || name.endsWith(".mp4") || name.endsWith(".mov")) {
      return cb(null, true);
    }
    if (mime === "application/octet-stream" && (name.endsWith(".webm") || name.endsWith(".mp4"))) {
      return cb(null, true);
    }
    cb(new Error("Only video files are allowed"));
  },
});

/**
 * After multer, upload req.file buffer to S3 and set full URL on req.file.
 * @param {"logos"|"resumes"|"applications"} folder
 */
export function s3UploadMiddleware(folder) {
  return async (req, res, next) => {
    if (!req.file) return next();

    if (!isS3Configured()) {
      const status = getS3ConfigStatus();
      console.error("[s3UploadMiddleware] Missing S3 env:", status);
      return res.status(500).json({
        success: false,
        message:
          "File storage is not configured. Set AWS_S3_BUCKET (or AWS_BUCKET_NAME), AWS_REGION, AWS_ACCESS_KEY_ID, and AWS_SECRET_ACCESS_KEY on the server deployment.",
        data: { storage: status },
      });
    }

    try {
      const key = buildS3Key(folder, req.file.originalname);
      const { url } = await uploadBufferToS3({
        buffer: req.file.buffer,
        key,
        contentType: req.file.mimetype,
      });

      req.file.key = key;
      req.file.location = url;
      req.file.path = url;
      next();
    } catch (error) {
      console.error("[s3UploadMiddleware]", error);
      next(error);
    }
  };
}

export default upload;
