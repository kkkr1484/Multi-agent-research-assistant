/**
 * Multi-Agent AI Research Assistant - Backend Server
 * Express.js API with cyclical state-graph SSE streaming, hybrid TF-IDF/embedding
 * persistent vector storage, run history checkpoints, and observability telemetry.
 */

require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");

const orchestrator = require("./src/agents/orchestrator");
const vectorStore = require("./src/services/vectorStore");
const runStore = require("./src/services/runStore");
const logger = require("./src/services/logger");
const geminiService = require("./src/services/geminiService");

const app = express();
const PORT = process.env.PORT || 3000;
const STARTED_AT = Date.now();

app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

// =========================================================================
// HEALTH & SYSTEM TELEMETRY
// =========================================================================

app.get("/api/health", (req, res) => {
  const geminiStatus = geminiService.getStatus();
  res.json({
    status: "healthy",
    version: "2.5.0",
    engine: "AgenticResearch Multi-Agent Orchestrator",
    mode: geminiStatus.mode,
    provider: geminiStatus.provider,
    geminiConfigured: geminiStatus.configured,
    gemini: geminiStatus,
    vectorDocumentsCount: vectorStore.documents.length,
    vectorStats: vectorStore.getStats(),
    runMetrics: runStore.getAggregateMetrics(),
    uptimeSeconds: Math.round((Date.now() - STARTED_AT) / 1000),
    timestamp: new Date().toISOString()
  });
});

// =========================================================================
// RESEARCH ORCHESTRATION (SSE STREAM + REST + RUN HISTORY)
// =========================================================================

app.get("/api/research/stream", async (req, res) => {
  const topic = typeof req.query.topic === "string" ? req.query.topic.trim() : "";
  if (!topic) {
    return res.status(400).json({ error: "Topic query parameter is required." });
  }
  if (topic.length > 400) {
    return res.status(400).json({ error: "Topic must be 400 characters or fewer." });
  }

  // Server-Sent Events headers
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  if (typeof res.flushHeaders === "function") res.flushHeaders();

  const abortController = new AbortController();
  let closed = false;

  req.on("close", () => {
    closed = true;
    abortController.abort();
  });

  const sendEvent = (eventData) => {
    if (closed || res.writableEnded) return;
    res.write(`data: ${JSON.stringify(eventData)}\n\n`);
  };

  try {
    const streamDelayMs = req.query.fast === "true" ? 0 : 320;
    await orchestrator.executeResearchPipeline(topic, sendEvent, {
      streamDelayMs,
      signal: abortController.signal
    });
    if (!closed && !res.writableEnded) {
      res.write("data: [DONE]\n\n");
      res.end();
    }
  } catch (err) {
    if (!closed && !res.writableEnded) {
      sendEvent({ event: "pipeline_failed", error: err.message });
      res.write("data: [DONE]\n\n");
      res.end();
    }
  }
});

