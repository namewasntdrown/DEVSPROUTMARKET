
  # Greeting User

  This is a code bundle for Greeting User. The original project is available at https://www.figma.com/design/V5dDLnoAEMk701DdafbSgr/Greeting-User.

  ## Running the code

  Use Node `20.19.0` or newer in the `20.x` line. `Vite 8` in this repo requires `^20.19.0 || >=22.12.0`.
  The repo now ships a runtime wrapper in [`deploy/with-supported-node.sh`](./deploy/with-supported-node.sh) that looks for a compatible Node in `nvm`, `volta`, `fnm`, or the system path.

  Run `npm i` to install the dependencies.

  Put local secrets into `.env.local`. Use `.env.example` as the template.

  Run `npm run dev` to start the frontend development server.

  Run `npm run dev:backend` to start the backend API on `http://localhost:4000`.

  Run `npm run build` to create the production frontend bundle in `dist/`.
  `npm run build`, `npm run dev`, `npm run start`, and the Prisma scripts all go through the runtime wrapper, so they fail with a clear message instead of crashing on an unsupported Node binary.

  Run `npm run start` to serve both the API and the built frontend from one Node process. Set `HOST=0.0.0.0` and `PORT` in your deployment environment as needed.

  Persistent backend storage now uses PostgreSQL via Prisma. Set `DATABASE_URL` in `.env.local`, then run `npm run prisma:generate` and `npm run prisma:push` before the first backend start on a new environment.

  Asset upload foundation now uses signed upload intents. The default provider is local disk storage under `storage/uploads`, configured by `UPLOAD_STORAGE_PROVIDER=local` and `UPLOAD_STORAGE_ROOT`. In production the API surface is ready for a future S3-compatible provider, but the current build ships with the local provider only.
  Upload-mode collection imports now expect a ZIP archive in this shape:

  ```text
  manifest.json          # optional
  images/1.png
  images/2.png
  metadata/1.json
  metadata/2.json
  ```

  Each file in `metadata/` must have a matching image basename in `images/`. The importer accepts `png`, `jpg`, `jpeg`, `webp`, `gif`, and `svg` images, validates JSON metadata, and rejects unexpected paths or duplicate basenames.

  Generate-mode imports now also support a layers ZIP in this shape:

  ```text
  manifest.json          # optional storefront defaults
  rules.json             # optional trait weights / required flags
  layers/Background/Blue.png
  layers/Background/Gold.png
  layers/Eyes/Normal.png
  layers/Eyes/Laser.png
  ```

  Every layer asset must use `layers/<group>/<variant>.<ext>`. The importer turns folders into trait groups, variants into weighted trait options, computes the maximum unique combination count, and renders a preview set directly from the ZIP.

  Collection publishing now runs in the background through DB-backed publish jobs instead of one long HTTP request. This applies both to the final step in the Create wizard and to later re-publishes from Manage.

  Publish job lifecycle:

  ```text
  pending   -> queued and waiting for the worker loop
  running   -> actively building published config / items / previews
  completed -> publish finished and the collection snapshot is live
  failed    -> publish stopped with an error and can be retried
  canceled  -> publish was intentionally stopped before completion
  ```

  Operational notes:

  - only one active publish job is allowed per collection
  - draft config edits are blocked while a publish job is `pending` or `running`
  - stale jobs are automatically reclaimed by the backend loop and moved out of the active state
  - the Manage page now exposes `Retry Publish`, `Cancel Publish`, and `Resume Publish` actions on top of the same publish job API

  Relevant backend routes:

  ```text
  POST /api/collections/:id/publish
  GET  /api/publish-jobs/:id
  POST /api/publish-jobs/:id/retry
  POST /api/publish-jobs/:id/cancel
  ```

  Ready-to-use deployment files are in `deploy/`: `sproutfolders.service` for `systemd` and `Caddyfile` for automatic HTTPS with Caddy.
  The `systemd` unit now starts the app through `deploy/run-backend.sh`, so production is no longer pinned to `/usr/local/bin/node`.

  If you use `nvm`, run `nvm install && nvm use` in the project root to pick up [.nvmrc](./.nvmrc).
  If your supported Node binary lives elsewhere, export `NODE_BIN=/absolute/path/to/node` before running the wrapper scripts.

  Run `npm run telegram:setup` to configure the Telegram bot menu button and commands for the Mini App.

  The Vite dev server proxies `/api/*` requests to the backend automatically.

  For Telegram Mini Apps, the domain in `TELEGRAM_MINI_APP_URL` must be reachable over public HTTPS. If the menu button does nothing, verify that the domain itself opens in a browser first.

  ## Production runbook

  ### Environment variables

  | Variable | Purpose |
  |---|---|
  | `DATABASE_URL` | Prisma connection string (include `?schema=public` for Prisma; `deploy/backup.sh` strips it for `pg_dump`). |
  | `TELEGRAM_BOT_TOKEN` | Telegram Bot API token for @onmintbot. Never committed. |
  | `TELEGRAM_WEBHOOK_SECRET` | Shared secret verifying Telegram webhook calls. |
  | `TELEGRAM_INIT_DATA_MAX_AGE_SECONDS` | TTL for accepting a Telegram initData blob. Keep ≤ 600 — paired with the `TelegramInitDataNonce` replay table, this bounds the replay window. |
  | `BOT_USERNAME` | Used to compose `_by_<botusername>` sticker-set names. |
  | `ALLOWED_ORIGINS` | Comma-separated list of origins allowed for CORS. Cross-origin requests from other origins receive no CORS headers and are blocked by the browser. |
  | `PUBLIC_BASE_URL` | Absolute base URL used when signing `/api/public/sticker-refs/<token>` links for AI providers. |
  | `PUBLIC_REF_TOKEN_SECRET` | HMAC secret for the public sticker-ref tokens. Rotate to invalidate all outstanding links. |
  | `AI_VIDEO_PROVIDER` | Primary AI video provider. Supported: `mock`, `luma`, `veo` (alias for `google_veo`). Defaults to `veo` in production and `mock` in dev. |
  | `AI_FALLBACK_PROVIDER` | Optional fallback provider wrapped around the primary. Retries are triggered on `429/5xx/AbortError/DAILY_BUDGET_EXCEEDED`. |
  | `AI_DAILY_USER_BUDGET_USD` | Hard daily per-user cap in dollars. Exceeding returns `429 { code: "DAILY_BUDGET_EXCEEDED", resetAt }`. |
  | `GEMINI_API_KEY` | API key for Google Veo 3.1 (via `@google/genai`). |
  | `LUMA_API_KEY` | API key for Luma Ray 2 Flash. |
  | `VEO_LITE_MODEL` / `VEO_FAST_MODEL` | Optional model-id overrides; default to `veo-3.1-lite` / `veo-3.1`. |
  | `TON_PROOF_ALLOWED_DOMAINS` | Domains that are accepted as the `domain` in a ton-proof signature. |
  | `UPLOAD_STORAGE_PROVIDER` / `UPLOAD_STORAGE_ROOT` / `UPLOAD_TOKEN_TTL_SECONDS` | Local storage config. S3 is not wired yet. |

  ### Switching AI providers

  - **Default (recommended):** `AI_VIDEO_PROVIDER=veo` + `AI_FALLBACK_PROVIDER=luma`. Best quality with graceful degradation.
  - **Economy:** `AI_VIDEO_PROVIDER=luma` only. Leave `AI_FALLBACK_PROVIDER` empty.
  - **Dev / CI:** `AI_VIDEO_PROVIDER=mock` produces SVG stand-ins and never calls a paid API.
  - Premium+ (`useFastModel: true` per job) is enabled when the primary is Veo; the wizard shows a checkbox that switches the per-job generation to `veo-3.1` instead of `veo-3.1-lite`.

  ### Workers and health

  - `/api/health` returns `{ ok, ffmpeg, ffprobe, db: { ok, latencyMs }, workers, uptimeSec, nodeVersion }` and responds `503` when any check is failing.
  - Background workers record a heartbeat each tick. Keys currently reported:
    - `publish` — collection publish job worker (1.5 s tick).
    - `stickerGen` — AI-generation worker (15 s tick).
    - `claim` — Telegram sticker claim worker (10 s tick).
  - `sticker-claim` rows transition `pending → creating → ready | failed`. Stuck `creating` rows are reset to `pending` after 2 minutes; attempts are capped at 3.

  ### Database backups

  - `deploy/backup.sh` runs `pg_dump` (stripping the `?schema=...` query params) with gzip.
  - Installed via crontab as `30 3 * * * /root/Greeting\ User/deploy/backup.sh >> /var/log/onmint-backup.log 2>&1`.
  - Output: `/var/backups/onmint/sproutfolders-<UTC>.sql.gz`; retention 14 days.
  - **Restore drill:** `gunzip -c <file>.sql.gz | psql <DATABASE_URL_WITHOUT_QUERY>`.

  ### Adding a new AI provider

  1. Implement a class with `createStickerVideo(input)`, `getGenerationStatus(id)`, `downloadGeneration(id)` in `backend/lib/sticker-ai.mjs`. Expose `.name` matching the enum value (add it to `StickerGenerationProvider` in `prisma/schema.prisma` if new).
  2. Extend `instantiateNamedProvider()` and `getProviderCostCentsPerClip()` with the new provider.
  3. Run `prisma db push` and restart the backend.
  4. Rotate `AI_VIDEO_PROVIDER`/`AI_FALLBACK_PROVIDER` to the new value without a code change.

  ## Telegram TGS generation

  OnMint includes a backend pipeline that turns short text prompts into Telegram-ready animated sticker `.tgs` files (gzipped Lottie). The model never produces raw Lottie JSON — it returns a compact, schema-locked sticker spec that the backend deterministically renders with our own vector templates. This keeps output safe (no forbidden Lottie features) and small (well under the 64 KB limit).

  ### Setup

  - Set `OPENAI_API_KEY` in `.env.local`. The model used is read from `OPENAI_MODEL` and defaults to `gpt-5.5` when no value is provided.
  - The OpenAI Responses API is invoked with strict JSON-schema structured output (see `backend/lib/tgs/sticker-spec.mjs`).
  - If the API key is missing or the call fails, the pipeline falls back to a safe mint-blob spec — the route always returns a valid `.tgs`.

  ### API routes

  - `GET /api/tgs/library` — returns available motion presets, effect presets, and Telegram-safe generation constraints.
  - `POST /api/tgs/generate` — body `{ "prompt": string, "action"?: string, "mood"?: string, "effect"?: string, "filename"?: string }`. Response: `application/x-tgsticker` attachment, `Content-Disposition: attachment; filename="..."`. Headers `X-OnMint-TGS-Action` / `X-OnMint-TGS-Mood` / `X-OnMint-TGS-Effect` reveal which preset rendered the file.
  - `POST /api/tgs/generate-pack` — body `{ "prompt": string, "count"?: number ≤ 6 }`. Response: `application/zip` containing `01_wave_hello.tgs … 06_sleepy.tgs` plus a `manifest.json` (metadata only — do **not** upload `manifest.json` to Telegram).
  - `POST /api/tgs/convert-json` — body is a raw Lottie JSON object (≤ 4 MB). The endpoint validates it against Telegram's constraints (no text/images/masks/merge-paths/repeaters/effects/3D, 512×512, 60 fps, ≤ 180 frames) and returns a `.tgs`. Invalid JSON returns 422 with detailed `errors`.
  - `POST /api/tgs/from-svg` — body `{ "svg": string, "action"?: string, "effect"?: string, "filename"?: string }`. Converts a simple Recraft-style SVG into shape-only Lottie and returns a Telegram `.tgs`.
  - `POST /api/tgs/from-svg-pack` — body `{ "stickers": [{ "name"?: string, "svg": string, "action"?: string, "effect"?: string }] }`. Converts up to 6 SVG stickers into a zip of `.tgs` files.
  - `POST /api/tgs/svg-summary` — body `{ "svg": string, "action"?: string, "effect"?: string }`. Returns output size/layer/shape estimates for an SVG-to-TGS conversion.
  - `POST /api/tgs/from-parts-rig` — body `{ "svg": string, "action"?: string, "effect"?: string }`. Auto-clusters a Recraft parts-sheet SVG into rig layers and returns one animated `.tgs`.
  - `POST /api/tgs/from-parts-rig-pack` — body `{ "partsSvg": string, "stickers": [{ "name"?: string, "action"?: string, "effect"?: string }] }`. Reuses one parts sheet to export up to 6 rigged `.tgs` stickers.
  - `POST /api/tgs/parts-rig-summary` — body `{ "partsSvg": string, "action"?: string, "effect"?: string }`. Returns detected rig parts and output estimates.
  - `GET /api/recraft/status` — returns Recraft provider status, configured env names, the Pro Vector model, and estimated costs.
  - `POST /api/recraft/sticker-plan` — body `{ "prompt": string, "mode"?: "final"|"parts"|"both"|"pack", "count"?: number }`. Returns final-image and parts-sheet prompts without spending Recraft credits. The backend always uses Recraft V4 Pro Vector.
  - `POST /api/recraft/vector-sticker` — same body as sticker-plan plus optional `{ "dryRun": boolean, "responseFormat": "b64_json"|"url" }`. When `RECRAFT_API_TOKEN` is present and `dryRun` is false, calls Recraft and returns generated SVG assets plus rig-readiness analysis.
  - `POST /api/recraft/analyze-svg` — body `{ "svg": string }`. Returns path/group counts, forbidden SVG features, semantic part hints, and a rig-readiness score.

  ### Uploading to Telegram

  1. Save the returned `.tgs` file.
  2. Open [@Stickers](https://t.me/Stickers) in Telegram.
  3. Send `/newpack` (or `/addsticker` for an existing pack), pick a name, then upload the `.tgs` file.
  4. Telegram only accepts gzip-compressed `.tgs` — never upload the underlying `.json`.
  5. The 100×100 icon you see inside the bot dialog is **not** the same as a 512×512 sticker — keep them separate.

  ### Available actions and moods

  Actions: `wave, bounce, laugh, thumbs_up, angry_puff, heart_hug, sleepy_hug, idle`. Moods: `happy, laughing, angry, love, sleepy, surprised, sad`. Effects: `auto, none, hearts, sparkles, motion_lines, tears, zzz, steam`.

  ### Recraft vector art provider

  Recraft is used only for beautiful source SVG art. The server still owns animation, validation, compression, and Telegram compliance.

  - Set `RECRAFT_API_TOKEN` in `.env.local` when the account is ready.
  - The product uses `recraftv4_pro_vector` internally; users never choose a model.
  - The recommended production flow is: final character SVG → fixed-grid parts-sheet SVG → auto-cluster parts into `head/body/arms/legs/tail/face` → rigged SVG-to-Lottie compiler → OnMint motion/effects → `.tgs`.
  - Before buying credits, use `POST /api/recraft/sticker-plan` to inspect the exact prompts and estimated image count.

  ### Frontend

  The Tools tab in the Mini App contains a "Telegram TGS generator" panel (`src/app/components/tgs-generator-panel.tsx`). Type a prompt, pick action+mood+effect, hit Generate, download the `.tgs`. The "Pack of 6 (zip)" button generates a full action-set as a single zip. "Recraft art plan" prepares source-art prompts and cost estimates without calling Recraft.

  ### Wizard integration

  The Create → Create Sticker wizard's AI mode now produces TGS animated stickers via the OpenAI sticker-spec pipeline. The Veo/Luma WEBM video path remains in the codebase for future use but is no longer exposed in the UI.

  ### Implementation notes

  - All Lottie production happens in `backend/lib/tgs/lottie-builder.mjs` from a small library of helpers (`makeEllipse`, `makeRect`, `makePath`, `makeFill`, `makeStroke`, `makeShapeGroup`, `makeShapeLayer`, plus keyframe builders).
  - The model is constrained to a strict JSON schema (`STICKER_SPEC_JSON_SCHEMA` in `sticker-spec.mjs`) that whitelists exactly which character types, moods, actions, intensity values and color formats are allowed.
  - Validation runs on the in-memory Lottie object **before** gzip via `validateLottieForTelegram`. The compressor (`compress-tgs.mjs`) refuses to emit anything > 64 KB.

  ## Security posture

  - **CORS:** allowlist-only via `ALLOWED_ORIGINS`. No wildcard. Browser requests from unlisted origins are blocked.
  - **Session cookie:** `HttpOnly; Secure; SameSite=Lax; Path=/`. Lax is required for Telegram Mini App top-level re-opens; CSRF on state-changing POSTs is mitigated by CORS + Telegram signature + ton-proof + rate limits.
  - **Telegram initData:** HMAC-validated, TTL-capped (default 600 s), and de-duplicated via `TelegramInitDataNonce` to block replay.
  - **TON proof:** challenge payload is session-scoped (no global fallback). Verified proofs clear the payload.
  - **Upload tokens:** single-use, enforced by an atomic `pending → uploading` transition on `SourceAsset`.
  - **Public asset tokens:** HMAC-signed, self-contained, 30 min TTL. Rotating `PUBLIC_REF_TOKEN_SECRET` invalidates all outstanding links.
  - **Rate limits:** per-IP token buckets, configured in `backend/lib/http.mjs` (`auth 5/min, generate 10/h, claim 5/min, upload 30/min, write 60/min`).
  
