/**
 * Observability & Telemetry Logger
 * Tracks structured lifecycle events, latency, token usage, and state transitions.
 */

class AgentLogger {
  constructor() {
    this.logs = [];
    this.maxLogs = 500;
  }

  log(agentName, action, details = {}, level = "INFO") {
    const entry = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      agent: agentName,
      action,
      details: details || {},
      level: String(level).toUpperCase()
    };
    this.logs.unshift(entry);
    if (this.logs.length > this.maxLogs) {
      this.logs.pop();
    }
    if (process.env.NODE_ENV !== "test") {
      console.log(`[${entry.timestamp}] [${entry.level}] [${entry.agent}] ${entry.action}`);
    }
    return entry;
  }

  info(agent, action, details) {
    return this.log(agent, action, details, "INFO");
  }

  warn(agent, action, details) {
    return this.log(agent, action, details, "WARN");
  }

  error(agent, action, details) {
    return this.log(agent, action, details, "ERROR");
  }

  getLogs(options = {}) {
    const limit = typeof options === "number" ? options : (options.limit || 50);
    const levelFilter = options.level ? String(options.level).toUpperCase() : null;
    const agentFilter = options.agent ? String(options.agent).toLowerCase() : null;

    let filtered = this.logs;
    if (levelFilter && levelFilter !== "ALL") {
      filtered = filtered.filter(l => l.level === levelFilter);
    }
    if (agentFilter) {
      filtered = filtered.filter(l => l.agent.toLowerCase().includes(agentFilter));
    }
    return filtered.slice(0, limit);
  }

  getSummary() {
    const counts = { INFO: 0, WARN: 0, ERROR: 0 };
    for (const l of this.logs) {
      counts[l.level] = (counts[l.level] || 0) + 1;
    }
    return {
      total: this.logs.length,
      counts
    };
  }

  clear() {
    this.logs = [];
  }
}

module.exports = new AgentLogger();
