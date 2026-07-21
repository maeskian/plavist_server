// Storage download URL routes.

import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import { getDownloadUrl } from "./Storage.controllers.js";

const router = Router();

router.get("/download-url", verifyToken, getDownloadUrl);

export default router;
