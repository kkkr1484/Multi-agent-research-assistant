/**
 * Multi-Agent Cyclical Orchestrator (LangGraph-style StateGraph)
 * Coordinates 4 specialized agents with:
 *  - Isolated per-node checkpoint recording (input/output/latency/tokens)
 *  - Conditional self-correction edge (Node 3 -> Node 1) when grounding is weak
 *  - Real-time SSE event emission & AbortSignal cancellation
 *  - Persistent run history storage
 */

const coordinatorAgent = require("./coordinatorAgent");
const retrieverAgent = require("./retrieverAgent");
const synthesizerAgent = require("./synthesizerAgent");
const reportAgent = require("./reportAgent");
const geminiService = require("../services/geminiService");
const runStore = require("../services/runStore");
const logger = require("../services/logger");

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class MultiAgentOrchestrator {
  constructor() {
    this.confidenceThreshold = 58;
    this.maxRetries = 1;
  }

  async executeResearchPipeline(topic, onEvent = () => {}, options = {}) {
    const cleanTopic = String(topic || "").trim();
    if (!cleanTopic) {
      throw new Error("Research topic cannot be empty.");
    }

    const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const pipelineStartTime = Date.now();
    const streamDelayMs = typeof options.streamDelayMs === "number" ? options.streamDelayMs : 0;
    const signal = options.signal || null;
    const maxRetries = typeof options.maxRetries === "number" ? options.maxRetries : this.maxRetries;

    const assertNotAborted = () => {
      if (signal && signal.aborted) {
        const err = new Error("Pipeline cancelled by client disconnect.");
        err.code = "ABORTED";
        throw err;
      }
    };

    const state = {
      runId,
      topic: cleanTopic,
      status: "RUNNING",
      mode: geminiService.isConfigured() ? "live" : "local-engine",
      createdAt: new Date().toISOString(),
      step: 0,
      coordinatorPlan: null,
      retrievalResult: null,
      synthesisResult: null,
      finalReport: null,
      checkpoints: [],
      edges: [],
      metrics: {
        startTime: pipelineStartTime,
        totalDurationMs: 0,
        agentsExecuted: 0,
        retries: 0,
        totalTokens: 0,
        perAgentLatencyMs: {}
      }
    };

    logger.info("Orchestrator", "Initiating multi-agent research pipeline", {
      runId,
      topic: cleanTopic,
      mode: state.mode
    });

    const emit = (event, data = {}) => {
      if (signal && signal.aborted) return;
      onEvent({
        event,
        runId,
        timestamp: new Date().toISOString(),
        ...data
      });
    };

    const recordCheckpoint = (agentIndex, result, attempt, inputSummary) => {
      const checkpoint = {
        step: state.checkpoints.length + 1,
        agentIndex,
        agentName: result.agent,
        role: result.role,
        attempt,
        mode: result.mode,
        durationMs: result.durationMs,
        tokens: result.tokens,
        timestamp: new Date().toISOString(),
        inputSummary,
        output: result.output
      };
      state.checkpoints.push(checkpoint);
      state.metrics.agentsExecuted++;
      state.metrics.totalTokens += result.tokens?.totalTokens || 0;
      state.metrics.perAgentLatencyMs[agentIndex] =
        (state.metrics.perAgentLatencyMs[agentIndex] || 0) + (result.durationMs || 0);
      return checkpoint;
    };

    try {
      emit("pipeline_started", {
        topic: cleanTopic,
        mode: state.mode,
        provider: geminiService.getStatus().provider,
        message: `Initialized 4-agent state graph (${geminiService.isConfigured() ? "Live Gemini Mode" : "Local TF-IDF Engine"}).`
      });

      let attempt = 1;
      let retryContext = {};
      let minScore = 0.08;

      while (true) {
        assertNotAborted();

        // -----------------------------------------------------------
        // NODE 1: Coordinator Agent (Decomposition / Refinement)
        // -----------------------------------------------------------
        state.step = 1;
        emit("agent_started", {
          agentIndex: 1,
          agentName: coordinatorAgent.name,
          role: coordinatorAgent.role,
          attempt,
          message: attempt > 1
            ? `Refinement pass #${attempt}: broadening search sub-queries...`
            : "Decomposing research prompt into semantic sub-queries..."
        });
        if (streamDelayMs) await delay(streamDelayMs);
        assertNotAborted();

        const coordinatorOutput = await coordinatorAgent.run(cleanTopic, {
          attempt,
          ...retryContext
        });
        state.coordinatorPlan = coordinatorOutput.output;
        const cp1 = recordCheckpoint(1, coordinatorOutput, attempt, { topic: cleanTopic, attempt, ...retryContext });

        emit("agent_completed", {
          agentIndex: 1,
          agentName: coordinatorAgent.name,
          attempt,
          mode: coordinatorOutput.mode,
          durationMs: coordinatorOutput.durationMs,
          tokens: coordinatorOutput.tokens,
          summary: `${attempt > 1 ? "Refined" : "Formulated"} ${coordinatorOutput.output.searchQueries.length} sub-queries.`,
          data: coordinatorOutput.output,
          checkpoint: cp1
        });
        state.edges.push({ from: 1, to: 2, attempt, label: "sub-queries" });

        // -----------------------------------------------------------
        // NODE 2: Retrieval Agent (Hybrid Vector Search)
        // -----------------------------------------------------------
        assertNotAborted();
        state.step = 2;
        emit("agent_started", {
          agentIndex: 2,
          agentName: retrieverAgent.name,
          role: retrieverAgent.role,
          attempt,
          message: attempt > 1
            ? `Re-querying vector store with relaxed threshold (${minScore})...`
            : "Executing TF-IDF + bigram cosine similarity queries..."
        });
        if (streamDelayMs) await delay(streamDelayMs);
        assertNotAborted();

        const retrievalOutput = await retrieverAgent.run(state.coordinatorPlan.searchQueries, {
          minScore,
          topK: attempt > 1 ? 4 : 3
        });
        state.retrievalResult = retrievalOutput.output;
        const cp2 = recordCheckpoint(2, retrievalOutput, attempt, {
          queries: state.coordinatorPlan.searchQueries,
          minScore
        });

        emit("agent_completed", {
          agentIndex: 2,
          agentName: retrieverAgent.name,
          attempt,
          mode: retrievalOutput.mode,
          durationMs: retrievalOutput.durationMs,
          tokens: retrievalOutput.tokens,
          summary: `Retrieved ${retrievalOutput.output.totalRetrieved} grounded source(s) (top sim: ${retrievalOutput.output.maxSimilarity}).`,
          data: {
            totalRetrieved: retrievalOutput.output.totalRetrieved,
            avgSimilarity: retrievalOutput.output.avgSimilarity,
            maxSimilarity: retrievalOutput.output.maxSimilarity,
            groundedSources: retrievalOutput.output.groundedSources
          },
          checkpoint: cp2
        });
        state.edges.push({ from: 2, to: 3, attempt, label: "passages" });

        // -----------------------------------------------------------
        // NODE 3: Synthesizer & Fact-Checker (Adversarial Guardrail)
        // -----------------------------------------------------------
        assertNotAborted();
        state.step = 3;
        emit("agent_started", {
          agentIndex: 3,
          agentName: synthesizerAgent.name,
          role: synthesizerAgent.role,
          attempt,
          message: "Cross-checking candidate claims against retrieved source passages..."
        });
        if (streamDelayMs) await delay(streamDelayMs);
        assertNotAborted();

        const synthesisOutput = await synthesizerAgent.run(
          cleanTopic,
          state.coordinatorPlan,
          state.retrievalResult.documents
        );
        state.synthesisResult = synthesisOutput.output;
        const cp3 = recordCheckpoint(3, synthesisOutput, attempt, {
          documentsCount: state.retrievalResult.documents.length
        });

        emit("agent_completed", {
          agentIndex: 3,
          agentName: synthesizerAgent.name,
          attempt,
          mode: synthesisOutput.mode,
          durationMs: synthesisOutput.durationMs,
          tokens: synthesisOutput.tokens,
          summary: `Confidence: ${synthesisOutput.output.confidenceScore}% | Risk: ${synthesisOutput.output.hallucinationRisk}`,
          data: {
            confidenceScore: synthesisOutput.output.confidenceScore,
            hallucinationRisk: synthesisOutput.output.hallucinationRisk,
            claimCount: synthesisOutput.output.claimVerifications?.length || 0,
            verificationNotes: synthesisOutput.output.verificationNotes,
            uncoveredTerms: synthesisOutput.output.uncoveredTerms
          },
          checkpoint: cp3
        });

        // Conditional Self-Correction Edge (Node 3 -> Node 1)
        const shouldRetry =
          attempt <= maxRetries &&
          (state.synthesisResult.confidenceScore < this.confidenceThreshold ||
            state.retrievalResult.totalRetrieved === 0);

        if (shouldRetry) {
          state.metrics.retries++;
          state.edges.push({
            from: 3,
            to: 1,
            attempt,
            conditional: true,
            label: `low confidence (${state.synthesisResult.confidenceScore}%) -> refine`
          });

          logger.warn("Orchestrator", "Conditional retry edge triggered", {
            runId,
            confidenceScore: state.synthesisResult.confidenceScore,
            threshold: this.confidenceThreshold,
            nextAttempt: attempt + 1
          });

          emit("cycle_triggered", {
            fromAgent: 3,
            toAgent: 1,
            attempt,
            nextAttempt: attempt + 1,
            reason: `Confidence ${state.synthesisResult.confidenceScore}% is below threshold (${this.confidenceThreshold}%). Routing back to Coordinator to broaden retrieval.`
          });

          retryContext = {
            previousConfidence: state.synthesisResult.confidenceScore,
            uncoveredTerms: state.synthesisResult.uncoveredTerms || []
          };
          minScore = 0.03; // Relax threshold on refinement pass
          attempt++;
          if (streamDelayMs) await delay(Math.round(streamDelayMs * 1.1));
          continue;
        }

        state.edges.push({ from: 3, to: 4, attempt, label: "verified claims" });
        break;
      }

      // -----------------------------------------------------------
      // NODE 4: Report Generator Agent (Publication)
      // -----------------------------------------------------------
      assertNotAborted();
      state.step = 4;
      emit("agent_started", {
        agentIndex: 4,
        agentName: reportAgent.name,
        role: reportAgent.role,
        attempt,
        message: "Compiling structured Markdown briefing with verified citations..."
      });
      if (streamDelayMs) await delay(streamDelayMs);
      assertNotAborted();

      const reportOutput = await reportAgent.run(
        cleanTopic,
        state.coordinatorPlan,
        state.retrievalResult,
        state.synthesisResult,
        { retries: state.metrics.retries }
      );
      state.finalReport = reportOutput.output;
      const cp4 = recordCheckpoint(4, reportOutput, attempt, {
        confidenceScore: state.synthesisResult.confidenceScore,
        retries: state.metrics.retries
      });

      emit("agent_completed", {
        agentIndex: 4,
        agentName: reportAgent.name,
        attempt,
        mode: reportOutput.mode,
        durationMs: reportOutput.durationMs,
        tokens: reportOutput.tokens,
        summary: `Published ${reportOutput.output.wordCount}-word briefing citing ${reportOutput.output.sourcesCited} source(s).`,
        data: {
          wordCount: reportOutput.output.wordCount,
          sourcesCited: reportOutput.output.sourcesCited
        },
        checkpoint: cp4
      });

      // -----------------------------------------------------------
      // PIPELINE COMPLETION
      // -----------------------------------------------------------
      state.status = "SUCCESS";
      state.metrics.totalDurationMs = Date.now() - pipelineStartTime;

      // Determine effective run mode (live if any LLM node actually succeeded via Gemini)
      const usedLive = state.checkpoints.some(cp => cp.mode === "live");
      state.mode = usedLive ? "live" : "local-engine";

      runStore.addRun(state);

      logger.info("Orchestrator", "Research pipeline completed", {
        runId,
        mode: state.mode,
        totalDurationMs: state.metrics.totalDurationMs,
        retries: state.metrics.retries,
        confidenceScore: state.synthesisResult.confidenceScore
      });

      emit("pipeline_completed", {
        runId,
        mode: state.mode,
        metrics: state.metrics,
        reportMarkdown: state.finalReport.markdown,
        stateSummary: {
          searchQueries: state.coordinatorPlan.searchQueries,
          retrievedDocuments: state.retrievalResult.documents.length,
          groundedSources: state.retrievalResult.groundedSources,
          claimVerifications: state.synthesisResult.claimVerifications || [],
          verificationNotes: state.synthesisResult.verificationNotes,
          confidenceScore: state.synthesisResult.confidenceScore,
          hallucinationRisk: state.synthesisResult.hallucinationRisk,
          uncoveredTerms: state.synthesisResult.uncoveredTerms || []
        },
        checkpoints: state.checkpoints,
        edges: state.edges
      });

      return state;
    } catch (err) {
      if (err.code === "ABORTED") {
        state.status = "CANCELLED";
        logger.warn("Orchestrator", "Research pipeline cancelled by client", { runId });
        return state;
      }

      state.status = "FAILED";
      state.error = err.message;
      state.metrics.totalDurationMs = Date.now() - pipelineStartTime;

      logger.error("Orchestrator", "Research pipeline failed", { runId, error: err.message });
      emit("pipeline_failed", { runId, error: err.message });
      throw err;
    }
  }
}

module.exports = new MultiAgentOrchestrator();
