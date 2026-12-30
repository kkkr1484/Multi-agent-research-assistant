/**
 * Automated Test Suite (Node.js built-in test runner)
 * Covers:
 *  - HybridVectorStore TF-IDF tokenization, ranking, CRUD, and JSON persistence
 *  - Dynamic grounding confidence & claim attribution
 *  - Cyclical orchestrator self-correction retry edge
 *  - Custom document ingestion directly boosting grounding score
 *  - Express REST & SSE HTTP endpoints
 */

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

process.env.NODE_ENV = "test";
// Ensure tests always run deterministically in local mode even if .env has a key
delete process.env.GEMINI_API_KEY;

const { HybridVectorStore } = require("../src/services/vectorStore");
const orchestrator = require("../src/agents/orchestrator");
const vectorStore = require("../src/services/vectorStore");
const runStore = require("../src/services/runStore");
const app = require("../server");

describe("HybridVectorStore", () => {
  const tmpFile = path.join(os.tmpdir(), `ag_vs_test_${Date.now()}.json`);

  after(() => {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  });

  it("ranks relevant documents ahead of unrelated ones via TF-IDF cosine", () => {
    const store = new HybridVectorStore({ enablePersistence: false });
    const hits = store.similaritySearch("LangGraph CrewAI cyclical state graphs", 3);
    assert.ok(hits.length >= 1);
    assert.match(hits[0].title, /LangGraph/i);
    assert.ok(hits[0].similarityScore > 0.25);
    assert.ok(hits[0].matchedTerms.includes("langgraph"));
  });

  it("persists ingested documents and supports deletion", () => {
    const store = new HybridVectorStore({ persistPath: tmpFile, enablePersistence: true });
    const added = store.addDocument({
      title: "Kubernetes Pod Autoscaling Notes",
      content: "Horizontal Pod Autoscaler scales replicas based on CPU utilization and custom Prometheus metrics.",
      source: "Internal Runbook",
      tags: ["kubernetes", "hpa", "scaling"]
    });
    assert.ok(fs.existsSync(tmpFile));

    const reloaded = new HybridVectorStore({ persistPath: tmpFile, enablePersistence: true });
    const hits = reloaded.similaritySearch("Kubernetes Prometheus autoscaling", 2);
    assert.equal(hits[0].id, added.id);

    assert.equal(reloaded.deleteDocument(added.id), true);
    assert.equal(reloaded.deleteDocument("nonexistent_id"), false);
  });
});

describe("Cyclical Multi-Agent Orchestrator", () => {
  const originalTopic = "Quantum Error Correction in Fault-Tolerant Qubits";
  let uploadedDocId = null;

  after(() => {
    if (uploadedDocId) vectorStore.deleteDocument(uploadedDocId);
    runStore.clear();
  });

  it("achieves high grounded confidence on in-domain research topics", async () => {
    const events = [];
    const state = await orchestrator.executeResearchPipeline(
      "Multi-Agent System Architectures: LangGraph vs CrewAI vs AutoGen",
      (ev) => events.push(ev),
      { streamDelayMs: 0 }
    );

    assert.equal(state.status, "SUCCESS");
    assert.equal(state.metrics.retries, 0);
    assert.ok(state.synthesisResult.confidenceScore >= 70, `expected >=70, got ${state.synthesisResult.confidenceScore}`);
    assert.ok(state.synthesisResult.claimVerifications.length >= 1);
    assert.ok(state.finalReport.markdown.includes("Research Briefing:"));
    assert.ok(events.some(e => e.event === "pipeline_completed"));
  });

  it("triggers conditional retry cycle on out-of-domain topic with low grounding", async () => {
    const events = [];
    const state = await orchestrator.executeResearchPipeline(
      originalTopic,
      (ev) => events.push(ev),
      { streamDelayMs: 0 }
    );

    assert.equal(state.status, "SUCCESS");
    assert.equal(state.metrics.retries, 1, "expected 1 conditional retry cycle");
    assert.ok(events.some(e => e.event === "cycle_triggered"), "expected cycle_triggered event");
    assert.ok(state.synthesisResult.confidenceScore < 58, "out-of-domain confidence should stay honest & low");
    assert.ok(state.edges.some(e => e.conditional && e.from === 3 && e.to === 1));
  });

  it("improves confidence immediately after ingesting a matching document", async () => {
    const doc = vectorStore.addDocument({
      title: "Quantum Error Correction in Fault-Tolerant Qubits",
      content: "Surface codes and logical qubits enable fault-tolerant quantum error correction by encoding quantum information across entangled physical qubits with syndrome measurements.",
      source: "Unit Test Paper",
      tags: ["quantum", "error-correction", "qubits", "fault-tolerant"]
    });
    uploadedDocId = doc.id;

    const state = await orchestrator.executeResearchPipeline(
      originalTopic,
      () => {},
      { streamDelayMs: 0 }
    );

    assert.ok(state.synthesisResult.confidenceScore >= 65, `expected >=65 after ingest, got ${state.synthesisResult.confidenceScore}`);
    assert.equal(state.retrievalResult.documents[0].id, uploadedDocId);
    assert.match(state.finalReport.markdown, /Quantum Error Correction/i);
  });
});

describe("HTTP REST & SSE API", () => {
  let server;
  let baseUrl;

  before(async () => {
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    runStore.clear();
    await new Promise((resolve) => server.close(resolve));
  });

  it("GET /api/health returns healthy status and mode metadata", async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, "healthy");
    assert.ok(["live", "local-engine"].includes(body.mode));
    assert.ok(body.vectorDocumentsCount >= 6);
  });

  it("POST /api/research/execute validates input and returns checkpoints", async () => {
    const bad = await fetch(`${baseUrl}/api/research/execute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: "" })
    });
    assert.equal(bad.status, 400);

    const ok = await fetch(`${baseUrl}/api/research/execute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: "Mitigating LLM Hallucinations in RAG" })
    });
    assert.equal(ok.status, 200);
    const data = await ok.json();
    assert.equal(data.success, true);
    assert.ok(Array.isArray(data.state.checkpoints));
    assert.ok(data.state.checkpoints.length >= 4);
  });

  it("GET /api/research/stream emits valid SSE lifecycle events and [DONE]", async () => {
    const res = await fetch(`${baseUrl}/api/research/stream?fast=true&topic=${encodeURIComponent("ChromaDB HNSW indexing")}`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/event-stream/);
    const text = await res.text();
    assert.ok(text.includes("pipeline_started"));
    assert.ok(text.includes("agent_completed"));
    assert.ok(text.includes("pipeline_completed"));
    assert.ok(text.includes("[DONE]"));
  });

  it("GET /api/vector/search returns cosine scores", async () => {
    const res = await fetch(`${baseUrl}/api/vector/search?q=hallucination+verification&topK=3`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(data.results.length >= 1);
    assert.equal(typeof data.results[0].similarityScore, "number");
  });

  it("returns JSON 404 for unknown API endpoints", async () => {
    const res = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.ok(body.error);
  });
});
