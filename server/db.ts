import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AdCopyContent,
  Asset,
  AssetContent,
  AuditLogEntry,
  Brief,
  BriefDetail,
  BriefSummary,
  ChannelKey,
  LandingPageContent,
  Recommendation,
  RegistrationFormContent,
} from '../shared/types.js';
import {
  evaluateLaunchGate,
  validateAssetContent,
} from './validation.js';

export interface DbContext {
  db: DatabaseSync;
  dbPath: string;
}

export function resolveDbPath(rawPath?: string): string {
  const configured = (rawPath ?? process.env.DB_PATH)?.trim();
  if (!configured) {
    return path.resolve(process.cwd(), 'edmo.db');
  }
  if (configured === ':memory:') {
    return ':memory:';
  }
  return path.resolve(process.cwd(), configured);
}

export function openDatabase(dbPath: string, seed = true): DbContext {
  const resolvedPath = resolveDbPath(dbPath);
  if (resolvedPath !== ':memory:') {
    const dir = path.dirname(resolvedPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (resolvedPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS briefs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      program TEXT NOT NULL,
      title TEXT NOT NULL,
      event_datetime TEXT NOT NULL,
      audience TEXT NOT NULL,
      registration_goal INTEGER NOT NULL,
      paid_budget REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      launched_at TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS recommendations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      brief_id INTEGER NOT NULL,
      channel TEXT NOT NULL,
      audience TEXT NOT NULL,
      reason TEXT NOT NULL,
      budget REAL NOT NULL,
      cpr REAL NOT NULL,
      estimated_registrations INTEGER NOT NULL,
      selected INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (brief_id) REFERENCES briefs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      brief_id INTEGER NOT NULL,
      asset_type TEXT NOT NULL,
      channel TEXT,
      title TEXT NOT NULL,
      content_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      generator_source TEXT NOT NULL DEFAULT 'template',
      updated_at TEXT NOT NULL,
      approved_at TEXT,
      approved_by TEXT,
      FOREIGN KEY (brief_id) REFERENCES briefs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      action TEXT NOT NULL,
      brief_id INTEGER,
      details TEXT NOT NULL,
      FOREIGN KEY (brief_id) REFERENCES briefs(id) ON DELETE SET NULL
    );
  `);

  if (seed) {
    seedIfEmpty(db);
  }

  return { db, dbPath: resolvedPath };
}

export function logAudit(
  db: DatabaseSync,
  entry: {
    user_name: string;
    user_role: string;
    action: string;
    brief_id: number | null;
    details: string;
    timestamp?: string;
  }
): void {
  const ts = entry.timestamp ?? new Date().toISOString();
  db.prepare(
    `INSERT INTO audit_logs (timestamp, user_name, user_role, action, brief_id, details)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    ts,
    entry.user_name,
    entry.user_role,
    entry.action,
    entry.brief_id,
    entry.details
  );
}

function mapRecommendation(row: Record<string, unknown>): Recommendation {
  return {
    id: Number(row.id),
    brief_id: Number(row.brief_id),
    channel: String(row.channel) as ChannelKey,
    audience: String(row.audience),
    reason: String(row.reason),
    budget: Number(row.budget),
    cpr: Number(row.cpr),
    estimated_registrations: Number(row.estimated_registrations),
    selected: Boolean(row.selected),
  };
}

export function mapAsset(row: Record<string, unknown>): Asset {
  const content = JSON.parse(String(row.content_json)) as AssetContent;
  const assetType = String(row.asset_type) as Asset['asset_type'];
  const channel = row.channel ? (String(row.channel) as ChannelKey) : null;
  const validation = validateAssetContent(assetType, channel, content);

  return {
    id: Number(row.id),
    brief_id: Number(row.brief_id),
    asset_type: assetType,
    channel,
    title: String(row.title),
    content,
    status: String(row.status) as Asset['status'],
    generator_source: (String(row.generator_source) === 'gemini'
      ? 'gemini'
      : 'template') as Asset['generator_source'],
    updated_at: String(row.updated_at),
    approved_at: row.approved_at ? String(row.approved_at) : null,
    approved_by: row.approved_by ? String(row.approved_by) : null,
    validation,
  };
}

function mapBrief(row: Record<string, unknown>): Brief {
  return {
    id: Number(row.id),
    event_type: String(row.event_type),
    program: String(row.program),
    title: String(row.title),
    event_datetime: String(row.event_datetime),
    audience: String(row.audience),
    registration_goal: Number(row.registration_goal),
    paid_budget: Number(row.paid_budget),
    status: String(row.status) as Brief['status'],
    launched_at: row.launched_at ? String(row.launched_at) : null,
    created_by: String(row.created_by),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function mapAudit(row: Record<string, unknown>): AuditLogEntry {
  return {
    id: Number(row.id),
    timestamp: String(row.timestamp),
    user_name: String(row.user_name),
    user_role: String(row.user_role),
    action: String(row.action),
    brief_id: row.brief_id === null ? null : Number(row.brief_id),
    details: String(row.details),
  };
}

export function listBriefSummaries(db: DatabaseSync): BriefSummary[] {
  const rows = db
    .prepare(
      `SELECT
        b.*,
        (SELECT COUNT(*) FROM recommendations r WHERE r.brief_id = b.id) AS recommendation_count,
        (SELECT COUNT(*) FROM recommendations r WHERE r.brief_id = b.id AND r.selected = 1) AS selected_channel_count,
        (SELECT COUNT(*) FROM assets a WHERE a.brief_id = b.id) AS asset_count,
        (SELECT COUNT(*) FROM assets a WHERE a.brief_id = b.id AND a.status = 'approved') AS approved_asset_count
      FROM briefs b
      ORDER BY b.id DESC`
    )
    .all() as Array<Record<string, unknown>>;

  return rows.map((row) => ({
    ...mapBrief(row),
    recommendation_count: Number(row.recommendation_count ?? 0),
    selected_channel_count: Number(row.selected_channel_count ?? 0),
    asset_count: Number(row.asset_count ?? 0),
    approved_asset_count: Number(row.approved_asset_count ?? 0),
  }));
}

export function getBriefDetail(
  db: DatabaseSync,
  briefId: number
): BriefDetail | null {
  const briefRow = db
    .prepare(`SELECT * FROM briefs WHERE id = ?`)
    .get(briefId) as Record<string, unknown> | undefined;

  if (!briefRow) return null;

  const brief = mapBrief(briefRow);
  const recommendations = (
    db
      .prepare(`SELECT * FROM recommendations WHERE brief_id = ? ORDER BY id ASC`)
      .all(briefId) as Array<Record<string, unknown>>
  ).map(mapRecommendation);

  const assets = (
    db
      .prepare(`SELECT * FROM assets WHERE brief_id = ? ORDER BY id ASC`)
      .all(briefId) as Array<Record<string, unknown>>
  ).map(mapAsset);

  const audit_logs = (
    db
      .prepare(
        `SELECT * FROM audit_logs WHERE brief_id = ? ORDER BY id DESC LIMIT 100`
      )
      .all(briefId) as Array<Record<string, unknown>>
  ).map(mapAudit);

  return {
    brief,
    recommendations,
    assets,
    launch_check: evaluateLaunchGate(brief, assets),
    audit_logs,
  };
}

export function listAuditLogs(
  db: DatabaseSync,
  filters: { briefId?: number; action?: string; query?: string }
): AuditLogEntry[] {
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (filters.briefId !== undefined && Number.isFinite(filters.briefId)) {
    clauses.push('brief_id = ?');
    params.push(filters.briefId);
  }
  if (filters.action && filters.action !== 'all') {
    clauses.push('action = ?');
    params.push(filters.action);
  }
  if (filters.query && filters.query.trim()) {
    const q = `%${filters.query.trim().toLowerCase()}%`;
    clauses.push(
      '(LOWER(details) LIKE ? OR LOWER(user_name) LIKE ? OR LOWER(action) LIKE ?)'
    );
    params.push(q, q, q);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(`SELECT * FROM audit_logs ${where} ORDER BY id DESC LIMIT 250`)
    .all(...params) as Array<Record<string, unknown>>;

  return rows.map(mapAudit);
}

function seedIfEmpty(db: DatabaseSync): void {
  const row = db
    .prepare(`SELECT COUNT(*) AS count FROM briefs`)
    .get() as { count: number };
  if (row.count > 0) return;

  const t0 = '2026-12-27T14:10:00.000Z';
  const t1 = '2026-12-27T14:18:00.000Z';
  const t2 = '2026-12-27T14:26:00.000Z';
  const t3 = '2026-12-27T14:35:00.000Z';
  const t4 = '2026-12-28T09:15:00.000Z';

  const briefResult = db
    .prepare(
      `INSERT INTO briefs (
        event_type, program, title, event_datetime, audience,
        registration_goal, paid_budget, status, launched_at,
        created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`
    )
    .run(
      'Virtual Open House',
      'M.S. Data Science',
      'Fall 2026 M.S. Data Science Virtual Open House',
      'Feb 18, 2027 · 6:00 PM EST',
      'Working STEM professionals and graduating quantitative seniors',
      180,
      10500,
      'plan_approved',
      'maya.chen@example.edu',
      t0,
      t4
    );

  const briefId = Number(briefResult.lastInsertRowid);

  const recs: Array<{
    channel: ChannelKey;
    audience: string;
    reason: string;
    budget: number;
    cpr: number;
    est: number;
    selected: number;
  }> = [
    {
      channel: 'Meta',
      audience: 'Analytics and engineering professionals ages 22–38 in Northeast metros',
      reason: 'High reach for short faculty preview clips ahead of spring application deadlines.',
      budget: 3000,
      cpr: 55,
      est: 55,
      selected: 1,
    },
    {
      channel: 'LinkedIn',
      audience: 'Software analysts, BI engineers, and product analysts with 2–7 years experience',
      reason: 'Precision targeting by job title and undergraduate STEM degree background.',
      budget: 2850,
      cpr: 95,
      est: 30,
      selected: 1,
    },
    {
      channel: 'Google Search',
      audience: 'Active searchers comparing online and hybrid M.S. Data Science programs',
      reason: 'Captures high-intent learners ready to attend an information session.',
      budget: 3150,
      cpr: 70,
      est: 45,
      selected: 1,
    },
    {
      channel: 'Retargeting',
      audience: 'Recent program curriculum and tuition page visitors (last 45 days)',
      reason: 'Low-CPR reminder loop for prospects who started but did not submit an RSVP.',
      budget: 1500,
      cpr: 38,
      est: 39,
      selected: 0,
    },
    {
      channel: 'Email',
      audience: 'Opted-in Connected University inquiry list (datascience@example.edu)',
      reason: 'Zero paid media cost direct invite and 48-hour session reminder cadence.',
      budget: 0,
      cpr: 8,
      est: 40,
      selected: 1,
    },
  ];

  const insertRec = db.prepare(
    `INSERT INTO recommendations (
      brief_id, channel, audience, reason, budget, cpr, estimated_registrations, selected
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const r of recs) {
    insertRec.run(
      briefId,
      r.channel,
      r.audience,
      r.reason,
      r.budget,
      r.cpr,
      r.est,
      r.selected
    );
  }

  const metaAd: AdCopyContent = {
    headline: 'Explore M.S. Data Science Live',
    description: 'Join Connected University faculty on Feb 18, 2027 at 6:00 PM EST.',
    body: 'Curious how our flexible M.S. Data Science curriculum pairs applied machine learning with faculty mentorship? Join our Virtual Open House for project walkthroughs and open admissions Q&A.',
    cta_text: 'RSVP Free',
  };
  const linkedinAd: AdCopyContent = {
    headline: 'Inside Connected University M.S. Data Science',
    description: 'Live faculty overview tailored for working STEM professionals.',
    body: 'Evaluating graduate study for Fall 2026? Meet our Data Science faculty chairs on Feb 18 to review part-time pacing, capstone research labs, and admissions timelines.',
    cta_text: 'Register Now',
  };
  const googleAd: AdCopyContent = {
    headline: 'M.S. Data Science Open House',
    description: 'Meet Connected University faculty live on Feb 18. Review coursework and RSVP online.',
    body: 'Search ad copy aligned to "ms data science open house" and "graduate data science webinar".',
    cta_text: 'Register Now',
  };
  const emailAd: AdCopyContent = {
    headline: "You're invited: Fall 2026 M.S. Data Science Virtual Open House",
    description: 'Two-part invite & reminder sequence sent from datascience@example.edu.',
    body: 'Hello,\n\nWe invite you to join Connected University on Feb 18, 2027 at 6:00 PM EST for our Virtual Open House. Faculty advisors will walk through the M.S. Data Science curriculum, scheduling options, and Fall 2026 application milestones.\n\nQuestions before we meet? Write to datascience@example.edu.\n\nWarm regards,\nConnected University Graduate Admissions',
    cta_text: 'Save Your Seat',
  };
  const landingPage: LandingPageContent = {
    headline: 'Fall 2026 M.S. Data Science Virtual Open House',
    subheadline: 'Live online with Connected University faculty · Feb 18, 2027 · 6:00 PM EST',
    body: 'Meet the faculty and enrollment advisors leading Connected University’s M.S. Data Science program. In this 60-minute live session, we walk through core statistical modeling courses, applied capstone studios, flexible evening pacing, and how to prepare a thoughtful Fall 2026 application.',
    highlights: [
      'Curriculum tour covering statistical inference, ML systems, and ethics',
      'Live capstone showcase from recent graduate cohorts',
      'Candid admissions Q&A with program advisors',
      'Full breakdown of tuition, fellowships, and evening schedules',
    ],
    cta_text: 'Reserve Your Seat',
    schedule_note: '60-minute live Zoom session · Captioning provided · Recording emailed to registrants',
    contact_email: 'datascience@example.edu',
  };
  const regForm: RegistrationFormContent = {
    headline: 'Reserve Your Open House Seat',
    subheadline: 'We will send your calendar invite and live stream link straight to your inbox.',
    submit_label: 'Confirm Registration',
    fields: [
      'Full Name',
      'Email Address',
      'Intended Entry Term',
      'Current Quantitative or Technical Background',
      'Topic You Want Faculty to Cover (Optional)',
    ],
    email_consent: true,
    consent_text:
      'I agree to receive session reminders, the event recording, and M.S. Data Science admissions updates from Connected University (datascience@example.edu).',
    contact_email: 'datascience@example.edu',
  };

  const insertAsset = db.prepare(
    `INSERT INTO assets (
      brief_id, asset_type, channel, title, content_json, status, generator_source,
      updated_at, approved_at, approved_by
    ) VALUES (?, ?, ?, ?, ?, ?, 'template', ?, ?, ?)`
  );

  insertAsset.run(
    briefId,
    'ad_copy',
    'Meta',
    'Meta Ad Copy',
    JSON.stringify(metaAd),
    'approved',
    t3,
    t4,
    'maya.chen@example.edu'
  );
  insertAsset.run(
    briefId,
    'ad_copy',
    'LinkedIn',
    'LinkedIn Ad Copy',
    JSON.stringify(linkedinAd),
    'approved',
    t3,
    t4,
    'maya.chen@example.edu'
  );
  insertAsset.run(
    briefId,
    'ad_copy',
    'Google Search',
    'Google Search Ad Copy',
    JSON.stringify(googleAd),
    'draft',
    t3,
    null,
    null
  );
  insertAsset.run(
    briefId,
    'ad_copy',
    'Email',
    'Email Invite Copy',
    JSON.stringify(emailAd),
    'approved',
    t3,
    t4,
    'maya.chen@example.edu'
  );
  insertAsset.run(
    briefId,
    'landing_page',
    null,
    'Event Landing Page',
    JSON.stringify(landingPage),
    'approved',
    t3,
    t4,
    'maya.chen@example.edu'
  );
  insertAsset.run(
    briefId,
    'registration_form',
    null,
    'Registration Form',
    JSON.stringify(regForm),
    'draft',
    t3,
    null,
    null
  );

  logAudit(db, {
    user_name: 'maya.chen@example.edu',
    user_role: 'marketing',
    action: 'brief_created',
    brief_id: briefId,
    details: 'Created brief "Fall 2026 M.S. Data Science Virtual Open House" (goal 180, budget $10,500).',
    timestamp: t0,
  });
  logAudit(db, {
    user_name: 'maya.chen@example.edu',
    user_role: 'marketing',
    action: 'recommendations_generated',
    brief_id: briefId,
    details: 'Generated 5 channel recommendations via template generator.',
    timestamp: t1,
  });
  logAudit(db, {
    user_name: 'maya.chen@example.edu',
    user_role: 'marketing',
    action: 'plan_approved',
    brief_id: briefId,
    details: 'Approved plan with 4 selected channels (Meta, LinkedIn, Google Search, Email); projected 170 registrations.',
    timestamp: t2,
  });
  logAudit(db, {
    user_name: 'maya.chen@example.edu',
    user_role: 'marketing',
    action: 'drafts_generated',
    brief_id: briefId,
    details: 'Generated 6 draft assets (4 channel ads, 1 landing page, 1 registration form).',
    timestamp: t3,
  });
  logAudit(db, {
    user_name: 'maya.chen@example.edu',
    user_role: 'marketing',
    action: 'asset_approved',
    brief_id: briefId,
    details: 'Approved Meta Ad Copy, LinkedIn Ad Copy, Email Invite Copy, and Event Landing Page after compliance validation.',
    timestamp: t4,
  });
}
