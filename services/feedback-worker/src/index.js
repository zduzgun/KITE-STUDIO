// SPDX-License-Identifier: Apache-2.0
// KITE Studio First-Party Feedback Worker (Cloudflare Workers + Dual Private D1 Databases)
//
// Security & Privacy Invariants:
// - Strictly separates Survey storage (SURVEY_DB) from Bug Report storage (BUG_DB).
// - Zero IP addresses stored in D1 or logged in response payloads.
// - Closed schema allowlists: rejects any unexpected JSON key, enforces 4 KiB (survey) and
//   16 KiB (bug) body limits, and applies idempotency-key deduplication + daily caps.
// - Kill switch (`FEEDBACK_ENABLED=0`) immediately pauses ingestion cleanly.

import { renderAdminInboxResponse } from './adminHtml.js';

const MAX_SURVEY_BYTES = 4 * 1024;
const MAX_LAB_BYTES = 6 * 1024;
const MAX_BUG_BYTES = 16 * 1024;
const MAX_ADMIN_PATCH_BYTES = 2 * 1024;
const MAX_DAILY_SURVEYS = 5000;
const MAX_DAILY_LABS = 500;
const MAX_DAILY_BUGS = 2000;
const MAX_MINUTE_SURVEYS = 60;
const MAX_MINUTE_LABS = 20;
const MAX_MINUTE_BUGS = 30;

const ALLOWED_CORS_ORIGINS = new Set([
  'https://app.kitestudio.duzgunlab.com',
  'https://kitestudio.duzgunlab.com',
  'https://duzgunlab.com',
  'https://www.duzgunlab.com',
]);

const ALLOWED_BUG_STATUSES = new Set(['new', 'triaged', 'resolved']);
const ALLOWED_ADMIN_BUG_PATCH_KEYS = new Set(['receipt_id', 'status']);
const ALLOWED_ADMIN_LAB_PATCH_KEYS = new Set(['receipt_id', 'verified']);

const ALLOWED_LAB_KEYS = new Set([
  'schema',
  'lab_name',
  'institution',
  'country',
  'sector',
  'team_size',
  'contact_name',
  'contact_email',
  'website_url',
  'publication_doi',
  'primary_workflows',
  'consent_contact',
  'consent_public_listing',
  'idempotency_key',
  'website_hp',
]);

const ALLOWED_SECTORS = new Set([
  'academic',
  'biotech_pharma',
  'government_nonprofit',
  'hospital_clinical',
  'education',
]);

const ALLOWED_TEAM_SIZES = new Set(['1', '2-5', '6-15', '16-50', '50+']);

const ALLOWED_SURVEY_KEYS = new Set([
  'schema',
  'app_version',
  'usage_category',
  'institution',
  'country',
  'primary_workflows',
  'idempotency_key',
]);

const ALLOWED_BUG_KEYS = new Set([
  'schema',
  'app_version',
  'description',
  'contact_email',
  'diagnostics',
  'idempotency_key',
]);

const ALLOWED_DIAG_KEYS = new Set([
  'schema',
  'app_version',
  'os',
  'os_major',
  'arch',
  'renderer',
  'gpu_vendor',
  'active_tab',
  'operation',
  'engine',
  'error_code',
  'installed_engines',
]);

