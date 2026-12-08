import express from "express";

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


app.post("/api/execute", (_req, res) => {
  res.status(410).json({
    success: false,
    message: "Submit a conversation message to start a queued execution.",
  });
});



app.listen(PORT, () => {
  console.log(`Agent Swarm running on port ${PORT}`);
});
