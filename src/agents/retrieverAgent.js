/**
 * Agent 2: Information Retrieval & Evidence Grounding Agent
 * Executes TF-IDF + Bigram Cosine (and optional Gemini dense embedding) queries,
 * deduplicates while keeping the strongest match score per document, and returns
 * full attribution metadata for downstream fact-checking.
 */

const vectorStore = require("../services/vectorStore");
const geminiService = require("../services/geminiService");
const logger = require("../services/logger");

class RetrieverAgent {
  constructor() {
    this.name = "Retrieval Agent";
    this.role = "Hybrid Vector Search & Evidence Grounding";
  }

  async run(searchQueries, options = {}) {
    const startTime = Date.now();
    const minScore = typeof options.minScore === "number" ? options.minScore : 0.08;
    const topK = options.topK || 3;

    logger.info(this.name, "Executing vector queries", {
      queriesCount: searchQueries.length,
      minScore,
      corpusSize: vectorStore.documents.length
    });

    const docMap = new Map();
    const queryTraces = [];
    const hasAnyDense = vectorStore.documents.some(d => Boolean(d.denseEmbedding));

    for (const query of searchQueries) {
      let queryEmbedding = null;
      if (hasAnyDense && geminiService.isConfigured()) {
        queryEmbedding = await geminiService.embedText(query);
      }

      const results = vectorStore.similaritySearch(query, topK, {
        minScore,
        queryEmbedding
      });

      queryTraces.push({
        query,
        matchesFound: results.length,
        topScore: results[0]?.similarityScore ?? 0
      });

      for (const doc of results) {
        const existing = docMap.get(doc.id);
        if (!existing || doc.similarityScore > existing.similarityScore) {
          docMap.set(doc.id, {
            ...doc,
            matchedByQuery: query
          });
        } else {
          // Merge matched terms for richer attribution
          const merged = new Set([...(existing.matchedTerms || []), ...(doc.matchedTerms || [])]);
          existing.matchedTerms = Array.from(merged).slice(0, 10);
        }
      }
    }

    const collectedDocs = Array.from(docMap.values()).sort(
      (a, b) => b.similarityScore - a.similarityScore
    );

    const avgSimilarity = collectedDocs.length > 0
      ? Number((collectedDocs.reduce((s, d) => s + d.similarityScore, 0) / collectedDocs.length).toFixed(4))
      : 0;
    const maxSimilarity = collectedDocs[0]?.similarityScore ?? 0;

    const durationMs = Date.now() - startTime;
    logger.info(this.name, "Vector retrieval complete", {
      retrievedCount: collectedDocs.length,
      maxSimilarity,
      avgSimilarity,
      durationMs
    });

    const stats = vectorStore.getStats();
    const tokens = {
      inputTokens: geminiService.estimateTokens(searchQueries.join(" ")),
      outputTokens: geminiService.estimateTokens(collectedDocs.map(d => d.content).join(" ")),
      estimated: true
    };
    tokens.totalTokens = tokens.inputTokens + tokens.outputTokens;

    return {
      agent: this.name,
      role: this.role,
      status: "COMPLETED",
      mode: hasAnyDense && geminiService.isConfigured() ? "hybrid-dense+tf-idf" : "tf-idf-cosine",
      durationMs,
      tokens,
      output: {
        documents: collectedDocs,
        totalRetrieved: collectedDocs.length,
        corpusSize: stats.totalDocuments,
        minScoreThreshold: minScore,
        avgSimilarity,
        maxSimilarity,
        queryTraces,
        vectorEngine: stats.indexing,
        groundedSources: collectedDocs.map(d => ({
          id: d.id,
          title: d.title,
          source: d.source,
          score: d.similarityScore,
          matchedTerms: d.matchedTerms,
          matchedByQuery: d.matchedByQuery
        }))
      }
    };
  }
}

module.exports = new RetrieverAgent();