app.post("/api/research/execute", async (req, res) => {
  const topic = typeof req.body?.topic === "string" ? req.body.topic.trim() : "";
  if (!topic) {
    return res.status(400).json({ error: "Topic is required in request body." });
  }
  if (topic.length > 400) {
    return res.status(400).json({ error: "Topic must be 400 characters or fewer." });
  }

  try {
    const events = [];
    const state = await orchestrator.executeResearchPipeline(topic, (event) => {
      events.push(event);
    }, { streamDelayMs: 0 });

    res.json({
      success: true,
      state,
      eventLog: events
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

app.get("/api/research/runs", (req, res) => {
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 15));
  res.json({
    metrics: runStore.getAggregateMetrics(),
    runs: runStore.listSummaries(limit)
  });
});

app.get("/api/research/runs/:runId", (req, res) => {
  const run = runStore.getRun(req.params.runId);
  if (!run) {
    return res.status(404).json({ error: "Run not found." });
  }
  res.json(run);
});

app.delete("/api/research/runs", (req, res) => {
  runStore.clear();
  logger.info("RunStore", "Cleared persisted run history");
  res.json({ message: "Run history cleared." });
});

// =========================================================================
// VECTOR KNOWLEDGE BASE (CHROMADB-COMPATIBLE REST API)
// =========================================================================

app.get("/api/vector/documents", (req, res) => {
  const documents = vectorStore.getDocuments();
  res.json({
    total: documents.length,
    stats: vectorStore.getStats(),
    documents
  });
});

app.post("/api/vector/documents", async (req, res) => {
  const { title, content, source, tags } = req.body || {};
  if (!title || !String(title).trim() || !content || !String(content).trim()) {
    return res.status(400).json({ error: "Both title and content are required." });
  }

  try {
    let denseEmbedding = null;
    if (geminiService.isConfigured()) {
      denseEmbedding = await geminiService.embedText(`${title}\n${content}`);
    }

    const newDoc = vectorStore.addDocument({
      title: String(title).trim(),
      content: String(content).trim(),
      source: source ? String(source).trim() : "Custom Input",
      tags: tags || ["user-upload"],
      denseEmbedding
    });

    logger.info("VectorStore", "Ingested document into collection", {
      id: newDoc.id,
      title: newDoc.title,
      denseEmbedded: Boolean(denseEmbedding)
    });

    res.status(201).json({
      message: "Document indexed and persisted into vector store.",
      document: newDoc,
      stats: vectorStore.getStats()
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/vector/documents/:id", (req, res) => {
  const removed = vectorStore.deleteDocument(req.params.id);
  if (!removed) {
    return res.status(404).json({ error: "Document not found." });
  }
  logger.info("VectorStore", "Deleted document from collection", { id: req.params.id });
  res.json({
    message: "Document removed.",
    stats: vectorStore.getStats()
  });
});

app.post("/api/vector/reset", (req, res) => {
  const count = vectorStore.resetToSeed(true);
  logger.info("VectorStore", "Reset knowledge base to default seed corpus", { totalDocuments: count });
  res.json({
    message: "Knowledge base reset to default research corpus.",
    totalDocuments: count,
    stats: vectorStore.getStats()
  });
});

app.get("/api/vector/search", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const topK = Math.min(12, Math.max(1, parseInt(req.query.topK, 10) || 4));
  if (!q) {
    return res.status(400).json({ error: "Query parameter 'q' is required." });
  }

  let queryEmbedding = null;
  if (geminiService.isConfigured() && vectorStore.documents.some(d => Boolean(d.denseEmbedding))) {
    queryEmbedding = await geminiService.embedText(q);
  }

  const start = Date.now();
  const results = vectorStore.similaritySearch(q, topK, { minScore: 0, queryEmbedding });
  const durationMs = Date.now() - start;

  res.json({
    query: q,
    durationMs,
    totalCandidates: vectorStore.documents.length,
    results
  });
});

app.get("/api/vector/stats", (req, res) => {
  res.json(vectorStore.getStats());
});

// =========================================================================
// OBSERVABILITY & TELEMETRY
// =========================================================================

app.get("/api/observability/logs", (req, res) => {
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 60));
  const level = req.query.level || "ALL";
  const agent = req.query.agent || "";

  res.json({
    summary: logger.getSummary(),
    runMetrics: runStore.getAggregateMetrics(),
    gemini: geminiService.getStatus(),
    logs: logger.getLogs({ limit, level, agent })
  });
});

app.delete("/api/observability/logs", (req, res) => {
  logger.clear();
  res.json({ message: "Observability logs cleared." });
});

// Return JSON 404 for unknown API endpoints
app.use("/api", (req, res) => {
  res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.originalUrl}` });
});

// SPA fallback
app.use((req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// Global error handler
app.use((err, req, res, _next) => {
  logger.error("Server", "Unhandled request error", { error: err.message });
  res.status(500).json({ error: "Internal server error" });
});

// Start Server only when invoked directly
if (require.main === module) {
  const server = app.listen(PORT, () => {
    const status = geminiService.getStatus();
    console.log(`\n======================================================`);
    console.log(`  AgenticResearch - Multi-Agent AI Research Assistant`);
    console.log(`  URL:          http://localhost:${PORT}`);
    console.log(`  Mode:         ${status.provider}`);
    console.log(`  Vector Store: ${vectorStore.documents.length} papers (${vectorStore.vocabSize} terms)`);
    console.log(`  Run History:  ${runStore.runs.length} persisted run(s)`);
    console.log(`======================================================\n`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

module.exports = app;
