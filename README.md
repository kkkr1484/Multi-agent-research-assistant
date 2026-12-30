# AgenticResearch — Cyclical Multi-Agent AI Research Assistant

> A full-stack **4-agent RAG & verification system** featuring cyclical state-graph orchestration, persistent hybrid TF-IDF / embedding retrieval, claim-level citation auditing, real-time Server-Sent Events (SSE) streaming, and full checkpoint observability.

**Runs cleanly with zero external API keys** (real local TF-IDF + bigram cosine store and extractive claim verifier with zero fabricated outputs), and **seamlessly upgrades to Google Gemini (`gemini-2.5-flash` + `text-embedding-004`)** when `GEMINI_API_KEY` is configured.

---

## Architecture

```mermaid
flowchart LR
    U[User Topic] --> N1["Node 01: Coordinator\n(Query Decomposition)"]
    N1 -->|sub-queries| N2["Node 02: Retrieval\n(Hybrid TF-IDF / Embedding Search)"]
    N2 -->|scored passages| N3["Node 03: Fact-Checker\n(Claim Audit & Confidence)"]
    N3 -->|"confidence < 58%\n(max 1 retry cycle)"| N1
    N3 -->|verified claims| N4["Node 04: Report Generator\n(Cited Markdown Briefing)"]
    N4 --> UI["SSE Stream + Run History + Checkpoints"]
```

### What Makes This System Real (Not a Static Mock)
- **Cyclical Self-Correction Loop**: If Agent 3's grounding confidence falls below `58%` (e.g., try the *Out-of-Domain* preset in the UI), the orchestrator emits a `cycle_triggered` event, routes back to Agent 1 to broaden queries around uncovered terms, relaxes the retrieval threshold, and re-verifies before publishing.
- **Honest Grounding & Zero Fabrication**: In local engine mode, claims are extracted verbatim from retrieved passages with source IDs and cosine similarity scores. If you ingest a custom document about an out-of-domain topic in the **Knowledge Base** modal and re-run, confidence immediately jumps and cites your uploaded document.
- **Persistent Vector Store & Run History**: Custom uploaded documents and completed runs persist to disk (`data/vector_store.json`, `data/runs_history.json`).
- **Node-Level Checkpoints & Observability**: Click any completed node in the DAG to inspect its input/output JSON checkpoint, execution mode (`live` vs `local-engine`), latency, and token count.
- **Security Hygiene**: Client-side Markdown sanitization with `DOMPurify`, payload validation, JSON 404 handling for `/api/*`, and `AbortController` cleanup when SSE clients disconnect.

---

## Quick Start

```bash
npm install
npm start
```

