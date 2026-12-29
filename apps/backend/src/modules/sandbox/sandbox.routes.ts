import { Router } from "express";
import { z } from "zod";

import { requireAgent } from "../../middleware/require-agent";
import { prepareSandbox, releaseSandbox, saveSandboxWorkspace, touchSandbox } from "./sandbox.service";

const sandboxRouter = Router();

sandboxRouter.use(requireAgent);

const sandboxRequestSchema = z.object({
  conversationId: z.string().uuid(),
  runId: z.string().uuid(),
});

sandboxRouter.post("/prepare", async (req, res) => {
  const parsed = sandboxRequestSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid sandbox request",
    });
  }

  const { conversationId, runId } = parsed.data;

  const result = await prepareSandbox(
    conversationId,
    runId
  );

  return res.status(200).json(result);
});


sandboxRouter.post("/heartbeat", async (req, res) => {
  const parsed = sandboxRequestSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid sandbox request",
    });
  }

  const { conversationId, runId } = parsed.data;

  await touchSandbox(conversationId, runId);

  return res.status(200).json({
    success: true,
  });
});


sandboxRouter.post("/release", async (req, res) => {
  const parsed = sandboxRequestSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid sandbox request",
    });
  }

  const { conversationId, runId } = parsed.data;

  await releaseSandbox(conversationId, runId);

  return res.status(200).json({
    success: true,
  });
});


sandboxRouter.post("/checkpoint", async (req, res) => {
  const parsed = sandboxRequestSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid sandbox request",
    });
  }

  const { conversationId, runId } = parsed.data;

  const result = await saveSandboxWorkspace(conversationId, runId);

  res.status(200).json({ result });
})

export default sandboxRouter;