// Pipeline edit/publish routes (generate/get are on Jobs.routes).
import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  updatePipeline,
  publishPipeline,
} from "./PipelineEdit.controller.js";

const router = Router();

router.patch(
  "/:pipelineId",
  verifyToken,
  verifyRole("admin"),
  updatePipeline,
);
router.post(
  "/:pipelineId/publish",
  verifyToken,
  verifyRole("admin"),
  publishPipeline,
);

export default router;
