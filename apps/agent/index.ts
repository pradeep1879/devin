import express from "express";
import { internalAuth } from "./src/middleware/auth.middleware";
import { testSandboxConnection } from "./src/services/sandbox.service";

const app = express();

app.use(express.json());


app.get("/health", (req, res) => {
  res.json({
    success: true,
    service: "agent-swarm",
    status: "healthy",
  });
});

const PORT = Number(process.env.PORT) || 3006;


app.post("/api/execute", internalAuth, async (req, res) => {
  try {
    const { agentRunId, task, sandboxId } = req.body;

    if (!agentRunId || !task || !sandboxId) {
      res.status(400).json({
        success: false,
        message: "agentRunId, task and sandboxId are required",
      });
      return;
    }
    console.log("Execution request received:", {
      agentRunId,
      task,
      sandboxId,
    });

    // Agent execution will be implemented here.
    await testSandboxConnection(sandboxId, task)
  

    res.status(202).json({
      success: true,
      message: "Agent execution accepted",
      agentRunId,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Failed to start agent execution",
    });
  }
});



app.listen(PORT, () => {
  console.log(`Agent Swarm running on port ${PORT}`);
});