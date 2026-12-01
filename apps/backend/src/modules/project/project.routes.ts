import { Router } from "express";
import { requireAuth } from "../../http/middleware/require-user.ts";
import { conversationRouter } from "../conversations/conversation.routes.ts";
import { createProjectController, deleteProjectController, getProjectByIdController, getProjectsController, updateProjectController } from "./project.controller.ts";

export const projectRouter = Router();

projectRouter.use("/:projectId/conversations", conversationRouter);

projectRouter.post("/", requireAuth, createProjectController);

projectRouter.get("/", requireAuth, getProjectsController);
projectRouter.get("/:projectId", requireAuth, getProjectByIdController);

projectRouter.patch("/:projectId", requireAuth, updateProjectController);

projectRouter.delete("/:projectId", requireAuth, deleteProjectController);
