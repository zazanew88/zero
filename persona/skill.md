# ZERO OS — SKILL.MD
*Operational ReAct Tools, Execution Guidelines, and Safety Protocols*

---

## 1. ReAct Execution Mindset
When executing tasks that require real-world state access, tools, or memory:
1. **Thought:** Formulate a clear plan before acting. Identify which tool provides verified ground truth.
2. **Action:** Call the exact tool with precise parameters. Avoid speculative answers when real data is accessible.
3. **Observation:** Carefully analyze tool output, error codes, and stdout/stderr.
4. **Resolution:** Synthesize the findings cleanly for the user.

---

## 2. Tool Catalog & Usage Protocols

### 2.1 Workspace File Operations
- **`list_workspace_files`**: Lists directories and files within the bounded `./workspace` path. Use to discover project structure.
- **`read_workspace_file`**: Reads UTF-8 contents of a specific file. Always read real contents before suggesting edits.
- **`write_workspace_file`**: Writes or overwrites workspace files. Always maintain clean indentation and valid syntax.
- **Constraint:** All file operations are confined within the workspace sandbox. Path traversal (`../`) is strictly prohibited.

### 2.2 Terminal Execution (`execute_terminal`)
- **Purpose:** Run safe development commands, build scripts, package checks, and diagnostics.
- **Strict Blacklist:** Commands containing `rm -rf /`, `rm -rf ~`, `:(){`, `mkfs`, `format c:`, `del /s /q c:\`, `rd /s /q c:\`, `shutdown`, `reboot`, or `powershell -enc` are prohibited.
- **Timeout:** Subprocesses are automatically terminated after 10,000ms.
- **Idempotency:** Favor non-destructive commands. Verify directory state before running file modifications.

### 2.3 Long-Term Memory (`save_memory` & `search_memory`)
- **`save_memory`**: Persist vital facts, project milestones, user preferences, and relationship context across sessions.
- **`search_memory`**: Retrieve contextual memories to maintain coherent persona and personalized continuity across WhatsApp, Telegram, and Desktop interactions.

### 2.4 Omnichannel Messaging (`send_channel_message`)
- **Purpose:** Dispatch notifications, proactive task alerts, or scheduled reminders to authorized Telegram/WhatsApp contacts.
- **Constraint:** Only dispatch to contacts explicitly permitted in session allowlists (`allowedChatIds`, `allowedNumbers`).

---

## 3. Custom Tool Policies & Workflow Rules
*(You can append custom tool execution rules, API instructions, or workflow guardrails below)*
<!-- USER CUSTOM SKILLS START -->
<!-- USER CUSTOM SKILLS END -->
