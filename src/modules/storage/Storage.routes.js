import express from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import { getDownloadUrl } from "./Storage.controllers.js";

const router = express.Router();

router.get("/download-url", verifyToken, getDownloadUrl);

export default router;
