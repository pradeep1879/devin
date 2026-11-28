import { Router } from "express";
import { requireAuth } from "../../middleware/auth.middleware.ts";
import { createProjectController, deleteProjectController, getProjectByIdController, getProjectsController, updateProjectController } from "./project.controller.ts";

export const projectRouter = Router();

projectRouter.post("/", requireAuth, createProjectController);

projectRouter.get("/", requireAuth, getProjectsController);
projectRouter.get("/:projectId", requireAuth, getProjectByIdController);

projectRouter.patch("/:projectId", requireAuth, updateProjectController);

projectRouter.delete("/:projectId", requireAuth, deleteProjectController);