const ALLOWED_CATEGORIES = new Set(['academic', 'commercial', 'both', 'education_personal']);
const ALLOWED_WORKFLOWS = new Set(['docking', 'analysis', 'studio', 'md', 'affinity']);
const RECEIPT_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function corsHeadersFor(request) {
  const origin = String(request?.headers?.get?.('origin') || '').trim();
  if (!ALLOWED_CORS_ORIGINS.has(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function generateReceiptId(prefix = 'KITE-') {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let out = prefix;
  for (let i = 0; i < bytes.length; i += 1) {
    out += RECEIPT_ALPHABET[bytes[i] % RECEIPT_ALPHABET.length];
  }
  return out;
}

function cleanOptionalHttpsUrl(val, maxLen = 240) {
  const s = cleanOptionalString(val, maxLen, true);
  if (!s) return null;
  if (!/^https:\/\/[^\s@]+$/i.test(s)) return null;
  return s;
}

function hasUnknownKeys(obj, allowedSet) {
  for (const key of Object.keys(obj)) {
    if (!allowedSet.has(key)) return key;
  }
  return null;
}

function cleanOptionalString(val, maxLen, singleLine = true) {
  if (val === null || val === undefined) return null;
  if (typeof val !== 'string') return null;
  let cleaned = val.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  if (singleLine) {
    cleaned = cleaned.replace(/\s+/g, ' ');
  }
  cleaned = cleaned.trim();
  if (!cleaned) return null;
  return cleaned.slice(0, maxLen);
}

function validateIdempotencyKey(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (s.length < 12 || s.length > 64 || !/^[A-Za-z0-9_-]+$/.test(s)) return null;
  return s;
}

function validateSemver(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!/^\d+\.\d+\.\d+(-[A-Za-z0-9.-]+)?$/.test(s) || s.length > 32) return null;
  return s;
}

async function readJsonBodyWithLimit(request, maxBytes) {
  const ct = String(request.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('application/json')) {
    return { error: 'Content-Type must be application/json', status: 415 };
  }
  const lenHeader = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(lenHeader) && lenHeader > maxBytes) {
    return { error: `Payload exceeds ${maxBytes} byte limit`, status: 413 };
  }
  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) {
    return { error: `Payload exceeds ${maxBytes} byte limit`, status: 413 };
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { error: 'JSON body must be an object', status: 400 };
    }
    return { data: parsed };
  } catch {
    return { error: 'Malformed UTF-8 JSON body', status: 400 };
  }
}

async function checkRateLimit(request, env, bucket) {
  const limiter =
    bucket === 'survey'
      ? env.SURVEY_RATE_LIMITER
      : bucket === 'lab'
        ? env.LAB_RATE_LIMITER || env.SURVEY_RATE_LIMITER
        : env.BUG_RATE_LIMITER;
  if (!limiter || typeof limiter.limit !== 'function') return true;
  // IP is hashed transiently inside Cloudflare's edge rate limiter key and NEVER persisted to D1.
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const res = await limiter.limit({ key: `${bucket}:${ip}` });
  return Boolean(res?.success);
}

/**
 * IP-free mandatory atomic D1 aggregate quota guard (minute burst + daily ceiling).
 * Stores ONLY (endpoint, UTC window key, request_count) — strictly zero IPs/hashes in D1.
 * Fails closed (`status: 503`) if the quota store errors so protection can never silently disable.
 */
async function enforceAggregateQuota(db, endpoint, maxPerMinute, maxPerDay) {
  const now = new Date();
  const iso = now.toISOString();
  const minKey = `m:${iso.slice(0, 16)}`;
  const dayKey = `d:${iso.slice(0, 10)}`;
  const sql = `INSERT INTO feedback_quota (endpoint, window_key, request_count)
    VALUES (?1, ?2, 1)
    ON CONFLICT(endpoint, window_key)
    DO UPDATE SET request_count = request_count + 1
    WHERE request_count < ?3
    RETURNING request_count`;
  try {
    const minRow = await db.prepare(sql).bind(endpoint, minKey, maxPerMinute).first();
    if (!minRow || Number(minRow.request_count || 0) < 1) {
      return { ok: false, status: 429, retryAfter: 60, error: 'Minute burst quota exceeded; please retry shortly.' };
    }
    const dayRow = await db.prepare(sql).bind(endpoint, dayKey, maxPerDay).first();
    if (!dayRow || Number(dayRow.request_count || 0) < 1) {
      return { ok: false, status: 503, retryAfter: 3600, error: `Daily ${endpoint} submission cap reached` };
    }
    return { ok: true };
  } catch {
    return { ok: false, status: 503, retryAfter: 60, error: 'Quota store unavailable; submission paused safely.' };
  }
}

async function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const ba = new Uint8Array(ha);
  const bb = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < ba.length; i += 1) {
    diff |= ba[i] ^ bb[i];
  }
  return diff === 0;
}

