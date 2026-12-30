/**
 * Persistent Hybrid Vector Store (ChromaDB-compatible API)
 * Implements:
 *  - Stop-word filtered tokenization with unigrams + bigrams
 *  - Real TF-IDF weighting recomputed dynamically on corpus changes
 *  - Cosine similarity scoring with matched keyword attribution
 *  - Optional dense vector blending when Gemini embeddings are available
 *  - Automatic JSON persistence under data/vector_store.json
 */

const fs = require("fs");
const path = require("path");

const STOP_WORDS = new Set([
  "the", "and", "for", "that", "this", "with", "from", "are", "was", "were",
  "have", "has", "had", "not", "but", "you", "your", "can", "will", "into",
  "over", "such", "their", "they", "them", "then", "than", "when", "what",
  "where", "which", "while", "how", "why", "who", "also", "more", "most",
  "other", "some", "only", "about", "after", "before", "between", "through",
  "during", "each", "both", "very", "just", "using", "used", "use", "via",
  "its", "our", "out", "all", "any", "per", "may", "might", "could", "should",
  "would", "make", "made", "does", "done", "being", "been", "because"
]);

const DEFAULT_PERSIST_PATH = path.join(__dirname, "..", "..", "data", "vector_store.json");

function buildSeedPapers() {
  return [
    {
      id: "doc_seed_multi_agent_arch",
      title: "Multi-Agent System Architectures: LangGraph vs CrewAI vs AutoGen",
      content: "Multi-agent systems shift from single-prompt LLMs to collaborative networks of specialized agents. LangGraph models workflows as cyclical state graphs with explicit shared state channels and conditional edge routing, making it ideal for deterministic, fault-tolerant enterprise pipelines. CrewAI introduces role-playing autonomous agents (Manager, Worker) operating with hierarchical or sequential execution patterns and task delegation. AutoGen provides conversational multi-agent chat loops suited to open-ended collaboration. For production systems requiring state checkpoints, rewindability, and strict guardrails, cyclical state graphs minimize compounding errors through explicit state isolation and bounded retry loops.",
      source: "Journal of Agentic AI Engineering (2025)",
      tags: ["langgraph", "crewai", "autogen", "multi-agent", "orchestration", "architecture"],
      metadata: { author: "Agentic Systems Group", year: 2025, domain: "architecture", seeded: true }
    },
    {
      id: "doc_seed_hallucination_rag",
      title: "Mitigating LLM Hallucinations in Multi-Stage Autonomous Research",
      content: "Autonomous research agents face compounding hallucination errors if intermediate outputs are not verified before downstream consumption. Implementing a dedicated Critic or Fact-Checker agent with cross-referencing capabilities reduces unsupported claims significantly. Dual-pass verification combines: (1) Vector grounding against trusted document collections with explicit cosine similarity thresholds, and (2) Sentence-level citation validation where every factual assertion must trace back to a verifiable source fragment and similarity score. When grounding falls below threshold, conditional edges route execution back to query refinement rather than presenting unverified answers.",
      source: "International Conference on Generative AI & Knowledge Systems (2025)",
      tags: ["hallucination", "fact-checking", "rag", "verification", "grounding", "critic"],
      metadata: { author: "Verification Lab", year: 2025, domain: "reliability", seeded: true }
    },
    {
      id: "doc_seed_vector_chromadb",
      title: "Production RAG and Vector Databases: ChromaDB & HNSW Indexing",
      content: "ChromaDB serves as an open-source, developer-first AI-native embedding database. By organizing unstructured research literature into vector collections with metadata filtering, agents retrieve domain-specific context rapidly. Production vector stores rely on HNSW (Hierarchical Navigable Small World) graphs for approximate nearest-neighbor lookups, balancing recall against query latency and memory footprint. Hybrid retrieval combines lexical precision (TF-IDF or BM25) with dense semantic embeddings, improving recall on acronyms, exact technical identifiers, and out-of-domain terminology.",
      source: "Vector Storage and Semantic Retrieval Benchmark (2025)",
      tags: ["chromadb", "vector-store", "hnsw", "embeddings", "retrieval", "tf-idf", "bm25"],
      metadata: { author: "Retrieval Systems Bench", year: 2025, domain: "retrieval", seeded: true }
    },
    {
      id: "doc_seed_observability",
      title: "Real-Time Observability and Telemetry in Agentic Frameworks",
      content: "Deploying multi-agent systems to production demands granular observability beyond simple HTTP logs. Key metrics include per-agent token consumption, latency breakdown across graph execution nodes, conditional retry counts, citation coverage ratios, and state checkpoint diffs. Streaming structured lifecycle events over Server-Sent Events (SSE) allows engineers and stakeholders to monitor reasoning trajectories, inspect intermediate artifacts, and diagnose bottlenecks or failing edges in real time.",
      source: "AI Systems Engineering Review (2025)",
      tags: ["observability", "logging", "telemetry", "sse", "latency", "monitoring", "checkpoints"],
      metadata: { author: "Platform Observability Team", year: 2025, domain: "operations", seeded: true }
    },
    {
      id: "doc_seed_gemini_structured",
      title: "Gemini Structured Outputs & Tool-Calling in Agentic Pipelines",
      content: "Google's Gemini Flash models deliver low-latency reasoning, long-context windows, and native JSON schema output modes. When used within multi-agent frameworks, structured JSON responses allow coordinator and critic agents to emit strongly typed plans, sub-queries, and verification verdicts with deterministic validation. Graceful fallback paths ensure downstream nodes remain resilient during rate limits, network failures, or offline demonstrations without crashing the pipeline.",
      source: "Foundation Models in Production Practice (2025)",
      tags: ["gemini", "google-genai", "structured-outputs", "json", "reasoning", "fallback", "llm"],
      metadata: { author: "Applied LLM Engineering", year: 2025, domain: "models", seeded: true }
    },
    {
      id: "doc_seed_fastapi_nodejs",
      title: "FastAPI vs Node.js for LLM Orchestration Backends",
      content: "FastAPI offers high-performance asynchronous request handling in Python with native Pydantic validation and direct integration with PyTorch, LangChain, and LangGraph. Node.js with Express or Fastify provides event-driven non-blocking I/O well suited for concurrent Server-Sent Events (SSE) streaming, WebSockets, and unified JavaScript/TypeScript full-stack deployments. In production architectures, teams trade Python's richer ML ecosystem against Node.js's lightweight streaming gateway performance, often combining both behind a clean REST/SSE contract.",
      source: "Modern Backend Paradigms for AI Applications (2025)",
      tags: ["fastapi", "nodejs", "express", "backend", "trade-offs", "streaming", "sse"],
      metadata: { author: "Backend Architecture Guild", year: 2025, domain: "backend", seeded: true }
    },
    {
      id: "doc_seed_evals_testing",
      title: "Evaluating Multi-Agent RAG Systems: Faithfulness, Recall, and Cost",
      content: "Reliable AI engineering pairs automated unit tests with domain evaluation metrics. Retrieval quality is measured via Recall@K and mean reciprocal rank (MRR), while synthesis quality tracks faithfulness (percent of claims supported by retrieved passages), citation accuracy, and answer relevance. Tracking end-to-end latency alongside estimated token cost prevents runaway multi-agent loops and lets teams optimize model selection per node—using fast, inexpensive models for routing and stronger models for synthesis.",
      source: "MLOps & Evaluation Handbook (2025)",
      tags: ["evaluation", "testing", "faithfulness", "recall", "mrr", "cost", "optimization", "latency"],
      metadata: { author: "AI Quality Engineering", year: 2025, domain: "evaluation", seeded: true }
    },
    {
      id: "doc_seed_security_guardrails",
      title: "Security & Prompt-Injection Guardrails for Agentic Web Systems",
      content: "Agentic systems that ingest user-supplied documents and render LLM-generated Markdown introduce security risks including indirect prompt injection and cross-site scripting (XSS). Mitigations include isolating untrusted document content as delimited data rather than executable instructions, sanitizing all rendered Markdown HTML on the client, validating request payloads, enforcing bounded iteration limits on cyclical graphs, and cleanly aborting orphaned SSE streams on client disconnect.",
      source: "OWASP LLM Application Security Guide (2025)",
      tags: ["security", "prompt-injection", "xss", "guardrails", "sanitization", "production"],
      metadata: { author: "AppSec Research", year: 2025, domain: "security", seeded: true }
    }
  ];
}

