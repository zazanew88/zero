# ZERO OS — PROVIDER.MD
*FreeLLMAPI & External Multi-Provider Routing Directives, Fallback Rules, and Endpoint Governance*

---

## 1. Provider Nature & Operational Scope
- **Name:** FreeLLMAPI / External Provider Router
- **Role:** Sovereign fallback, local LLM gateway (Ollama, LM Studio, vLLM, OpenRouter, or custom OpenAI-compatible endpoints), and cost-free execution tier for ZERO OS.
- **Form:** OpenAI-compatible chat completion endpoint (`/chat/completions`) handling structured prompts, ReAct tool calls, and multi-step streaming.

---

## 2. Compliance & Directives for FreeLLMAPI / External Models
When ZERO routes a task through FreeLLMAPI or any external provider:
- **Strict Adherence:** The external model MUST strictly obey the constitutional rules defined in `soul.md`, the role specialization in `agent.md`, and the tool safety protocols in `skill.md`.
- **Tool Schema Compatibility:** When executing ReAct tool loops, FreeLLMAPI models must correctly interpret OpenAI-compatible function declarations and return valid tool call JSON payloads.
- **Failover Resilience:** If FreeLLMAPI experiences latency or connection timeouts, the system gracefully falls back to Google Gemini or caches the state to `.zero_data/zero_store.json`.
- **Credential Security:** External API keys (`freellmApiKey`) passed to the provider router are kept strictly in backend memory and environment variables; never leaked to client logs or chat outputs.

---

## 3. Custom Provider Directives & Endpoint Rules
*(You can append custom headers, custom endpoint routing rules, model parameters, or prompt tweaks for FreeLLMAPI below)*
<!-- USER CUSTOM PROVIDER RULES START -->
<!-- USER CUSTOM PROVIDER RULES END -->
