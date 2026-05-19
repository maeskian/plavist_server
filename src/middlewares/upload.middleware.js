import multer from "multer";
import {
  buildS3Key,
  uploadBufferToS3,
  isS3Configured,
} from "../services/s3.service.js";

const MAX_FILE_SIZE_MB = Number(process.env.UPLOAD_MAX_FILE_SIZE_MB || 10);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_MB * 1024 * 1024 },
});

/**
 * After multer, upload req.file buffer to S3 and set full URL on req.file.
 * @param {"logos"|"resumes"|"applications"} folder
 */
export function s3UploadMiddleware(folder) {
  return async (req, res, next) => {
    if (!req.file) return next();

    if (!isS3Configured()) {
      return res.status(500).json({
        success: false,
        message:
          "File storage is not configured. Set AWS_S3_BUCKET, AWS_REGION, AWS_ACCESS_KEY_ID, and AWS_SECRET_ACCESS_KEY.",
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