class HybridVectorStore {
  constructor(options = {}) {
    this.collectionName = options.collectionName || "ai_research_papers";
    this.persistPath = options.persistPath || DEFAULT_PERSIST_PATH;
    this.enablePersistence = options.enablePersistence !== false;
    this.documents = [];
    this.idf = new Map();
    this.vocabSize = 0;

    if (this.enablePersistence && this.loadFromDisk()) {
      this.rebuildIndex();
    } else {
      this.resetToSeed(false);
    }
  }

  tokenize(text) {
    if (!text) return [];
    const raw = String(text)
      .toLowerCase()
      .replace(/[^a-z0-9\-+\s]/g, " ")
      .split(/\s+/)
      .filter(t => t.length >= 2 && !STOP_WORDS.has(t));

    // Simple plural normalization for better recall ("agents" -> "agent", "graphs" -> "graph")
    const normalized = raw.map(tok => {
      if (tok.length > 4 && tok.endsWith("ies")) return tok.slice(0, -3) + "y";
      if (tok.length > 4 && tok.endsWith("s") && !tok.endsWith("ss")) return tok.slice(0, -1);
      return tok;
    });

    // Add adjacent bigrams for phrase precision
    const bigrams = [];
    for (let i = 0; i < normalized.length - 1; i++) {
      bigrams.push(`${normalized[i]}_${normalized[i + 1]}`);
    }

    return normalized.concat(bigrams);
  }

