/**
 * Persistent Run History & State Checkpoint Store
 * Stores completed research runs and per-node checkpoints so recruiters and engineers
 * can inspect historical runs, latency breakdowns, and verification scores.
 */

const fs = require("fs");
const path = require("path");

const DEFAULT_RUNS_PATH = path.join(__dirname, "..", "..", "data", "runs_history.json");

class RunStore {
  constructor(options = {}) {
    this.persistPath = options.persistPath || DEFAULT_RUNS_PATH;
    this.enablePersistence = options.enablePersistence !== false;
    this.maxRuns = options.maxRuns || 25;
    this.runs = [];

    if (this.enablePersistence) {
      this.loadFromDisk();
    }
  }

  loadFromDisk() {
    try {
      if (!fs.existsSync(this.persistPath)) return;
      const raw = JSON.parse(fs.readFileSync(this.persistPath, "utf8"));
      if (Array.isArray(raw.runs)) {
        this.runs = raw.runs.slice(0, this.maxRuns);
      }
    } catch (err) {
      console.warn("[RunStore] Could not read persisted runs:", err.message);
    }
  }

  saveToDisk() {
    if (!this.enablePersistence) return;
    try {
      const dir = path.dirname(this.persistPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        this.persistPath,
        JSON.stringify({ updatedAt: new Date().toISOString(), runs: this.runs }, null, 2),
        "utf8"
      );
    } catch (err) {
      console.warn("[RunStore] Failed to persist runs:", err.message);
    }
  }

  addRun(state) {
    this.runs.unshift(state);
    if (this.runs.length > this.maxRuns) {
      this.runs = this.runs.slice(0, this.maxRuns);
    }
    this.saveToDisk();
    return state;
  }

  listSummaries(limit = 15) {
    return this.runs.slice(0, limit).map(r => ({
      runId: r.runId,
      topic: r.topic,
      status: r.status,
      mode: r.mode,
      createdAt: r.createdAt,
      confidenceScore: r.synthesisResult?.confidenceScore ?? 0,
      hallucinationRisk: r.synthesisResult?.hallucinationRisk ?? "Unknown",
      retrievedDocuments: r.retrievalResult?.totalRetrieved ?? 0,
      retries: r.metrics?.retries ?? 0,
      totalDurationMs: r.metrics?.totalDurationMs ?? 0,
      totalTokens: r.metrics?.totalTokens ?? 0
    }));
  }

  getRun(runId) {
    return this.runs.find(r => r.runId === runId) || null;
  }

  clear() {
    this.runs = [];
    this.saveToDisk();
  }

  getAggregateMetrics() {
    if (this.runs.length === 0) {
      return {
        totalRuns: 0,
        successRate: 0,
        avgDurationMs: 0,
        avgConfidence: 0,
        totalRetriesTriggered: 0,
        totalTokens: 0
      };
    }

    const successes = this.runs.filter(r => r.status === "SUCCESS").length;
    const totalDuration = this.runs.reduce((s, r) => s + (r.metrics?.totalDurationMs || 0), 0);
    const totalConf = this.runs.reduce((s, r) => s + (r.synthesisResult?.confidenceScore || 0), 0);
    const totalRetries = this.runs.reduce((s, r) => s + (r.metrics?.retries || 0), 0);
    const totalTokens = this.runs.reduce((s, r) => s + (r.metrics?.totalTokens || 0), 0);

    return {
      totalRuns: this.runs.length,
      successRate: Number(((successes / this.runs.length) * 100).toFixed(1)),
      avgDurationMs: Math.round(totalDuration / this.runs.length),
      avgConfidence: Math.round(totalConf / this.runs.length),
      totalRetriesTriggered: totalRetries,
      totalTokens
    };
  }
}

const defaultRunStore = new RunStore();
defaultRunStore.RunStore = RunStore;
module.exports = defaultRunStore;
