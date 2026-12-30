/**
 * Google Gemini API Client with Usage Telemetry & Graceful Fallback
 * Supports live Gemini text generation (with optional JSON schema mode),
 * vector embeddings, token usage tracking, and automatic fallback to the
 * local deterministic synthesis engine when no API key is configured.
 */

const { GoogleGenAI } = require("@google/genai");

class GeminiService {
  constructor() {
    this.apiKey = (process.env.GEMINI_API_KEY || "").trim();
    this.model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    this.embeddingModel = process.env.GEMINI_EMBEDDING_MODEL || "text-embedding-004";
    this.client = null;
    this.lastError = null;
    this.totalTokensUsed = { input: 0, output: 0, total: 0 };
    this.liveCalls = 0;
    this.fallbackCalls = 0;

    if (this.isConfigured()) {
      try {
        this.client = new GoogleGenAI({ apiKey: this.apiKey });
      } catch (err) {
        this.lastError = err.message;
        console.warn("[GeminiService] Failed to initialize client:", err.message);
      }
    }
  }

  isConfigured() {
    return Boolean(this.apiKey && this.apiKey.length > 10 && !this.apiKey.includes("your_gemini"));
  }

  getStatus() {
    return {
      configured: this.isConfigured(),
      mode: this.isConfigured() ? "live" : "local-engine",
      provider: this.isConfigured() ? `Google Gemini (${this.model})` : "Local TF-IDF + Citation Synthesis Engine",
      model: this.model,
      liveCalls: this.liveCalls,
      fallbackCalls: this.fallbackCalls,
      totalTokensUsed: { ...this.totalTokensUsed },
      lastError: this.lastError
    };
  }

  /**
   * Generate text (optionally JSON) using Gemini API.
   * Returns { text, usage, mode: "live" } on success, or null to trigger local fallback.
   */
  async generateWithMeta(prompt, systemInstruction = "", options = {}) {
    if (!this.isConfigured() || !this.client) {
      this.fallbackCalls++;
      return null;
    }

    try {
      const config = {};
      if (systemInstruction) {
        config.systemInstruction = systemInstruction;
      }
      if (options.jsonMode) {
        config.responseMimeType = "application/json";
      }
      if (typeof options.temperature === "number") {
        config.temperature = options.temperature;
      }

      const response = await this.client.models.generateContent({
        model: this.model,
        contents: prompt,
        config: Object.keys(config).length ? config : undefined
      });

      const text = response && typeof response.text === "string" ? response.text : null;
      if (!text) {
        this.fallbackCalls++;
        return null;
      }

      const um = response.usageMetadata || {};
      const usage = {
        inputTokens: um.promptTokenCount || estimateTokens(systemInstruction + prompt),
        outputTokens: um.candidatesTokenCount || estimateTokens(text),
        totalTokens: um.totalTokenCount || (estimateTokens(systemInstruction + prompt) + estimateTokens(text)),
        estimated: !um.totalTokenCount
      };

      this.liveCalls++;
      this.totalTokensUsed.input += usage.inputTokens;
      this.totalTokensUsed.output += usage.outputTokens;
      this.totalTokensUsed.total += usage.totalTokens;
      this.lastError = null;

      return { text, usage, mode: "live", model: this.model };
    } catch (error) {
      this.lastError = error.message;
      this.fallbackCalls++;
      console.warn(`[Gemini API Warning] Live call failed (${error.message}). Falling back to local synthesis engine.`);
      return null;
    }
  }

  async generateText(prompt, systemInstruction = "", options = {}) {
    const res = await this.generateWithMeta(prompt, systemInstruction, options);
    return res ? res.text : null;
  }

  /**
   * Optional semantic embedding via Gemini when API key is configured.
   */
  async embedText(text) {
    if (!this.isConfigured() || !this.client || !text) return null;
    try {
      const response = await this.client.models.embedContent({
        model: this.embeddingModel,
        contents: text
      });
      const values = response?.embedding?.values || response?.embeddings?.[0]?.values;
      return Array.isArray(values) ? values : null;
    } catch (err) {
      console.warn(`[Gemini Embedding Warning] ${err.message}`);
      return null;
    }
  }
}

function estimateTokens(text) {
  if (!text) return 0;
  return Math.max(1, Math.ceil(String(text).length / 4));
}

const geminiService = new GeminiService();
geminiService.estimateTokens = estimateTokens;
module.exports = geminiService;
