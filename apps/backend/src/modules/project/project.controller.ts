import type { Request, Response, NextFunction } from "express";
import { ApiError } from "../../shared/errors/application-error.ts";
import {
  createProjectSchema,
  updateProjectSchema,
} from "./project.validation.ts";
import {
  createProject,
  deleteProject,
  getProjectById,
  getProjects,
  updateProject,
} from "./project.service.ts";

export async function createProjectController(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  try {
    const userId = response.locals.authSession?.user.id;

    if (!userId) {
      throw new Error("Authenticated user not found");
    }

    const parsedInput = createProjectSchema.safeParse(request.body);
    if (!parsedInput.success) {
      throw new ApiError(
        400,
        parsedInput.error.issues[0]?.message ?? "Invalid project details",
      );
    }

    const project = await createProject(userId, parsedInput.data);

    response.status(201).json({
      success: true,
      message: "Project created successfully",
      data: project,
    });
  } catch (error) {
    next(error);
  }
}

export async function getProjectsController(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  try {
    const userId = response.locals.authSession?.user.id;

    if (!userId) {
      throw new Error("Authenticated user not found");
    }

    const projects = await getProjects(userId);

    response.status(200).json({
      success: true,
      message: "Projects fetched successfully",
      data: projects,
    });
  } catch (error) {
    next(error);
  }
}

export async function getProjectByIdController(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  try {
    const userId = response.locals.authSession?.user.id;

    if (!userId) {
      throw new Error("Authenticated user not found");
    }

    const projectId = request.params.projectId;
    if (!projectId || typeof projectId != "string") {
      throw new Error("ProjectId is not valid");
    }

    const project = await getProjectById(userId, projectId);

    response.status(200).json({
      success: true,
      message: "Project fetched successfully",
      data: project,
    });
  } catch (error) {
    next(error);
  }
}

export async function updateProjectController(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  try {
    const userId = response.locals.authSession?.user.id;

    if (!userId) {
      throw new Error("Authenticated user not found");
    }

    const projectId = request.params.projectId;
    if (!projectId || typeof projectId != "string") {
      throw new Error("ProjectId is not valid");
    }
    const input = updateProjectSchema.parse(request.body);

    const project = await updateProject(userId, projectId, input);

    response.status(200).json({
      success: true,
      message: "Project updated successfully",
      data: project,
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteProjectController(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  try {
    const userId = response.locals.authSession?.user.id;

    if (!userId) {
      throw new Error("Authenticated user not found");
    }

    const projectId = request.params.projectId;

    if (!projectId || typeof projectId != "string") {
      throw new Error("ProjectId is not valid");
    }

    await deleteProject(userId, projectId);

    response.status(200).json({
      success: true,
      message: "Project deleted successfully",
    });
  } catch (error) {
    next(error);
  }
}