async function isAuthorizedAdmin(request, env) {
  const expected = String(env.ADMIN_TOKEN || '').trim();
  if (!expected || expected.length < 24) return false;
  const auth = String(request.headers.get('authorization') || '');
  const prefix = 'Bearer ';
  if (!auth.startsWith(prefix)) return false;
  const supplied = auth.slice(prefix.length).trim();
  return timingSafeEqualStr(supplied, expected);
}

async function handleSurveyPost(request, env) {
  const cors = corsHeadersFor(request);
  if (!(await checkRateLimit(request, env, 'survey'))) {
    return jsonResponse({ ok: false, error: 'Rate limit exceeded; please retry shortly.' }, 429, cors);
  }
  const parsed = await readJsonBodyWithLimit(request, MAX_SURVEY_BYTES);
  if (parsed.error) {
    return jsonResponse({ ok: false, error: parsed.error }, parsed.status, cors);
  }
  const body = parsed.data;
  const unknown = hasUnknownKeys(body, ALLOWED_SURVEY_KEYS);
  if (unknown) {
    return jsonResponse({ ok: false, error: `Unknown survey field: ${unknown}` }, 400, cors);
  }
  if (body.schema !== 1) {
    return jsonResponse({ ok: false, error: 'Unsupported schema version' }, 400, cors);
  }
  const appVersion = validateSemver(body.app_version);
  if (!appVersion) {
    return jsonResponse({ ok: false, error: 'Invalid app_version' }, 400, cors);
  }
  const usageCategory = String(body.usage_category || '').trim().toLowerCase();
  if (!ALLOWED_CATEGORIES.has(usageCategory)) {
    return jsonResponse({ ok: false, error: 'Invalid usage_category' }, 400, cors);
  }
  const idempotencyKey = validateIdempotencyKey(body.idempotency_key);
  if (!idempotencyKey) {
    return jsonResponse({ ok: false, error: 'Invalid idempotency_key' }, 400, cors);
  }

  const institution = cleanOptionalString(body.institution, 160, true);
  const country = cleanOptionalString(body.country, 80, true);
  const workflows = Array.isArray(body.primary_workflows)
    ? Array.from(
        new Set(
          body.primary_workflows
            .map((x) => String(x || '').trim().toLowerCase())
            .filter((x) => ALLOWED_WORKFLOWS.has(x))
        )
      )
    : [];

  // Return existing receipt on idempotent retry
  const existing = await env.SURVEY_DB.prepare(
    'SELECT receipt_id FROM survey_responses WHERE idempotency_key = ?1 LIMIT 1'
  )
    .bind(idempotencyKey)
    .first();
  if (existing?.receipt_id) {
    return jsonResponse({ ok: true, receipt_id: existing.receipt_id, deduplicated: true }, 200, cors);
  }

  const quota = await enforceAggregateQuota(env.SURVEY_DB, 'survey', MAX_MINUTE_SURVEYS, MAX_DAILY_SURVEYS);
  if (!quota.ok) {
    return jsonResponse(
      { ok: false, error: quota.error },
      quota.status,
      { ...cors, 'Retry-After': String(quota.retryAfter) }
    );
  }

  const receiptId = generateReceiptId();
  const ins = await env.SURVEY_DB.prepare(
    `INSERT OR IGNORE INTO survey_responses
      (receipt_id, idempotency_key, schema_version, app_version, usage_category, institution, country, primary_workflows_json)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
  )
    .bind(
      receiptId,
      idempotencyKey,
      1,
      appVersion,
      usageCategory,
      institution,
      country,
      JSON.stringify(workflows)
    )
    .run();

  if (Number(ins?.meta?.changes ?? 1) === 0) {
    const winner = await env.SURVEY_DB.prepare(
      'SELECT receipt_id FROM survey_responses WHERE idempotency_key = ?1 LIMIT 1'
    )
      .bind(idempotencyKey)
      .first();
    if (winner?.receipt_id) {
      return jsonResponse({ ok: true, receipt_id: winner.receipt_id, deduplicated: true }, 200, cors);
    }
    return jsonResponse({ ok: false, error: 'Submission could not be persisted; please retry.' }, 503, cors);
  }

  return jsonResponse({ ok: true, receipt_id: receiptId }, 201, cors);
}

async function handleLabRegisterPost(request, env) {
  const cors = corsHeadersFor(request);
  if (!(await checkRateLimit(request, env, 'lab'))) {
    return jsonResponse({ ok: false, error: 'Rate limit exceeded; please retry shortly.' }, 429, {
      ...cors,
      'Retry-After': '60',
    });
  }
  const parsed = await readJsonBodyWithLimit(request, MAX_LAB_BYTES);
  if (parsed.error) {
    return jsonResponse({ ok: false, error: parsed.error }, parsed.status, cors);
  }
  const body = parsed.data;
  const unknown = hasUnknownKeys(body, ALLOWED_LAB_KEYS);
  if (unknown) {
    return jsonResponse({ ok: false, error: `Unknown lab registration field: ${unknown}` }, 400, cors);
  }
  if (body.schema !== 1) {
    return jsonResponse({ ok: false, error: 'Unsupported schema version' }, 400, cors);
  }
  // Anti-bot honeypot field must stay empty
  if (typeof body.website_hp === 'string' && body.website_hp.trim().length > 0) {
    return jsonResponse({ ok: false, error: 'Invalid submission' }, 400, cors);
  }

  const labName = cleanOptionalString(body.lab_name, 160, true);
  const institution = cleanOptionalString(body.institution, 160, true);
  const country = cleanOptionalString(body.country, 80, true);
  const sector = String(body.sector || '').trim().toLowerCase();
  const teamSize = String(body.team_size || '').trim();
  if (!labName || !institution || !country) {
    return jsonResponse(
      { ok: false, error: 'Lab/group name, institution, and country are required.' },
      400,
      cors
    );
  }
  if (!ALLOWED_SECTORS.has(sector)) {
    return jsonResponse({ ok: false, error: 'Invalid sector' }, 400, cors);
  }
  if (!ALLOWED_TEAM_SIZES.has(teamSize)) {
    return jsonResponse({ ok: false, error: 'Invalid team_size' }, 400, cors);
  }

  const idempotencyKey = validateIdempotencyKey(body.idempotency_key);
  if (!idempotencyKey) {
    return jsonResponse({ ok: false, error: 'Invalid idempotency_key' }, 400, cors);
  }

  const consentContact = body.consent_contact === true ? 1 : 0;
  const consentPublicListing = body.consent_public_listing === true ? 1 : 0;
  const contactName = cleanOptionalString(body.contact_name, 120, true);
  const rawEmail = cleanOptionalString(body.contact_email, 160, true);
  if (rawEmail && !consentContact) {
    return jsonResponse(
      { ok: false, error: 'Contact email requires explicit consent checkbox.' },
      400,
      cors
    );
  }
  const contactEmail = consentContact ? rawEmail : null;
  const websiteUrl = cleanOptionalHttpsUrl(body.website_url, 240);
  const publicationDoi = cleanOptionalString(body.publication_doi, 240, true);
  const workflows = Array.isArray(body.primary_workflows)
    ? Array.from(
        new Set(
          body.primary_workflows
            .map((x) => String(x || '').trim().toLowerCase())
            .filter((x) => ALLOWED_WORKFLOWS.has(x))
        )
      )
    : [];

  const existing = await env.SURVEY_DB.prepare(
    'SELECT receipt_id FROM lab_registrations WHERE idempotency_key = ?1 LIMIT 1'
  )
    .bind(idempotencyKey)
    .first();
  if (existing?.receipt_id) {
    return jsonResponse(
      { ok: true, receipt_id: existing.receipt_id, deduplicated: true },
      200,
      cors
    );
  }

  const quota = await enforceAggregateQuota(env.SURVEY_DB, 'lab', MAX_MINUTE_LABS, MAX_DAILY_LABS);
  if (!quota.ok) {
    return jsonResponse(
      { ok: false, error: quota.error },
      quota.status,
      { ...cors, 'Retry-After': String(quota.retryAfter) }
    );
  }

  const receiptId = generateReceiptId('KITE-LAB-');
  const ins = await env.SURVEY_DB.prepare(
    `INSERT OR IGNORE INTO lab_registrations
      (receipt_id, idempotency_key, lab_name, institution, country, sector, team_size,
       contact_name, contact_email, website_url, publication_doi, primary_workflows_json,
       consent_contact, consent_public_listing)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`
  )
    .bind(
      receiptId,
      idempotencyKey,
      labName,
      institution,
      country,
      sector,
      teamSize,
      contactName,
      contactEmail,
      websiteUrl,
      publicationDoi,
      JSON.stringify(workflows),
      consentContact,
      consentPublicListing
    )
    .run();

  if (Number(ins?.meta?.changes ?? 1) === 0) {
    const winner = await env.SURVEY_DB.prepare(
      'SELECT receipt_id FROM lab_registrations WHERE idempotency_key = ?1 LIMIT 1'
    )
      .bind(idempotencyKey)
      .first();
    if (winner?.receipt_id) {
      return jsonResponse({ ok: true, receipt_id: winner.receipt_id, deduplicated: true }, 200, cors);
    }
    return jsonResponse({ ok: false, error: 'Lab registration could not be persisted; please retry.' }, 503, cors);
  }

  return jsonResponse({ ok: true, receipt_id: receiptId }, 201, cors);
}

async function handleBugPost(request, env) {
  const cors = corsHeadersFor(request);
  if (!(await checkRateLimit(request, env, 'bug'))) {
    return jsonResponse({ ok: false, error: 'Rate limit exceeded; please retry shortly.' }, 429, cors);
  }
  const parsed = await readJsonBodyWithLimit(request, MAX_BUG_BYTES);
  if (parsed.error) {
    return jsonResponse({ ok: false, error: parsed.error }, parsed.status, cors);
  }
  const body = parsed.data;
  const unknown = hasUnknownKeys(body, ALLOWED_BUG_KEYS);
  if (unknown) {
    return jsonResponse({ ok: false, error: `Unknown bug report field: ${unknown}` }, 400, cors);
  }
  if (body.schema !== 1) {
    return jsonResponse({ ok: false, error: 'Unsupported schema version' }, 400, cors);
  }
  const appVersion = validateSemver(body.app_version);
  if (!appVersion) {
    return jsonResponse({ ok: false, error: 'Invalid app_version' }, 400, cors);
  }
  const idempotencyKey = validateIdempotencyKey(body.idempotency_key);
  if (!idempotencyKey) {
    return jsonResponse({ ok: false, error: 'Invalid idempotency_key' }, 400, cors);
  }

  const description = cleanOptionalString(body.description, 4000, false) || '';
  const contactEmail = cleanOptionalString(body.contact_email, 160, true);

  let diagnosticsJson = null;
  let errorCode = null;
  if (body.diagnostics !== undefined && body.diagnostics !== null) {
    if (typeof body.diagnostics !== 'object' || Array.isArray(body.diagnostics)) {
      return jsonResponse({ ok: false, error: 'diagnostics must be an object' }, 400, cors);
    }
    const badDiagKey = hasUnknownKeys(body.diagnostics, ALLOWED_DIAG_KEYS);
    if (badDiagKey) {
      return jsonResponse({ ok: false, error: `Unknown diagnostic field: ${badDiagKey}` }, 400, cors);
    }
    errorCode = cleanOptionalString(body.diagnostics.error_code, 64, true);
    diagnosticsJson = JSON.stringify(body.diagnostics);
  }

  if (!description && !errorCode) {
    return jsonResponse({ ok: false, error: 'Description or structured error_code required' }, 400, cors);
  }

  const existing = await env.BUG_DB.prepare(
    'SELECT receipt_id FROM bug_reports WHERE idempotency_key = ?1 LIMIT 1'
  )
    .bind(idempotencyKey)
    .first();
  if (existing?.receipt_id) {
    return jsonResponse({ ok: true, receipt_id: existing.receipt_id, deduplicated: true }, 200, cors);
  }

  const quota = await enforceAggregateQuota(env.BUG_DB, 'bug', MAX_MINUTE_BUGS, MAX_DAILY_BUGS);
  if (!quota.ok) {
    return jsonResponse(
      { ok: false, error: quota.error },
      quota.status,
      { ...cors, 'Retry-After': String(quota.retryAfter) }
    );
  }

  const receiptId = generateReceiptId();
  const ins = await env.BUG_DB.prepare(
    `INSERT OR IGNORE INTO bug_reports
      (receipt_id, idempotency_key, schema_version, app_version, error_code, description, contact_email, diagnostics_json)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
  )
    .bind(
      receiptId,
      idempotencyKey,
      1,
      appVersion,
      errorCode,
      description,
      contactEmail,
      diagnosticsJson
    )
    .run();

  if (Number(ins?.meta?.changes ?? 1) === 0) {
    const winner = await env.BUG_DB.prepare(
      'SELECT receipt_id FROM bug_reports WHERE idempotency_key = ?1 LIMIT 1'
    )
      .bind(idempotencyKey)
      .first();
    if (winner?.receipt_id) {
      return jsonResponse({ ok: true, receipt_id: winner.receipt_id, deduplicated: true }, 200, cors);
    }
    return jsonResponse({ ok: false, error: 'Bug report could not be persisted; please retry.' }, 503, cors);
  }

  return jsonResponse({ ok: true, receipt_id: receiptId }, 201, cors);
}

