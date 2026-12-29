# Garden - local-first growth workspace

An independently implemented open-source design study inspired by Eden by MONSTER13LIAR, not affiliated with Eden. No original account data or paywall bypass is included. Garden offers a real locally persisted lead pipeline and premium-style discovery, analytics and agent workflows.

## Quick start (without AI)
Requires Node.js 22.13+ (24 recommended). Run:

    npm ci
    npm start

Open http://127.0.0.1:4185/app/. Your SQLite database is saved to .garden-data/workspace.sqlite, excluded from Git. Settings → Data supports workspace JSON import/export; Analytics offers CSV. These JSON/CSV exports include workspace records, not the separate agent-run, site-audit or discovery-round history tables. To back up everything, stop Garden, then make a copy of the complete .garden-data directory (including any SQLite WAL/SHM files). API is bound only to loopback, validates the browser origin and consumes a write token with revision checks. Do not expose it to the internet. Any local process able to reach the loopback server can access this single workspace; use only on a trusted computer.

- Discovery searches public Hacker News discussions, GitHub issues, public developer profiles, and repositories using user-entered query terms, or ranks saved records. Creator results are public profiles, not measured influencer reach. Public search requires network access and may be rate-limited. Each public search creates a dated local discovery round of up to 12 public results; reopen previous rounds and select several results to save in a single revision-checked SQLite transaction. Already saved exact source URLs are deduplicated; renamed profiles or manually entered URL variants may still create duplicates. Removing a round does not remove saved leads. History is capped at 100 rounds with explicit removal instead of silent eviction. No external messages are posted.
- Activity reports are computed from manually saved records, marked-sent counts, date/channel trends, record completeness and actionable tasks. They cannot measure actual conversions or social reach.
- Reddit, X, LinkedIn, TikTok and Instagram remain manual channels; their licensed APIs/accounts are not connected.
- Research runs a bounded, public HTTPS static HTML metadata audit, or analyzes pasted HTML on-device. It saves up to 50 extracted metadata snapshots; no original pasted HTML or credentials are stored. The audit is not a ranking, traffic or AI-visibility measurement.
- Agent run history saves the explicit user prompt, status, output and source revision locally. Old revision results can be reviewed/copied but must be regenerated before replacing current workspace data. Run one Garden server per database; interrupted runs are marked when it restarts.
- Three.js renders original animated mascots where WebGL2 is supported; static rendering is the fallback.

## On-device AI, optional
Garden uses the actual OpenAI Agents SDK with a loopback llama.cpp chat-completions model by default. SDK tracing is disabled and outgoing inference is constrained to the local endpoint. It never sends a social message, and only read-only workspace context is used for bounded question/strategy/draft tasks. The user must review and explicitly save drafts or notes. Small models can be wrong.

Install the official llama.cpp runtime for your OS and a compatible GGUF model separately. For the tested Windows baseline:

- llama.cpp CPU Windows x64 b13800: https://github.com/ggml-org/llama.cpp/releases/download/b13800/llama-b13800-bin-win-cpu-x64.zip
- SHA-256: a019e2390e76e5dcc7a09d851feff3f2cd707192878ac02ccdea655294060822
- Qwen2.5-1.5B-Instruct Q4_K_M (Apache 2.0): https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/qwen2.5-1.5b-instruct-q4_k_m.gguf
- SHA-256: 6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e

Verify both downloads with Get-FileHash (the launcher rechecks the model only; manually verify the runtime archive before extraction), extract the runtime outside the repo, run npm ci in Garden, then from PowerShell launch:

    .\scripts\start-local-ai.ps1 -Runtime 'C:\path\llama-server.exe' -Model 'C:\path\qwen2.5-1.5b-instruct-q4_k_m.gguf'

This starts both services using a random local model API key, CPU-only, three threads, a 4096 context, and a single request at a time. Closing the launcher stops the model. If the machine is busy, use Garden without AI. No cloud billing or commercial API keys are required. For manual setups set GARDEN_AI_PORT, GARDEN_AI_MODEL and GARDEN_AI_KEY to match your authenticated local server; keep GARDEN_AI_KEY out of source control. GARDEN_AI_ADAPTER=direct uses the dependency-free local chat adapter instead. The model files/runtime are intentionally not distributed in this repository.

## Tests
    npm test

Tests cover business rules, SQLite persistence, concurrent writes, origin/token checks, report/CSV guards, discovery source restrictions and local AI adapter responses against isolated fixtures.

## Credits
Skins UI (MIT) Depth button, Depth progress and Clay card adapted from pinned source d1afb4f87641621e1b1942d6fe10e389b27f542d: https://github.com/ksparth12/skins-ui/tree/d1afb4f87641621e1b1942d6fe10e389b27f542d/registry. The native CSS port is not the React component itself.
Three.js r180 (MIT) locally vendored: https://github.com/mrdoob/three.js.
Geist and Newsreader under their OFL notices in dist/assets. Landscape: Thomas Cole, The Garden of Eden (1828), public-domain painting. Original mascots rendered from geometry. Original Garden code is MIT, with third-party notices retained. OpenAI Agents SDK, llama.cpp and Qwen model are separately licensed; see upstream projects.
