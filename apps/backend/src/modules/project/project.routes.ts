import { Router } from "express";
import type { ErrorRequestHandler } from "express";
import {
  importGithubProject,
  createEmptyProject,
  getUserProjects,
  getProjectById,
  ProjectNotFoundError,
} from "./project.service";
import { requireAuth } from "../../http/middleware/require-user";
import { createProjectSchema, importProjectSchema, projectIdSchema } from "./project.validation";



const projectRouter = Router();

projectRouter.use(requireAuth);


projectRouter.post("/import", async (req, res) => {
  const parsed = importProjectSchema.safeParse(req.body);
  const userId = res.locals.authSession?.user.id;

  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid repository ID",
    });
  }

  const project = await importGithubProject(
    userId!,
    parsed.data.repositoryId
  );

  return res.status(201).json(project);
});

projectRouter.post("/", async (req, res) => {
  const parsed = createProjectSchema.safeParse(req.body);
  const userId = res.locals.authSession?.user.id;

  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid project name",
    });
  }

  const project = await createEmptyProject(
    userId!,
    parsed.data.name
  );

  return res.status(201).json(project);
});

projectRouter.get("/", async (req, res) => {
  const userId = res.locals.authSession?.user.id;
  const projects = await getUserProjects(userId!);

  return res.status(200).json(projects);
});


projectRouter.get("/:projectId", async (req, res) => {
  const userId = res.locals.authSession?.user.id;
  const parsed = projectIdSchema.safeParse(
    req.params.projectId
  );

  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid project ID",
    });
  }

  const project = await getProjectById(
    userId!,
    parsed.data
  );

  return res.status(200).json(project);
});

const handleProjectError: ErrorRequestHandler = (
  error,
  req,
  res,
  next
) => {
  console.error("Project error:", error.name, error.message);
  if (res.headersSent) {
    return next(error);
  }

  if (error instanceof ProjectNotFoundError) {
    res.status(404).json({
      message: error.message,
    });
    return;
  }

  res.status(500).json({
    message: "Project operation failed",
  });
};



projectRouter.use(handleProjectError);

export default projectRouter;