function parseLimitParam(url, fallback = 100, max = 200) {
  const raw = Number(url.searchParams.get('limit'));
  if (!Number.isFinite(raw) || raw < 1) return fallback;
  return Math.min(Math.floor(raw), max);
}

function safeParseJson(raw, fallback = null) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function handleAdminRequest(request, env, url) {
  if (!(await isAuthorizedAdmin(request, env))) {
    return jsonResponse({ ok: false, error: 'Unauthorized' }, 401);
  }
  if (request.method === 'GET' && url.pathname === '/v1/admin/summary') {
    const byCat = await env.SURVEY_DB.prepare(
      'SELECT usage_category, COUNT(*) AS count FROM survey_responses GROUP BY usage_category ORDER BY count DESC'
    ).all();
    let recentLabs = [];
    try {
      const labsRes = await env.SURVEY_DB.prepare(
        'SELECT receipt_id, lab_name, institution, country, sector, team_size, consent_public_listing, verified, created_at FROM lab_registrations ORDER BY created_at DESC LIMIT 50'
      ).all();
      recentLabs = labsRes.results || [];
    } catch {
      recentLabs = [];
    }
    const openBugs = await env.BUG_DB.prepare(
      'SELECT receipt_id, app_version, error_code, status, created_at FROM bug_reports ORDER BY created_at DESC LIMIT 50'
    ).all();
    return jsonResponse({
      ok: true,
      survey_by_category: byCat.results || [],
      recent_labs: recentLabs,
      recent_bugs: openBugs.results || [],
    });
  }
  if (request.method === 'GET' && url.pathname === '/v1/admin/bugs') {
    const statusParam = String(url.searchParams.get('status') || 'all').trim().toLowerCase();
    if (statusParam !== 'all' && !ALLOWED_BUG_STATUSES.has(statusParam)) {
      return jsonResponse({ ok: false, error: 'Invalid status filter' }, 400);
    }
    const limit = parseLimitParam(url, 100, 200);
    const rowsRes =
      statusParam === 'all'
        ? await env.BUG_DB.prepare(
            "SELECT receipt_id, app_version, error_code, description, contact_email, diagnostics_json, status, created_at FROM bug_reports WHERE status != 'deleted' ORDER BY created_at DESC LIMIT ?1"
          )
            .bind(limit)
            .all()
        : await env.BUG_DB.prepare(
            'SELECT receipt_id, app_version, error_code, description, contact_email, diagnostics_json, status, created_at FROM bug_reports WHERE status = ?1 ORDER BY created_at DESC LIMIT ?2'
          )
            .bind(statusParam, limit)
            .all();
    const countsRes = await env.BUG_DB.prepare(
      "SELECT status, COUNT(*) AS count FROM bug_reports WHERE status != 'deleted' GROUP BY status"
    ).all();
    const statusCounts = { new: 0, triaged: 0, resolved: 0 };
    for (const c of countsRes.results || []) {
      const k = String(c?.status || '').toLowerCase();
      if (k in statusCounts) statusCounts[k] = Number(c?.count || 0);
    }
    const bugs = (rowsRes.results || []).map((row) => ({
      receipt_id: row.receipt_id,
      app_version: row.app_version,
      error_code: row.error_code ?? null,
      description: row.description ?? '',
      contact_email: row.contact_email ?? null,
      diagnostics: safeParseJson(row.diagnostics_json, null),
      status: row.status || 'new',
      created_at: row.created_at ?? null,
    }));
    return jsonResponse({ ok: true, status_counts: statusCounts, bugs });
  }
  if (request.method === 'PATCH' && url.pathname === '/v1/admin/bug') {
    const parsed = await readJsonBodyWithLimit(request, MAX_ADMIN_PATCH_BYTES);
    if (parsed.error) {
      return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
    }
    const body = parsed.data;
    const unknown = hasUnknownKeys(body, ALLOWED_ADMIN_BUG_PATCH_KEYS);
    if (unknown) {
      return jsonResponse({ ok: false, error: `Unknown field: ${unknown}` }, 400);
    }
    const receiptId = String(body.receipt_id || '').trim();
    const nextStatus = String(body.status || '').trim().toLowerCase();
    if (!/^KITE-[A-Z0-9]{6,12}$/.test(receiptId)) {
      return jsonResponse({ ok: false, error: 'Invalid receipt_id' }, 400);
    }
    if (!ALLOWED_BUG_STATUSES.has(nextStatus)) {
      return jsonResponse({ ok: false, error: 'Invalid status' }, 400);
    }
    const res = await env.BUG_DB.prepare('UPDATE bug_reports SET status = ?1 WHERE receipt_id = ?2')
      .bind(nextStatus, receiptId)
      .run();
    if ((res.meta?.changes ?? 0) === 0) {
      return jsonResponse({ ok: false, error: 'Bug report not found' }, 404);
    }
    return jsonResponse({ ok: true, receipt_id: receiptId, status: nextStatus });
  }
  if (request.method === 'GET' && url.pathname === '/v1/admin/surveys') {
    const limit = parseLimitParam(url, 100, 200);
    const [rowsRes, byCat] = await Promise.all([
      env.SURVEY_DB.prepare(
        'SELECT receipt_id, app_version, usage_category, institution, country, primary_workflows_json, created_at FROM survey_responses ORDER BY created_at DESC LIMIT ?1'
      )
        .bind(limit)
        .all(),
      env.SURVEY_DB.prepare(
        'SELECT usage_category, COUNT(*) AS count FROM survey_responses GROUP BY usage_category ORDER BY count DESC'
      ).all(),
    ]);
    const surveys = (rowsRes.results || []).map((row) => ({
      receipt_id: row.receipt_id,
      app_version: row.app_version,
      usage_category: row.usage_category,
      institution: row.institution ?? null,
      country: row.country ?? null,
      primary_workflows: safeParseJson(row.primary_workflows_json, []),
      created_at: row.created_at ?? null,
    }));
    return jsonResponse({
      ok: true,
      by_category: byCat.results || [],
      surveys,
    });
  }
  if (request.method === 'GET' && url.pathname === '/v1/admin/labs') {
    const limit = parseLimitParam(url, 100, 200);
    let labs = [];
    try {
      const labsRes = await env.SURVEY_DB.prepare(
        'SELECT receipt_id, lab_name, institution, country, sector, team_size, contact_name, contact_email, website_url, publication_doi, primary_workflows_json, consent_contact, consent_public_listing, verified, created_at FROM lab_registrations ORDER BY created_at DESC LIMIT ?1'
      )
        .bind(limit)
        .all();
      labs = (labsRes.results || []).map((row) => ({
        receipt_id: row.receipt_id,
        lab_name: row.lab_name,
        institution: row.institution,
        country: row.country,
        sector: row.sector,
        team_size: row.team_size,
        contact_name: row.contact_name ?? null,
        contact_email: row.contact_email ?? null,
        website_url: row.website_url ?? null,
        publication_doi: row.publication_doi ?? null,
        primary_workflows: safeParseJson(row.primary_workflows_json, []),
        consent_contact: Boolean(row.consent_contact),
        consent_public_listing: Boolean(row.consent_public_listing),
        verified: Boolean(row.verified),
        created_at: row.created_at ?? null,
      }));
    } catch {
      labs = [];
    }
    return jsonResponse({ ok: true, labs });
  }
  if (request.method === 'PATCH' && url.pathname === '/v1/admin/lab') {
    const parsed = await readJsonBodyWithLimit(request, MAX_ADMIN_PATCH_BYTES);
    if (parsed.error) {
      return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
    }
    const body = parsed.data;
    const unknown = hasUnknownKeys(body, ALLOWED_ADMIN_LAB_PATCH_KEYS);
    if (unknown) {
      return jsonResponse({ ok: false, error: `Unknown field: ${unknown}` }, 400);
    }
    const receiptId = String(body.receipt_id || '').trim();
    if (!/^KITE-LAB-[A-Z0-9]{6,12}$/.test(receiptId)) {
      return jsonResponse({ ok: false, error: 'Invalid receipt_id' }, 400);
    }
    if (typeof body.verified !== 'boolean') {
      return jsonResponse({ ok: false, error: 'verified must be a boolean' }, 400);
    }
    const res = await env.SURVEY_DB.prepare(
      'UPDATE lab_registrations SET verified = ?1 WHERE receipt_id = ?2'
    )
      .bind(body.verified ? 1 : 0, receiptId)
      .run();
    if ((res.meta?.changes ?? 0) === 0) {
      return jsonResponse({ ok: false, error: 'Lab registration not found' }, 404);
    }
    return jsonResponse({ ok: true, receipt_id: receiptId, verified: body.verified });
  }
  if (request.method === 'DELETE' && url.pathname === '/v1/admin/record') {
    const receiptId = String(url.searchParams.get('receipt_id') || '').trim();
    if (!/^KITE-(LAB-)?[A-Z0-9]{6,12}$/.test(receiptId)) {
      return jsonResponse({ ok: false, error: 'Invalid receipt_id' }, 400);
    }
    const r1 = await env.SURVEY_DB.prepare('DELETE FROM survey_responses WHERE receipt_id = ?1')
      .bind(receiptId)
      .run();
    let deletedLab = 0;
    try {
      const rLab = await env.SURVEY_DB.prepare('DELETE FROM lab_registrations WHERE receipt_id = ?1')
        .bind(receiptId)
        .run();
      deletedLab = rLab.meta?.changes ?? 0;
    } catch {
      deletedLab = 0;
    }
    const r2 = await env.BUG_DB.prepare('DELETE FROM bug_reports WHERE receipt_id = ?1')
      .bind(receiptId)
      .run();
    return jsonResponse({
      ok: true,
      deleted_survey: r1.meta?.changes ?? 0,
      deleted_lab: deletedLab,
      deleted_bug: r2.meta?.changes ?? 0,
    });
  }
  return jsonResponse({ ok: false, error: 'Not found' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') {
      return jsonResponse({
        ok: true,
        service: 'kite-studio-feedback',
        enabled: env.FEEDBACK_ENABLED !== '0',
      });
    }
    if (request.method === 'GET' && (url.pathname === '/admin' || url.pathname === '/admin/')) {
      return renderAdminInboxResponse();
    }
    if (url.pathname.startsWith('/v1/admin/')) {
      return handleAdminRequest(request, env, url);
    }
    if (
      request.method === 'OPTIONS' &&
      (url.pathname === '/v1/lab-register' ||
        url.pathname === '/v1/bug' ||
        url.pathname === '/v1/survey')
    ) {
      const cors = corsHeadersFor(request);
      return new Response(null, { status: 204, headers: cors });
    }
    if (env.FEEDBACK_ENABLED === '0') {
      const cors = corsHeadersFor(request);
      return jsonResponse({ ok: false, error: 'Feedback intake is temporarily paused.' }, 503, cors);
    }
    if (request.method === 'POST' && url.pathname === '/v1/survey') {
      return handleSurveyPost(request, env);
    }
    if (request.method === 'POST' && url.pathname === '/v1/lab-register') {
      return handleLabRegisterPost(request, env);
    }
    if (request.method === 'POST' && url.pathname === '/v1/bug') {
      return handleBugPost(request, env);
    }
    return jsonResponse({ ok: false, error: 'Not found' }, 404);
  },
};