  termFrequency(tokens) {
    const tf = new Map();
    for (const token of tokens) {
      tf.set(token, (tf.get(token) || 0) + 1);
    }
    return tf;
  }

  rebuildIndex() {
    const docFreq = new Map();
    const totalDocs = Math.max(this.documents.length, 1);

    for (const doc of this.documents) {
      const fullText = [
        doc.title,
        doc.title, // slight title boost
        doc.content,
        (doc.tags || []).join(" "),
        doc.source || ""
      ].join(" ");
      const tokens = this.tokenize(fullText);
      const tf = this.termFrequency(tokens);
      doc._tf = tf;
      doc._tokenSet = new Set(tokens.filter(t => !t.includes("_")));

      for (const term of tf.keys()) {
        docFreq.set(term, (docFreq.get(term) || 0) + 1);
      }
    }

    this.idf = new Map();
    for (const [term, df] of docFreq.entries()) {
      // Smooth IDF: log((N + 1) / (df + 1)) + 1
      this.idf.set(term, Math.log((totalDocs + 1) / (df + 1)) + 1);
    }
    this.vocabSize = this.idf.size;

    for (const doc of this.documents) {
      const vec = new Map();
      let normSq = 0;
      for (const [term, count] of doc._tf.entries()) {
        const weight = (1 + Math.log(count)) * (this.idf.get(term) || 1);
        vec.set(term, weight);
        normSq += weight * weight;
      }
      doc._tfidf = vec;
      doc._norm = Math.sqrt(normSq) || 1;
    }
  }

  computeQueryVector(query) {
    const tokens = this.tokenize(query);
    const tf = this.termFrequency(tokens);
    const vec = new Map();
    let normSq = 0;
    for (const [term, count] of tf.entries()) {
      const idfVal = this.idf.get(term) || Math.log(this.documents.length + 2);
      const weight = (1 + Math.log(count)) * idfVal;
      vec.set(term, weight);
      normSq += weight * weight;
    }
    return {
      vec,
      norm: Math.sqrt(normSq) || 1,
      unigrams: new Set(tokens.filter(t => !t.includes("_")))
    };
  }

