/**
 * AgenticResearch v2.5 - Frontend Application
 * Drives live SSE streaming, interactive cyclical state-graph visualization,
 * node checkpoint inspection, XSS-safe Markdown rendering, vector search
 * playground, run history replay, and telemetry filtering.
 */

document.addEventListener("DOMContentLoaded", () => {
  // Core DOM
  const statusDot = document.getElementById("statusDot");
  const statusText = document.getElementById("statusText");
  const systemStatus = document.getElementById("systemStatus");
  const archEngineDetail = document.getElementById("archEngineDetail");

  const researchForm = document.getElementById("researchForm");
  const topicInput = document.getElementById("topicInput");
  const btnRunPipeline = document.getElementById("btnRunPipeline");
  const btnRunLabel = document.getElementById("btnRunLabel");
  const pipelineStateBadge = document.getElementById("pipelineStateBadge");
  const runModeChip = document.getElementById("runModeChip");
  const cycleEdgeBar = document.getElementById("cycleEdgeBar");
  const cycleEdgeLabel = document.getElementById("cycleEdgeLabel");

  const streamTerminal = document.getElementById("streamTerminal");
  const btnClearStream = document.getElementById("btnClearStream");

  const reportViewer = document.getElementById("reportViewer");
  const evidenceContainer = document.getElementById("evidenceContainer");
  const claimsContainer = document.getElementById("claimsContainer");
  const checkpointsContainer = document.getElementById("checkpointsContainer");
  const tabEvidenceCount = document.getElementById("tabEvidenceCount");
  const tabClaimsCount = document.getElementById("tabClaimsCount");

  const reportActionButtons = document.getElementById("reportActionButtons");
  const btnCopyReport = document.getElementById("btnCopyReport");
  const btnDownloadReport = document.getElementById("btnDownloadReport");

  const metricsBar = document.getElementById("metricsBar");
  const metricConfidence = document.getElementById("metricConfidence");
  const metricHallucination = document.getElementById("metricHallucination");
  const metricSources = document.getElementById("metricSources");
  const metricRetries = document.getElementById("metricRetries");
  const metricTotalDuration = document.getElementById("metricTotalDuration");

  // Checkpoint Inspector
  const checkpointInspector = document.getElementById("checkpointInspector");
  const inspectorTitle = document.getElementById("inspectorTitle");
  const inspectorMeta = document.getElementById("inspectorMeta");
  const inspectorJson = document.getElementById("inspectorJson");
  const btnCloseInspector = document.getElementById("btnCloseInspector");

  // Modals
  const modalDocs = document.getElementById("modalDocs");
  const modalHistory = document.getElementById("modalHistory");
  const modalTelemetry = document.getElementById("modalTelemetry");
  const modalArchitecture = document.getElementById("modalArchitecture");

  const addDocForm = document.getElementById("addDocForm");
  const vectorSearchForm = document.getElementById("vectorSearchForm");
  const vectorSearchInput = document.getElementById("vectorSearchInput");
  const vectorSearchResults = document.getElementById("vectorSearchResults");
  const documentsList = document.getElementById("documentsList");
  const docsCountBadge = document.getElementById("docsCountBadge");
  const vocabCountBadge = document.getElementById("vocabCountBadge");

  const runHistoryList = document.getElementById("runHistoryList");
  const historySummaryText = document.getElementById("historySummaryText");

  const telemetryKpis = document.getElementById("telemetryKpis");
  const telemetryLogTableBody = document.getElementById("telemetryLogTableBody");

  // App state
  let currentReportMarkdown = "";
  let currentTopic = "";
  let activeEventSource = null;
  let streamFinishedCleanly = false;
  let currentCheckpoints = [];
  let selectedLogLevel = "ALL";

  const escapeHtml = (str) => {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  };

  const renderSafeMarkdown = (md) => {
    if (!window.marked) {
      return `<pre class="markdown-body">${escapeHtml(md)}</pre>`;
    }
    const rawHtml = window.marked.parse(md || "");
    const safeHtml = window.DOMPurify
      ? window.DOMPurify.sanitize(rawHtml)
      : rawHtml.replace(/<script[\s\S]*?<\/script>/gi, "");
    return `<div class="markdown-body">${safeHtml}</div>`;
  };

  // -------------------------------------------------------------
  // Health Check & Honest Mode Indicator
  // -------------------------------------------------------------
  const fetchHealth = async () => {
    try {
      const res = await fetch("/api/health");
      const data = await res.json();
      const isLive = data.mode === "live";
      statusDot.className = `pulse-dot ${isLive ? "live" : "local"}`;
      statusText.textContent = isLive ? "Gemini Live" : "Local TF-IDF Engine";
      systemStatus.title = `${data.provider} | ${data.vectorDocumentsCount} indexed docs`;
      archEngineDetail.innerHTML = isLive
        ? `Currently running in <strong>Live Mode</strong> powered by <code>${escapeHtml(data.provider)}</code> with <strong>${data.vectorDocumentsCount}</strong> indexed documents.`
        : `Currently running in <strong>Zero-Key Local Engine Mode</strong> (<code>${escapeHtml(data.provider)}</code>) with <strong>${data.vectorDocumentsCount}</strong> indexed documents.`;
    } catch {
      statusDot.className = "pulse-dot";
      statusText.textContent = "Offline";
    }
  };
  fetchHealth();

  // -------------------------------------------------------------
  // Tabs
  // -------------------------------------------------------------
  const activateTab = (tabName) => {
    document.querySelectorAll(".tab-btn").forEach(b => {
      b.classList.toggle("active", b.dataset.tab === tabName);
    });
    const map = {
      briefing: "paneBriefing",
      evidence: "paneEvidence",
      claims: "paneClaims",
      checkpoints: "paneCheckpoints"
    };
    document.querySelectorAll(".tab-pane").forEach(p => p.classList.remove("active"));
    const target = document.getElementById(map[tabName]);
    if (target) target.classList.add("active");
  };

  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => activateTab(btn.dataset.tab));
  });

  // -------------------------------------------------------------
  // Preset Chips
  // -------------------------------------------------------------
  document.querySelectorAll(".preset-chip").forEach(chip => {
    chip.addEventListener("click", () => {
      topicInput.value = chip.dataset.topic;
      topicInput.focus();
    });
  });

  // -------------------------------------------------------------
  // State-Graph Node Helpers
  // -------------------------------------------------------------
  const resetGraph = () => {
    currentCheckpoints = [];
    checkpointInspector.style.display = "none";
    cycleEdgeBar.classList.remove("triggered");
    cycleEdgeLabel.textContent = "↺ Conditional Edge: If confidence < 58%, route Node 03 → Node 01 to broaden queries & re-retrieve (max 1 retry)";
    for (let i = 1; i <= 4; i++) {
      const node = document.getElementById(`agentNode${i}`);
      const chip = document.getElementById(`node${i}Status`);
      const metric = document.getElementById(`node${i}Metric`);
      const conn = document.getElementById(`connector${i}`);
      if (node) node.className = "agent-node";
      if (chip) { chip.textContent = "Idle"; chip.className = "node-status-chip"; }
      if (metric) metric.textContent = "-- ms";
      if (conn) conn.classList.remove("active");
    }
  };

  const setAgentActive = (agentIndex, attempt = 1) => {
    const node = document.getElementById(`agentNode${agentIndex}`);
    const chip = document.getElementById(`node${agentIndex}Status`);
    if (node) {
      node.classList.add("active");
      node.classList.remove("completed");
    }
    if (chip) {
      chip.textContent = attempt > 1 ? `Retry #${attempt}...` : "Running...";
      chip.className = "node-status-chip status-running";
    }
    if (agentIndex > 1) {
      const prevConn = document.getElementById(`connector${agentIndex - 1}`);
      if (prevConn) prevConn.classList.add("active");
    }
  };

  const setAgentCompleted = (agentIndex, durationMs, attempt = 1) => {
    const node = document.getElementById(`agentNode${agentIndex}`);
    const chip = document.getElementById(`node${agentIndex}Status`);
    const metric = document.getElementById(`node${agentIndex}Metric`);
    if (node) {
      node.classList.remove("active");
      node.classList.add("completed", "clickable");
    }
    if (chip) {
      chip.textContent = attempt > 1 ? `Done (pass ${attempt})` : "Complete ✓";
      chip.className = "node-status-chip status-completed";
    }
    if (metric && durationMs !== undefined && durationMs !== null) {
      metric.textContent = `${durationMs} ms`;
    }
  };

  // Click any completed node to inspect its checkpoint(s)
  for (let i = 1; i <= 4; i++) {
    const node = document.getElementById(`agentNode${i}`);
    node.addEventListener("click", () => {
      const matching = currentCheckpoints.filter(cp => cp.agentIndex === i);
      if (matching.length === 0) return;

      document.querySelectorAll(".agent-node").forEach(n => n.classList.remove("selected"));
      node.classList.add("selected");

      const latest = matching[matching.length - 1];
      inspectorTitle.textContent = `Node 0${i}: ${latest.agentName}`;
      inspectorMeta.textContent = `mode=${latest.mode} · ${latest.durationMs} ms · ~${latest.tokens?.totalTokens ?? 0} tok · ${matching.length} pass(es)`;
      inspectorJson.textContent = JSON.stringify(
        matching.length === 1 ? latest : matching,
        null,
        2
      );
      checkpointInspector.style.display = "block";
    });
  }

  btnCloseInspector.addEventListener("click", () => {
    checkpointInspector.style.display = "none";
    document.querySelectorAll(".agent-node").forEach(n => n.classList.remove("selected"));
  });

  // -------------------------------------------------------------
  // Live Reasoning Terminal
  // -------------------------------------------------------------
  const appendStreamEntry = (kind, agentName, message, details = null) => {
    const entry = document.createElement("div");
    entry.className = `stream-entry ${kind}`;
    const timeStr = new Date().toLocaleTimeString();

    let detailsHtml = "";
    if (details) {
      const formatted = typeof details === "object" ? JSON.stringify(details, null, 2) : String(details);
      detailsHtml = `<div class="entry-details">${escapeHtml(formatted)}</div>`;
    }

    entry.innerHTML = `
      <div class="entry-header">
        <span class="entry-agent-name">${escapeHtml(agentName)}</span>
        <span class="entry-time">${timeStr}</span>
      </div>
      <div class="entry-msg">${escapeHtml(message)}</div>
      ${detailsHtml}
    `;
    streamTerminal.appendChild(entry);
    streamTerminal.scrollTop = streamTerminal.scrollHeight;
  };

  btnClearStream.addEventListener("click", () => {
    streamTerminal.innerHTML = `
      <div class="terminal-intro">
        <p class="term-dim">// Trace cleared. Submit a topic to stream new agent events.</p>
      </div>
    `;
  });

  // -------------------------------------------------------------
  // Render Completed Run Results (shared by SSE completion & Run Replay)
  // -------------------------------------------------------------
  const renderRunResults = (payload) => {
    const { mode, metrics, reportMarkdown, stateSummary, checkpoints } = payload;

    currentReportMarkdown = reportMarkdown || "";
    currentCheckpoints = checkpoints || [];

    // Mode chip
    runModeChip.style.display = "inline-flex";
    runModeChip.className = `mode-chip ${mode === "live" ? "live" : "local"}`;
    runModeChip.textContent = mode === "live" ? "Gemini Live" : "Local TF-IDF Engine";

    // Metrics Bar
    metricsBar.style.display = "grid";
    const conf = stateSummary.confidenceScore ?? 0;
    metricConfidence.textContent = `${conf}%`;
    metricConfidence.className = `m-value ${conf >= 75 ? "text-success" : conf >= 52 ? "text-warn" : "text-danger"}`;

    const risk = stateSummary.hallucinationRisk || "Unknown";
    metricHallucination.textContent = risk.split(" ")[0];
    metricHallucination.className = `m-value ${risk.startsWith("Low") ? "text-success" : risk.startsWith("Medium") ? "text-warn" : "text-danger"}`;

    metricSources.textContent = `${stateSummary.retrievedDocuments ?? 0} doc(s)`;
    metricRetries.textContent = `${metrics?.retries ?? 0}`;
    metricTotalDuration.textContent = `${metrics?.totalDurationMs ?? 0} ms`;

    // Briefing Markdown
    reportViewer.innerHTML = renderSafeMarkdown(currentReportMarkdown);
    reportActionButtons.style.display = "flex";

    // Evidence Tab
    const sources = stateSummary.groundedSources || [];
    tabEvidenceCount.textContent = sources.length;
    if (sources.length === 0) {
      evidenceContainer.innerHTML = `<div class="report-empty-state"><h4>No Sources Matched Threshold</h4><p>Ingest domain notes via <strong>Knowledge Base</strong> and re-run to see scored evidence here.</p></div>`;
    } else {
      evidenceContainer.innerHTML = sources.map(s => {
        const pct = Math.min(100, Math.round((s.score || 0) * 100));
        const terms = (s.matchedTerms || []).map(t => `<span class="term-chip">${escapeHtml(t)}</span>`).join("");
        return `
          <div class="evidence-card">
            <div class="evidence-header">
              <div>
                <div class="evidence-title">${escapeHtml(s.title)}</div>
                <div class="evidence-source">${escapeHtml(s.source)}</div>
              </div>
              <span class="score-pill">cos=${s.score}</span>
            </div>
            <div class="score-bar-track"><div class="score-bar-fill" style="width:${Math.max(4, pct)}%"></div></div>
            ${s.matchedByQuery ? `<div style="font-size:0.72rem;color:#676f67;font-family:var(--font-mono);">Best query: "${escapeHtml(s.matchedByQuery)}"</div>` : ""}
            ${terms ? `<div class="term-chips">${terms}</div>` : ""}
          </div>
        `;
      }).join("");
    }

    // Claims Audit Tab
    const claims = stateSummary.claimVerifications || [];
    tabClaimsCount.textContent = claims.length;
    if (claims.length === 0) {
      claimsContainer.innerHTML = `<div class="report-empty-state"><h4>Zero Unsupported Claims Emitted</h4><p>${escapeHtml(stateSummary.verificationNotes || "Insufficient grounded evidence.")}</p></div>`;
    } else {
      const notesBanner = `<div style="margin-bottom:0.8rem;font-size:0.81rem;color:#434a44;padding:0.65rem 0.85rem;border:1px solid var(--border);border-radius:6px;background:var(--bg-page);">${escapeHtml(stateSummary.verificationNotes || "")}</div>`;
      claimsContainer.innerHTML = notesBanner + claims.map(c => `
        <div class="claim-card">
          <div class="claim-header">
            <span class="verdict-badge verdict-${escapeHtml(c.status)}">${escapeHtml(c.status)}</span>
            <span class="claim-cite">sim=${c.similarityScore ?? "--"}</span>
          </div>
          <p class="claim-text">${escapeHtml(c.claim)}</p>
          <div class="claim-cite">Source: ${escapeHtml(c.sourceTitle)}</div>
        </div>
      `).join("");
    }

    // Checkpoints & Latency Breakdown Tab
    const maxDur = Math.max(1, ...currentCheckpoints.map(cp => cp.durationMs || 0));
    const barsHtml = currentCheckpoints.map(cp => {
      const width = Math.max(3, Math.round(((cp.durationMs || 0) / maxDur) * 100));
      return `
        <div class="latency-bar-row">
          <span class="latency-bar-label">Pass ${cp.attempt} · ${escapeHtml(cp.agentName)}</span>
          <div class="latency-bar-track"><div class="latency-bar-fill" style="width:${width}%"></div></div>
          <span class="latency-bar-val">${cp.durationMs} ms</span>
        </div>
      `;
    }).join("");

    const cardsHtml = currentCheckpoints.map(cp => `
      <div class="checkpoint-card">
        <div class="checkpoint-header">
          <strong style="font-size:0.84rem;color:var(--ink);">Step ${cp.step}: ${escapeHtml(cp.agentName)} (Pass ${cp.attempt})</strong>
          <span class="score-pill">${escapeHtml(cp.mode)} · ${cp.durationMs} ms · ~${cp.tokens?.totalTokens ?? 0} tok</span>
        </div>
        <pre class="inspector-json" style="max-height:180px;padding:0.65rem;background:var(--bg-code);border-radius:6px;">${escapeHtml(JSON.stringify(cp.output, null, 2))}</pre>
      </div>
    `).join("");

    checkpointsContainer.innerHTML = `
      <div style="margin-bottom:1rem;">
        <h4 style="font-size:0.86rem;color:var(--ink);margin-bottom:0.55rem;">Per-Node Execution Latency</h4>
        ${barsHtml}
      </div>
      ${cardsHtml}
    `;
  };

  // -------------------------------------------------------------
  // Execute Pipeline via SSE
  // -------------------------------------------------------------
  researchForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const topic = topicInput.value.trim();
    if (!topic) return;

    if (activeEventSource) {
      activeEventSource.close();
    }

    currentTopic = topic;
    streamFinishedCleanly = false;
    resetGraph();
    activateTab("briefing");

    btnRunPipeline.disabled = true;
    btnRunLabel.textContent = "Running...";
    pipelineStateBadge.textContent = "Active";
    pipelineStateBadge.style.color = "#143d30";
    runModeChip.style.display = "none";
    metricsBar.style.display = "none";
    reportActionButtons.style.display = "none";
    tabEvidenceCount.textContent = "0";
    tabClaimsCount.textContent = "0";

    reportViewer.innerHTML = `
      <div class="report-empty-state">
        <h4>Orchestrating 4 Specialized Agents</h4>
        <p>Coordinator → Hybrid Retrieval → Fact-Checker (with conditional retry) → Briefing...</p>
      </div>
    `;

    appendStreamEntry("entry-agent1", "Orchestrator", `Starting state graph for: "${topic}"`);

    const streamUrl = `/api/research/stream?topic=${encodeURIComponent(topic)}`;
    activeEventSource = new EventSource(streamUrl);

    activeEventSource.onmessage = (event) => {
      if (event.data === "[DONE]") {
        streamFinishedCleanly = true;
        activeEventSource.close();
        btnRunPipeline.disabled = false;
        btnRunLabel.textContent = "Orchestrate Agents";
        fetchHealth();
        return;
      }

      try {
        handlePipelineEvent(JSON.parse(event.data));
      } catch (err) {
        console.error("SSE parse error:", err);
      }
    };

    activeEventSource.onerror = () => {
      activeEventSource.close();
      btnRunPipeline.disabled = false;
      btnRunLabel.textContent = "Orchestrate Agents";
      if (!streamFinishedCleanly) {
        pipelineStateBadge.textContent = "Disconnected";
        pipelineStateBadge.style.color = "#8a2635";
        appendStreamEntry("entry-error", "SSE Connection", "Stream ended unexpectedly before completion.");
      }
    };
  });

  const handlePipelineEvent = (payload) => {
    const { event } = payload;

    if (event === "pipeline_started") {
      appendStreamEntry("entry-agent1", "StateGraph", payload.message);
    } else if (event === "agent_started") {
      setAgentActive(payload.agentIndex, payload.attempt || 1);
      appendStreamEntry(`entry-agent${payload.agentIndex}`, `${payload.agentName} (Pass ${payload.attempt || 1})`, payload.message);
    } else if (event === "agent_completed") {
      if (payload.checkpoint) currentCheckpoints.push(payload.checkpoint);
      setAgentCompleted(payload.agentIndex, payload.durationMs, payload.attempt || 1);
      appendStreamEntry(
        `entry-agent${payload.agentIndex}`,
        `${payload.agentName} · ${payload.durationMs} ms`,
        payload.summary,
        payload.data
      );
    } else if (event === "cycle_triggered") {
      cycleEdgeBar.classList.add("triggered");
      cycleEdgeLabel.textContent = `↺ Self-Correction Cycle Activated! ${payload.reason}`;
      appendStreamEntry("entry-cycle", "Conditional Edge (Node 03 → Node 01)", payload.reason);
      // Reset Node 1/2/3 visual state for pass 2
      [1, 2, 3].forEach(idx => {
        const n = document.getElementById(`agentNode${idx}`);
        if (n) { n.classList.remove("completed"); }
      });
    } else if (event === "pipeline_completed") {
      pipelineStateBadge.textContent = "Success ✓";
      pipelineStateBadge.style.color = "#143d30";
      document.getElementById("connector3")?.classList.add("active");
      renderRunResults(payload);
      appendStreamEntry(
        "entry-agent4",
        "StateGraph Complete",
        `Finished in ${payload.metrics.totalDurationMs} ms · retries=${payload.metrics.retries} · confidence=${payload.stateSummary.confidenceScore}%`
      );
    } else if (event === "pipeline_failed") {
      pipelineStateBadge.textContent = "Failed ✗";
      pipelineStateBadge.style.color = "#8a2635";
      appendStreamEntry("entry-error", "Orchestrator Error", payload.error);
      btnRunPipeline.disabled = false;
      btnRunLabel.textContent = "Orchestrate Agents";
    }
  };

  // Copy & Download Markdown
  btnCopyReport.addEventListener("click", () => {
    if (!currentReportMarkdown) return;
    navigator.clipboard.writeText(currentReportMarkdown).then(() => {
      btnCopyReport.textContent = "Copied ✓";
      setTimeout(() => { btnCopyReport.textContent = "Copy .md"; }, 1800);
    });
  });

  btnDownloadReport.addEventListener("click", () => {
    if (!currentReportMarkdown) return;
    const slug = (currentTopic || "research").toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 40);
    const blob = new Blob([currentReportMarkdown], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug}_briefing.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });

  // -------------------------------------------------------------
  // Modals (with Escape key support)
  // -------------------------------------------------------------
  const openModal = (modal) => modal.classList.add("open");
  const closeModal = (modal) => modal.classList.remove("open");

  document.querySelectorAll(".modal-close").forEach(btn => {
    btn.addEventListener("click", () => {
      const m = document.getElementById(btn.dataset.close);
      if (m) closeModal(m);
    });
  });

  document.querySelectorAll(".modal-backdrop").forEach(backdrop => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) closeModal(backdrop);
    });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.querySelectorAll(".modal-backdrop.open").forEach(m => closeModal(m));
    }
  });

  // Knowledge Base Modal
  document.getElementById("btnOpenDocs").addEventListener("click", () => {
    loadVectorDocuments();
    openModal(modalDocs);
  });

  const loadVectorDocuments = async () => {
    try {
      const res = await fetch("/api/vector/documents");
      const data = await res.json();
      docsCountBadge.textContent = data.total;
      vocabCountBadge.textContent = data.stats?.vocabularySize ?? 0;

      documentsList.innerHTML = data.documents.map(d => `
        <div class="doc-item-card">
          <div class="doc-item-header">
            <span class="doc-item-title">${escapeHtml(d.title)}</span>
            <span class="doc-item-source">${escapeHtml(d.source)}</span>
          </div>
          <p class="doc-item-snippet">${escapeHtml(d.content.slice(0, 210))}${d.content.length > 210 ? "..." : ""}</p>
          <div class="doc-item-meta">
            <div class="term-chips">${(d.tags || []).slice(0, 5).map(t => `<span class="term-chip">${escapeHtml(t)}</span>`).join("")}</div>
            <button type="button" class="btn-danger-sm btn-delete-doc" data-id="${escapeHtml(d.id)}">Delete</button>
          </div>
        </div>
      `).join("");

      document.querySelectorAll(".btn-delete-doc").forEach(btn => {
        btn.addEventListener("click", async () => {
          await fetch(`/api/vector/documents/${encodeURIComponent(btn.dataset.id)}`, { method: "DELETE" });
          loadVectorDocuments();
          fetchHealth();
        });
      });
    } catch (err) {
      console.error("Failed to load vector docs:", err);
    }
  };

  vectorSearchForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = vectorSearchInput.value.trim();
    if (!q) return;
    const res = await fetch(`/api/vector/search?q=${encodeURIComponent(q)}&topK=4`);
    const data = await res.json();
    if (!data.results || data.results.length === 0) {
      vectorSearchResults.innerHTML = `<div class="term-dim" style="font-size:0.76rem;">No matches found.</div>`;
      return;
    }
    vectorSearchResults.innerHTML = data.results.map(r => `
      <div class="search-hit">
        <div style="display:flex;justify-content:space-between;gap:0.5rem;">
          <strong>${escapeHtml(r.title)}</strong>
          <span class="score-pill">cos=${r.similarityScore}</span>
        </div>
        <div style="color:#676f67;font-size:0.7rem;margin-top:2px;">Matched: ${(r.matchedTerms || []).join(", ") || "—"} (${data.durationMs} ms)</div>
      </div>
    `).join("");
  });

  addDocForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = document.getElementById("newDocTitle").value.trim();
    const content = document.getElementById("newDocContent").value.trim();
    const source = document.getElementById("newDocSource").value.trim();
    const tags = document.getElementById("newDocTags").value.trim();
    if (!title || !content) return;

    const res = await fetch("/api/vector/documents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, content, source, tags })
    });
    if (res.ok) {
      addDocForm.reset();
      loadVectorDocuments();
      fetchHealth();
    }
  });

  document.getElementById("btnResetDocs").addEventListener("click", async () => {
    await fetch("/api/vector/reset", { method: "POST" });
    loadVectorDocuments();
    fetchHealth();
  });

  // Run History Modal
  document.getElementById("btnOpenHistory").addEventListener("click", () => {
    loadRunHistory();
    openModal(modalHistory);
  });

  const loadRunHistory = async () => {
    const res = await fetch("/api/research/runs?limit=20");
    const data = await res.json();
    historySummaryText.textContent = `${data.metrics.totalRuns} run(s) · Avg confidence ${data.metrics.avgConfidence}% · ${data.metrics.totalRetriesTriggered} retry cycle(s)`;

    if (!data.runs || data.runs.length === 0) {
      runHistoryList.innerHTML = `<div class="report-empty-state" style="min-height:180px;"><p>No runs recorded yet. Execute a pipeline to populate history.</p></div>`;
      return;
    }

    runHistoryList.innerHTML = data.runs.map(r => `
      <div class="history-item">
        <div class="history-item-header">
          <div>
            <div class="doc-item-title">${escapeHtml(r.topic)}</div>
            <div class="doc-item-source">${new Date(r.createdAt).toLocaleString()} · ${escapeHtml(r.mode)} · ${r.totalDurationMs} ms · retries=${r.retries}</div>
          </div>
          <div style="display:flex;align-items:center;gap:0.5rem;">
            <span class="verdict-badge verdict-${r.confidenceScore >= 75 ? "VERIFIED" : r.confidenceScore >= 52 ? "PARTIAL" : "WEAK"}">${r.confidenceScore}%</span>
            <button type="button" class="btn-secondary-sm btn-replay-run" data-run-id="${escapeHtml(r.runId)}">Load</button>
          </div>
        </div>
      </div>
    `).join("");

    document.querySelectorAll(".btn-replay-run").forEach(btn => {
      btn.addEventListener("click", async () => {
        const resRun = await fetch(`/api/research/runs/${encodeURIComponent(btn.dataset.runId)}`);
        if (!resRun.ok) return;
        const run = await resRun.json();
        replayRunState(run);
        closeModal(modalHistory);
      });
    });
  };

  const replayRunState = (run) => {
    resetGraph();
    currentTopic = run.topic;
    topicInput.value = run.topic;
    pipelineStateBadge.textContent = "Replayed ✓";
    pipelineStateBadge.style.color = "#143d30";

    const lastAttemptByNode = {};
    for (const cp of run.checkpoints || []) {
      lastAttemptByNode[cp.agentIndex] = cp;
    }
    for (let i = 1; i <= 4; i++) {
      const cp = lastAttemptByNode[i];
      if (cp) {
        setAgentCompleted(i, cp.durationMs, cp.attempt);
        if (i < 4) document.getElementById(`connector${i}`)?.classList.add("active");
      }
    }
    if ((run.metrics?.retries || 0) > 0) {
      cycleEdgeBar.classList.add("triggered");
      cycleEdgeLabel.textContent = `↺ Self-Correction Cycle ran ${run.metrics.retries} time(s) during this execution.`;
    }

    renderRunResults({
      mode: run.mode,
      metrics: run.metrics,
      reportMarkdown: run.finalReport?.markdown || "",
      stateSummary: {
        searchQueries: run.coordinatorPlan?.searchQueries || [],
        retrievedDocuments: run.retrievalResult?.totalRetrieved || 0,
        groundedSources: run.retrievalResult?.groundedSources || [],
        claimVerifications: run.synthesisResult?.claimVerifications || [],
        verificationNotes: run.synthesisResult?.verificationNotes || "",
        confidenceScore: run.synthesisResult?.confidenceScore ?? 0,
        hallucinationRisk: run.synthesisResult?.hallucinationRisk || "Unknown",
        uncoveredTerms: run.synthesisResult?.uncoveredTerms || []
      },
      checkpoints: run.checkpoints || []
    });
    appendStreamEntry("entry-agent4", "Run Replay", `Loaded persisted run ${run.runId} ("${run.topic}")`);
    activateTab("briefing");
  };

  document.getElementById("btnClearHistory").addEventListener("click", async () => {
    await fetch("/api/research/runs", { method: "DELETE" });
    loadRunHistory();
  });

  // Telemetry Modal
  document.getElementById("btnOpenTelemetry").addEventListener("click", () => {
    loadTelemetryLogs();
    openModal(modalTelemetry);
  });

  document.querySelectorAll(".filter-pill").forEach(pill => {
    pill.addEventListener("click", () => {
      document.querySelectorAll(".filter-pill").forEach(p => p.classList.remove("active"));
      pill.classList.add("active");
      selectedLogLevel = pill.dataset.level;
      loadTelemetryLogs();
    });
  });

  document.getElementById("btnRefreshLogs").addEventListener("click", loadTelemetryLogs);
  document.getElementById("btnClearLogs").addEventListener("click", async () => {
    await fetch("/api/observability/logs", { method: "DELETE" });
    loadTelemetryLogs();
  });

  async function loadTelemetryLogs() {
    const res = await fetch(`/api/observability/logs?limit=60&level=${encodeURIComponent(selectedLogLevel)}`);
    const data = await res.json();
    const rm = data.runMetrics || {};

    telemetryKpis.innerHTML = `
      <div class="metric-card"><span class="m-label">Total Runs</span><span class="m-value">${rm.totalRuns ?? 0}</span></div>
      <div class="metric-card"><span class="m-label">Avg Confidence</span><span class="m-value text-accent">${rm.avgConfidence ?? 0}%</span></div>
      <div class="metric-card"><span class="m-label">Avg Latency</span><span class="m-value">${rm.avgDurationMs ?? 0} ms</span></div>
      <div class="metric-card"><span class="m-label">Retry Cycles</span><span class="m-value text-warn">${rm.totalRetriesTriggered ?? 0}</span></div>
      <div class="metric-card"><span class="m-label">Log Entries</span><span class="m-value">${data.summary?.total ?? 0}</span></div>
    `;

    telemetryLogTableBody.innerHTML = (data.logs || []).map(log => {
      const color = log.level === "ERROR" ? "#8a2635" : log.level === "WARN" ? "#855617" : "#143d30";
      return `
        <tr>
          <td>${new Date(log.timestamp).toLocaleTimeString()}</td>
          <td style="color:${color};font-weight:600;">${escapeHtml(log.level)}</td>
          <td style="font-weight:600;">${escapeHtml(log.agent)}</td>
          <td>${escapeHtml(log.action)}</td>
          <td style="color:#434a44;max-width:260px;word-break:break-word;">${escapeHtml(JSON.stringify(log.details))}</td>
        </tr>
      `;
    }).join("") || `<tr><td colspan="5" style="text-align:center;color:#676f67;">No logs matching filter.</td></tr>`;
  }

  // Architecture Modal
  document.getElementById("btnOpenArchitecture").addEventListener("click", () => {
    fetchHealth();
    openModal(modalArchitecture);
  });
});
