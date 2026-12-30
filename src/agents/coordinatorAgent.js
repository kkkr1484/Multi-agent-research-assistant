/**
 * Agent 1: Query Decomposer & Research Coordinator
 * Decomposes user topics into targeted semantic search sub-queries and hypotheses.
 * Supports cyclical refinement passes when downstream verification requests broader recall.
 */

const geminiService = require("../services/geminiService");
const vectorStore = require("../services/vectorStore");
const logger = require("../services/logger");

class CoordinatorAgent {
  constructor() {
    this.name = "Coordinator Agent";
    this.role = "Query Decomposition & Task Planning";
  }

  extractKeyTerms(text) {
    return Array.from(
      new Set(
        vectorStore
          .tokenize(text)
          .filter(t => !t.includes("_"))
      )
    );
  }

  buildLocalPlan(topic, context = {}) {
    const cleanTopic = topic.trim();
    const attempt = context.attempt || 1;
    const keyTerms = this.extractKeyTerms(cleanTopic);
    const corePhrase = keyTerms.slice(0, 5).join(" ") || cleanTopic;

    if (attempt > 1) {
      // Cyclical refinement pass: broaden queries using individual topic keywords
      // and corpus vocabulary overlap to recover from low grounding.
      const prevMisses = context.uncoveredTerms && context.uncoveredTerms.length > 0
        ? context.uncoveredTerms
        : keyTerms;

      const broadenedQueries = [
        cleanTopic,
        prevMisses.slice(0, 4).join(" ") || corePhrase,
        `${corePhrase} overview comparison analysis trade-offs`
      ].filter((q, idx, arr) => q && q.trim().length > 1 && arr.indexOf(q) === idx);

      // Ensure at least 2 distinct queries
      if (broadenedQueries.length < 2 && keyTerms.length > 0) {
        broadenedQueries.push(keyTerms.join(" "));
      }

      return {
        attempt,
        refined: true,
        focusAreas: [
          "Broadened Recall Recovery",
          `Uncovered Concepts: ${prevMisses.slice(0, 4).join(", ") || "General context"}`,
          "Evidence & Alternative Terminology Matching"
        ],
        keyTerms,
        searchQueries: broadenedQueries.slice(0, 4),
        domainHypothesis: `Initial pass yielded insufficient grounded coverage for "${cleanTopic}" (confidence ${context.previousConfidence ?? 0}%). Broadening search scope across relaxed terms to verify whether supporting evidence exists in the knowledge base.`
      };
    }

    const searchQueries = [
      cleanTopic,
      `${corePhrase} architecture patterns design`,
      `${corePhrase} trade-offs evaluation performance`
    ];

    if (keyTerms.length >= 2) {
      searchQueries.push(keyTerms.slice(0, 3).join(" "));
    }

    // Deduplicate while keeping order
    const uniqueQueries = Array.from(new Set(searchQueries.map(q => q.trim()).filter(Boolean))).slice(0, 4);

    return {
      attempt,
      refined: false,
      focusAreas: [
        `Core Concepts (${keyTerms.slice(0, 4).join(", ") || cleanTopic})`,
        "Evidence Grounding & Comparative Trade-offs",
        "Practical Implementation & Production Reliability"
      ],
      keyTerms,
      searchQueries: uniqueQueries,
      domainHypothesis: `Investigating "${cleanTopic}" by decomposing into ${uniqueQueries.length} targeted retrieval queries to gather grounded source evidence before synthesis and verification.`
    };
  }

  async run(topic, context = {}) {
    const startTime = Date.now();
    const attempt = context.attempt || 1;
    logger.info(this.name, attempt > 1 ? "Refining queries after verification cycle" : "Decomposing research query", {
      topic,
      attempt
    });

    const systemPrompt = `You are a Principal AI Research Coordinator.
Break down the technical research topic into 3-4 precise semantic search queries for a vector knowledge base, identify focus areas, and state a concise research hypothesis.
${attempt > 1 ? "This is a REFINEMENT PASS because prior retrieval had low confidence. Generate broader, varied search queries using synonyms and simpler keywords." : ""}
Output ONLY valid JSON:
{
  "focusAreas": ["..."],
  "searchQueries": ["..."],
  "domainHypothesis": "..."
}`;

    const prompt = `Topic: "${topic}"${attempt > 1 ? `\nPrevious confidence: ${context.previousConfidence}%\nUncovered terms: ${(context.uncoveredTerms || []).join(", ")}` : ""}`;

    let plan = null;
    let mode = "local-engine";
    let tokens = { inputTokens: 0, outputTokens: 0, totalTokens: 0, estimated: true };

    const aiResult = await geminiService.generateWithMeta(prompt, systemPrompt, {
      jsonMode: true,
      temperature: attempt > 1 ? 0.4 : 0.2
    });

    if (aiResult && aiResult.text) {
      try {
        const jsonMatch = aiResult.text.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          if (Array.isArray(parsed.searchQueries) && parsed.searchQueries.length > 0) {
            plan = {
              attempt,
              refined: attempt > 1,
              focusAreas: Array.isArray(parsed.focusAreas) ? parsed.focusAreas : [],
              keyTerms: this.extractKeyTerms(topic),
              searchQueries: parsed.searchQueries.map(q => String(q).trim()).filter(Boolean).slice(0, 4),
              domainHypothesis: String(parsed.domainHypothesis || "")
            };
            mode = aiResult.mode;
            tokens = aiResult.usage;
          }
        }
      } catch (e) {
        logger.warn(this.name, "Could not parse JSON from Gemini, using local planner", { error: e.message });
      }
    }

    if (!plan) {
      plan = this.buildLocalPlan(topic, context);
      const estIn = geminiService.estimateTokens(systemPrompt + prompt);
      const estOut = geminiService.estimateTokens(JSON.stringify(plan));
      tokens = { inputTokens: estIn, outputTokens: estOut, totalTokens: estIn + estOut, estimated: true };
    }

    const durationMs = Date.now() - startTime;
    logger.info(this.name, "Query plan ready", { durationMs, attempt, mode, queriesCount: plan.searchQueries.length });

    return {
      agent: this.name,
      role: this.role,
      status: "COMPLETED",
      mode,
      durationMs,
      tokens,
      output: plan
    };
  }
}

module.exports = new CoordinatorAgent();