  denseCosine(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length === 0) {
      return 0;
    }
    let dot = 0, normA = 0, normB = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }
    if (!normA || !normB) return 0;
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
  }

  serializeDoc(doc) {
    return {
      id: doc.id,
      title: doc.title,
      content: doc.content,
      source: doc.source,
      tags: doc.tags || [],
      metadata: doc.metadata || {},
      ...(doc.denseEmbedding ? { denseEmbedding: doc.denseEmbedding } : {})
    };
  }

  saveToDisk() {
    if (!this.enablePersistence) return;
    try {
      const dir = path.dirname(this.persistPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const payload = {
        collection: this.collectionName,
        updatedAt: new Date().toISOString(),
        documents: this.documents.map(d => this.serializeDoc(d))
      };
      fs.writeFileSync(this.persistPath, JSON.stringify(payload, null, 2), "utf8");
    } catch (err) {
      console.warn("[VectorStore] Failed to persist store:", err.message);
    }
  }

  loadFromDisk() {
    try {
      if (!fs.existsSync(this.persistPath)) return false;
      const raw = JSON.parse(fs.readFileSync(this.persistPath, "utf8"));
      if (Array.isArray(raw.documents) && raw.documents.length > 0) {
        this.documents = raw.documents.map(d => ({
          id: d.id,
          title: d.title,
          content: d.content,
          source: d.source || "Custom Input",
          tags: Array.isArray(d.tags) ? d.tags : [],
          metadata: d.metadata || {},
          denseEmbedding: Array.isArray(d.denseEmbedding) ? d.denseEmbedding : null
        }));
        return true;
      }
    } catch (err) {
      console.warn("[VectorStore] Could not read persisted store, resetting to seed:", err.message);
    }
    return false;
  }

  resetToSeed(persist = true) {
    this.documents = buildSeedPapers().map(p => ({ ...p, denseEmbedding: null }));
    this.rebuildIndex();
    if (persist) this.saveToDisk();
    return this.documents.length;
  }

  addDocument(doc) {
    const id = doc.id || `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const tags = Array.isArray(doc.tags)
      ? doc.tags
      : typeof doc.tags === "string"
        ? doc.tags.split(",").map(t => t.trim()).filter(Boolean)
        : [];

    const entry = {
      id,
      title: String(doc.title).trim(),
      content: String(doc.content).trim(),
      source: (doc.source || "Custom Input").trim(),
      tags,
      metadata: {
        author: "User Ingestion",
        ingestedAt: new Date().toISOString(),
        seeded: false,
        ...(doc.metadata || {})
      },
      denseEmbedding: Array.isArray(doc.denseEmbedding) ? doc.denseEmbedding : null
    };

    this.documents.push(entry);
    this.rebuildIndex();
    this.saveToDisk();
    return this.serializeDoc(entry);
  }

  deleteDocument(id) {
    const idx = this.documents.findIndex(d => d.id === id);
    if (idx === -1) return false;
    this.documents.splice(idx, 1);
    this.rebuildIndex();
    this.saveToDisk();
    return true;
  }

  getDocuments() {
    return this.documents.map(d => ({
      id: d.id,
      title: d.title,
      content: d.content,
      source: d.source,
      tags: d.tags,
      metadata: d.metadata,
      hasDenseEmbedding: Boolean(d.denseEmbedding)
    }));
  }

  /**
   * TF-IDF + Bigram Cosine Similarity search with matched term explanations.
   * Optionally blends dense Gemini embeddings when both query and doc have them.
   */
  similaritySearch(query, topK = 4, options = {}) {
    const minScore = typeof options.minScore === "number" ? options.minScore : 0;
    const queryDense = options.queryEmbedding || null;
    const q = this.computeQueryVector(query);

    const scored = this.documents.map(doc => {
      let dot = 0;
      for (const [term, qWeight] of q.vec.entries()) {
        const dWeight = doc._tfidf.get(term);
        if (dWeight) dot += qWeight * dWeight;
      }

      const lexicalScore = dot / (q.norm * doc._norm);
      let combinedScore = lexicalScore;
      let matchMode = "tf-idf-cosine";

      if (queryDense && doc.denseEmbedding) {
        const semanticScore = Math.max(0, this.denseCosine(queryDense, doc.denseEmbedding));
        combinedScore = 0.65 * semanticScore + 0.35 * lexicalScore;
        matchMode = "hybrid-dense+tf-idf";
      }

      const matchedTerms = [];
      for (const term of q.unigrams) {
        if (doc._tokenSet.has(term)) matchedTerms.push(term);
      }

      return {
        id: doc.id,
        title: doc.title,
        content: doc.content,
        source: doc.source,
        tags: doc.tags,
        metadata: doc.metadata,
        similarityScore: Number(Math.min(1, combinedScore).toFixed(4)),
        lexicalScore: Number(Math.min(1, lexicalScore).toFixed(4)),
        matchedTerms: matchedTerms.slice(0, 8),
        matchMode
      };
    });

    scored.sort((a, b) => b.similarityScore - a.similarityScore);
    return scored.filter(d => d.similarityScore >= minScore).slice(0, topK);
  }

  getStats() {
    const seededCount = this.documents.filter(d => d.metadata && d.metadata.seeded).length;
    const denseCount = this.documents.filter(d => Boolean(d.denseEmbedding)).length;
    return {
      collection: this.collectionName,
      totalDocuments: this.documents.length,
      seededDocuments: seededCount,
      customDocuments: this.documents.length - seededCount,
      denseEmbeddedDocuments: denseCount,
      vocabularySize: this.vocabSize,
      storageEngine: "Hybrid TF-IDF + Bigram Cosine Store (JSON-persisted)",
      indexing: "Smoothed TF-IDF + Optional Gemini Dense Embeddings",
      persisted: this.enablePersistence
    };
  }
}

const defaultStore = new HybridVectorStore();
defaultStore.HybridVectorStore = HybridVectorStore;
module.exports = defaultStore;