Open **[http://localhost:3000](http://localhost:3000)**.

### Optional: Enable Live Google Gemini Mode
Copy `.env.example` to `.env` and add your key:
```env
PORT=3000
GEMINI_API_KEY=your_key_here
```
Restart the server—the header status pill automatically switches from **`Local TF-IDF Engine`** to **`Gemini Live`**, capturing real token `usageMetadata` from Gemini API responses and generating dense embeddings for newly ingested documents.

### Run Automated Tests
```bash
npm test
```
Runs the Node.js built-in test suite (`test/pipeline.test.js`) covering vector ranking, JSON persistence, in-domain confidence, out-of-domain retry cycles, post-ingestion grounding improvements, and REST/SSE HTTP endpoints.

---

## Interactive Features to Explore

| Feature | How to Try It |
| :--- | :--- |
| **Live SSE DAG Flow** | Click any preset prompt and watch all 4 nodes stream progress and latency live |
| **Conditional Retry Cycle** | Click **`↺ Trigger Retry Cycle (Out-of-Domain)`** to watch Node 03 loop back to Node 01 |
| **Live RAG Verification** | Open **Knowledge Base**, ingest a note on *Quantum Error Correction*, and re-run the prompt |
| **Similarity Search Playground** | Test cosine similarity + matched terms live in **Knowledge Base** |
| **Node Checkpoint Inspector** | Click any completed DAG node to inspect its raw checkpoint JSON & token estimate |
| **Run History Replay** | Open **Run History** and click **Load** to replay any persisted execution |
| **Observability Console** | Open **Observability** for aggregate KPIs and level-filtered structured logs |

---

## API Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Runtime mode, Gemini config status, vector & run aggregate metrics |
| `GET` | `/api/research/stream?topic=...` | Real-time SSE event stream (`?fast=true` disables animation delay) |
| `POST` | `/api/research/execute` | Synchronous REST execution returning full state & checkpoints |
| `GET` | `/api/research/runs` | List persisted runs & aggregate KPIs (`DELETE` clears history) |
| `GET` | `/api/research/runs/:runId` | Retrieve full state & checkpoints for a single run |
| `GET` | `/api/vector/documents` | List indexed documents & vocabulary stats |
| `POST` | `/api/vector/documents` | Ingest a document (computes Gemini embedding if configured) |
| `DELETE` | `/api/vector/documents/:id` | Delete a document from the vector store |
| `POST` | `/api/vector/reset` | Reset corpus back to the 8 seeded research papers |
| `GET` | `/api/vector/search?q=...&topK=4` | Run live TF-IDF / hybrid cosine similarity search |
| `GET` | `/api/observability/logs` | Filterable logs (`?level=INFO\|WARN\|ERROR&agent=...&limit=60`) |

---

## Deployment (Shareable Live URL for Recruiters)

### Option 1: Render (One-Click Blueprint)
This repo includes [`render.yaml`](./render.yaml).
1. Push this repo to GitHub.
2. On [Render](https://render.com), click **New → Blueprint** and select your repo.
3. Render automatically builds and serves the app with `/api/health` health checks. Optionally add `GEMINI_API_KEY` in the Environment tab.

### Option 2: Docker
```bash
docker build -t agentic-research .
docker run -p 3000:3000 -e GEMINI_API_KEY=your_optional_key agentic-research
```

---

## Project Structure

```text
├── server.js                      # Express API, SSE streaming & abort cleanup
├── src/
│   ├── agents/
│   │   ├── orchestrator.js        # Cyclical state-graph engine & checkpoints
│   │   ├── coordinatorAgent.js    # Node 1: Query decomposition & refinement
│   │   ├── retrieverAgent.js      # Node 2: Hybrid cosine retrieval & dedup
│   │   ├── synthesizerAgent.js    # Node 3: Claim verification & confidence scoring
│   │   └── reportAgent.js         # Node 4: Cited Markdown report generation
│   └── services/
│       ├── vectorStore.js         # Persistent TF-IDF + bigram / dense hybrid store
│       ├── geminiService.js       # Gemini client with usageMetadata & fallback
│       ├── runStore.js            # Persistent run history & aggregate KPIs
│       └── logger.js              # Structured observability logger
├── public/                        # Responsive dark UI (SSE, DAG, tabs, modals)
├── test/pipeline.test.js          # Automated unit & integration tests (node:test)
├── fastapi_reference/             # Companion Python/FastAPI reference implementation
├── Dockerfile                     # Production container image
└── render.yaml                    # Render deployment blueprint
```

---

## Sample Resume Bullet Points

- *Built a 4-agent cyclical RAG research platform in Node.js/Express with a conditional self-correction loop (Node 3 → Node 1 retry when grounding confidence < 58%), real-time SSE streaming with disconnect abort handling, and persistent node-level checkpoints.*
- *Engineered a persistent hybrid TF-IDF + bigram cosine vector store (with optional Google Gemini dense embeddings and `usageMetadata` token tracking) and a claim-level verification stage that traces every output to scored source passages.*
- *Delivered an interactive observability dashboard featuring a clickable state-graph inspector, similarity search playground, run history replay, DOMPurify-sanitized Markdown export, Docker/Render deployment config, and automated `node:test` integration tests.*
