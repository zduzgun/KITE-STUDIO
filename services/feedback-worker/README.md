# KITE Studio Feedback Worker (`duzgunlab` First-Party Cloudflare Service)

Zero-dependency Apache-2.0 Cloudflare Worker storing KITE Studio's **voluntary Chimera-style post-usage survey** and **private account-free bug reports** in **two isolated private D1 databases** (`SURVEY_DB` and `BUG_DB`).

## Security & Privacy Design
- **Zero client secrets:** Open-source desktop binaries never embed API keys or GitHub tokens.
- **Strict schema allowlists:** Unknown fields are rejected (`400`); payload sizes are capped (`4 KiB` survey, `16 KiB` bug); SQL queries are 100% parameterized.
- **Zero IP persistence:** No client IP addresses are written to D1.
- **Private-first triage:** Survey responses and bug reports never auto-publish to public GitHub Issues. Maintainers inspect reports via the built-in private Admin Inbox (`GET /admin`, protected by `ADMIN_TOKEN` in `sessionStorage` with per-request CSP nonce and zero-`innerHTML` rendering) or authenticated JSON endpoints (`GET /v1/admin/bugs`, `PATCH /v1/admin/bug`, `GET /v1/admin/surveys`, `GET /v1/admin/labs`, `PATCH /v1/admin/lab`, `GET /v1/admin/summary`) and manually copy sanitized drafts (omitting private contact email) into public GitHub issues when appropriate.
- **CORS allowlist:** `POST /v1/bug`, `POST /v1/survey`, and `POST /v1/lab-register` accept browser CORS requests strictly from `https://app.kitestudio.duzgunlab.com`, `https://kitestudio.duzgunlab.com`, `https://duzgunlab.com`, and `https://www.duzgunlab.com`.
- **Instant kill switch:** Set `FEEDBACK_ENABLED = "0"` in `wrangler.toml` (or Cloudflare dashboard) to pause ingestion cleanly (`503`).
- **Deletion & retention (KVKK / GDPR):** Delete any record by `receipt_id` using `DELETE /v1/admin/record?receipt_id=KITE-XXXXXXXX` with `Authorization: Bearer <ADMIN_TOKEN>`, and schedule periodic SQL retention pruning (recommended: 12–24 months for identifiable survey institution entries).

## 5-Minute Deployment on Your `duzgunlab` Cloudflare Domain

1. **Authenticate Wrangler** (one time):
   ```bash
   npx wrangler login
   ```
2. **Create two separate D1 databases** (prefer EU jurisdiction `--location=weur` or review KVKK Art. 9 hosting guidance with your institution):
   ```bash
   cd services/feedback-worker
   npx wrangler d1 create kite-studio-survey-db --location=weur
   npx wrangler d1 create kite-studio-bug-db --location=weur
   ```
   Paste the two returned `database_id` values into `wrangler.toml` and uncomment the `[[routes]]` block with your exact `duzgunlab` domain (for example `kite-feedback.duzgunlab.com`).
3. **Apply the SQL migrations** (including `0004_quota.sql` on **both** isolated D1 databases — mandatory fail-closed IP-free aggregate minute/day quota store):
   ```bash
   npx wrangler d1 execute kite-studio-survey-db --remote --file=./migrations/0001_survey.sql
   npx wrangler d1 execute kite-studio-survey-db --remote --file=./migrations/0003_lab_registry.sql
   npx wrangler d1 execute kite-studio-survey-db --remote --file=./migrations/0004_quota.sql
   npx wrangler d1 execute kite-studio-bug-db --remote --file=./migrations/0002_bugs.sql
   npx wrangler d1 execute kite-studio-bug-db --remote --file=./migrations/0004_quota.sql
   ```
   **Recommended Edge Protection (Cloudflare WAF):** In addition to the Worker's mandatory IP-free D1 minute/daily burst quotas (`feedback_quota`), configure a zone-level Cloudflare WAF Rate Limiting Rule on `POST /v1/bug`, `/v1/survey`, and `/v1/lab-register` (e.g., 10 req/min per IP) so per-IP throttling happens strictly at the edge with zero IP data ever reaching Worker storage.
4. **Set a strong admin token secret** (at least 32 random characters, used only by maintainers for summary & KVKK deletion):
   ```bash
   npx wrangler secret put ADMIN_TOKEN
   ```
5. **Deploy & verify health:**
   ```bash
   npx wrangler deploy
   curl https://kite-feedback.duzgunlab.<tld>/health
   ```
6. **Connect KITE Studio desktop builds:**
   - Set `DEFAULT_FEEDBACK_ENDPOINT` in `crates/kite-studio-core/src/feedback.rs` to `Some("https://kite-feedback.duzgunlab.<tld>")` (or test any build live without recompiling via `KITE_FEEDBACK_ENDPOINT=https://kite-feedback.duzgunlab.<tld>`).
   - Because the app points to your own `duzgunlab` subdomain, you can migrate the backend later (for example to a university server in Türkiye) purely via DNS without rebuilding older desktop binaries.
