import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type {
  Asset,
  AssetContent,
  ChannelKey,
  UserRole,
} from '../shared/types.js';
import {
  getBriefDetail,
  listAuditLogs,
  listBriefSummaries,
  logAudit,
  mapAsset,
  openDatabase,
  resolveDbPath,
} from './db.js';
import {
  calcEstimatedRegistrations,
  createGenerator,
  type TextGenerator,
} from './generator.js';
import {
  evaluateLaunchGate,
  validateAssetContent,
} from './validation.js';

interface AuthedRequest extends Request {
  userRole: UserRole;
  userName: string;
}

const createBriefSchema = z.object({
  event_type: z.string().trim().min(2).max(120),
  program: z.string().trim().min(2).max(140),
  title: z.string().trim().min(3).max(180),
  event_datetime: z.string().trim().min(3).max(120),
  audience: z.string().trim().min(3).max(300),
  registration_goal: z.coerce.number().int().min(1).max(100000),
  paid_budget: z.coerce.number().min(0).max(5000000),
});

const updateRecommendationsSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.number().int().positive(),
        selected: z.boolean(),
        budget: z.number().min(0).max(5000000),
      })
    )
    .min(1),
});

const adCopySchema = z.object({
  headline: z.string(),
  description: z.string(),
  body: z.string(),
  cta_text: z.string(),
});

const landingPageSchema = z.object({
  headline: z.string(),
  subheadline: z.string(),
  body: z.string(),
  highlights: z.array(z.string()),
  cta_text: z.string(),
  schedule_note: z.string(),
  contact_email: z.string(),
});

const registrationFormSchema = z.object({
  headline: z.string(),
  subheadline: z.string(),
  submit_label: z.string(),
  fields: z.array(z.string()),
  email_consent: z.boolean(),
  consent_text: z.string(),
  contact_email: z.string(),
});

export interface CreateAppOptions {
  dbPath?: string;
  seed?: boolean;
  generator?: TextGenerator;
}

function parseId(raw: string | string[]): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

function validateContentShape(
  assetType: Asset['asset_type'],
  payload: unknown
): AssetContent | null {
  if (assetType === 'ad_copy') {
    const parsed = adCopySchema.safeParse(payload);
    return parsed.success ? parsed.data : null;
  }
  if (assetType === 'landing_page') {
    const parsed = landingPageSchema.safeParse(payload);
    return parsed.success ? parsed.data : null;
  }
  const parsed = registrationFormSchema.safeParse(payload);
  return parsed.success ? parsed.data : null;
}

export function createApp(options: CreateAppOptions = {}) {
  const dbPath = resolveDbPath(options.dbPath);
  const seed = options.seed ?? true;
  const { db } = openDatabase(dbPath, seed);
  const generator = options.generator ?? createGenerator();

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // RBAC enforced server-side on every /api endpoint.
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const roleHeader = String(req.header('X-User-Role') ?? '')
      .trim()
      .toLowerCase();
    const userHeader = String(req.header('X-User-Name') ?? '').trim();

    if (roleHeader !== 'marketing') {
      const deniedReason =
        roleHeader === 'admissions'
          ? 'Forbidden: admissions role does not have access to campaign planning endpoints.'
          : 'Forbidden: missing or unauthorized X-User-Role header. Only the marketing role has access.';
      return res.status(403).json({ error: deniedReason });
    }

    const authed = req as AuthedRequest;
    authed.userRole = 'marketing';
    authed.userName = userHeader || 'marketing-user@example.edu';
    next();
  });

  app.get('/api/meta', (req: Request, res: Response) => {
    const authed = req as AuthedRequest;
    res.json({
      institution: 'Connected University',
      generator_mode: generator.mode,
      model: generator.model,
      user_name: authed.userName,
      user_role: authed.userRole,
    });
  });

  app.get('/api/briefs', (_req: Request, res: Response) => {
    res.json({ briefs: listBriefSummaries(db) });
  });

  app.post('/api/briefs', (req: Request, res: Response) => {
    const authed = req as AuthedRequest;
    const parsed = createBriefSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid campaign brief fields.',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const input = parsed.data;
    const now = new Date().toISOString();
    const result = db
      .prepare(
        `INSERT INTO briefs (
          event_type, program, title, event_datetime, audience,
          registration_goal, paid_budget, status, launched_at,
          created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', NULL, ?, ?, ?)`
      )
      .run(
        input.event_type,
        input.program,
        input.title,
        input.event_datetime,
        input.audience,
        input.registration_goal,
        input.paid_budget,
        authed.userName,
        now,
        now
      );

    const briefId = Number(result.lastInsertRowid);
    logAudit(db, {
      user_name: authed.userName,
      user_role: authed.userRole,
      action: 'brief_created',
      brief_id: briefId,
      details: `Created brief "${input.title}" (goal ${input.registration_goal}, paid budget $${input.paid_budget.toLocaleString()}).`,
    });

    const detail = getBriefDetail(db, briefId);
    res.status(201).json(detail);
  });

  app.get('/api/briefs/:id', (req: Request, res: Response) => {
    const briefId = parseId(req.params.id);
    if (!briefId) return res.status(400).json({ error: 'Invalid brief id.' });

    const detail = getBriefDetail(db, briefId);
    if (!detail) return res.status(404).json({ error: 'Brief not found.' });
    res.json(detail);
  });

  app.put('/api/briefs/:id', (req: Request, res: Response) => {
    const authed = req as AuthedRequest;
    const briefId = parseId(req.params.id);
    if (!briefId) return res.status(400).json({ error: 'Invalid brief id.' });

    const existing = db
      .prepare(`SELECT id FROM briefs WHERE id = ?`)
      .get(briefId);
    if (!existing) return res.status(404).json({ error: 'Brief not found.' });

    const parsed = createBriefSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid campaign brief fields.',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const input = parsed.data;
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE briefs
       SET event_type = ?, program = ?, title = ?, event_datetime = ?,
           audience = ?, registration_goal = ?, paid_budget = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      input.event_type,
      input.program,
      input.title,
      input.event_datetime,
      input.audience,
      input.registration_goal,
      input.paid_budget,
      now,
      briefId
    );

    logAudit(db, {
      user_name: authed.userName,
      user_role: authed.userRole,
      action: 'brief_updated',
      brief_id: briefId,
      details: `Updated brief "${input.title}" (goal ${input.registration_goal}, paid budget $${input.paid_budget.toLocaleString()}).`,
    });

    res.json(getBriefDetail(db, briefId));
  });

  app.post(
    '/api/briefs/:id/recommendations/generate',
    async (req: Request, res: Response) => {
      const authed = req as AuthedRequest;
      const briefId = parseId(req.params.id);
      if (!briefId) return res.status(400).json({ error: 'Invalid brief id.' });

      const detail = getBriefDetail(db, briefId);
      if (!detail) return res.status(404).json({ error: 'Brief not found.' });

      try {
        const drafts = await generator.generateRecommendations(detail.brief);

        db.prepare(`DELETE FROM recommendations WHERE brief_id = ?`).run(briefId);
        const insert = db.prepare(
          `INSERT INTO recommendations (
            brief_id, channel, audience, reason, budget, cpr, estimated_registrations, selected
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const r of drafts) {
          insert.run(
            briefId,
            r.channel,
            r.audience,
            r.reason,
            r.budget,
            r.cpr,
            r.estimated_registrations,
            r.selected ? 1 : 0
          );
        }

        const now = new Date().toISOString();
        if (detail.brief.status === 'plan_approved') {
          db.prepare(
            `UPDATE briefs SET status = 'draft', updated_at = ? WHERE id = ?`
          ).run(now, briefId);
        } else {
          db.prepare(`UPDATE briefs SET updated_at = ? WHERE id = ?`).run(
            now,
            briefId
          );
        }

        logAudit(db, {
          user_name: authed.userName,
          user_role: authed.userRole,
          action: 'recommendations_generated',
          brief_id: briefId,
          details: `Generated ${drafts.length} channel recommendations via ${generator.mode} generator.`,
        });

        res.json(getBriefDetail(db, briefId));
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Recommendation generation failed.';
        res.status(502).json({ error: message });
      }
    }
  );

  app.put('/api/briefs/:id/recommendations', (req: Request, res: Response) => {
    const authed = req as AuthedRequest;
    const briefId = parseId(req.params.id);
    if (!briefId) return res.status(400).json({ error: 'Invalid brief id.' });

    const detail = getBriefDetail(db, briefId);
    if (!detail) return res.status(404).json({ error: 'Brief not found.' });

    const parsed = updateRecommendationsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid recommendation updates.' });
    }

    const recMap = new Map(detail.recommendations.map((r) => [r.id, r]));
    const update = db.prepare(
      `UPDATE recommendations
       SET selected = ?, budget = ?, estimated_registrations = ?
       WHERE id = ? AND brief_id = ?`
    );

    for (const item of parsed.data.items) {
      const current = recMap.get(item.id);
      if (!current) continue;
      const safeBudget = Math.max(0, Math.round(item.budget));
      const est = calcEstimatedRegistrations(
        current.channel,
        safeBudget,
        current.cpr,
        detail.brief.registration_goal
      );
      update.run(item.selected ? 1 : 0, safeBudget, est, item.id, briefId);
    }

    const now = new Date().toISOString();
    db.prepare(`UPDATE briefs SET updated_at = ? WHERE id = ?`).run(now, briefId);

    logAudit(db, {
      user_name: authed.userName,
      user_role: authed.userRole,
      action: 'plan_updated',
      brief_id: briefId,
      details: `Updated channel selection and budgets for ${parsed.data.items.length} recommendations.`,
    });

    res.json(getBriefDetail(db, briefId));
  });

  app.post(
    '/api/briefs/:id/recommendations/approve',
    (req: Request, res: Response) => {
      const authed = req as AuthedRequest;
      const briefId = parseId(req.params.id);
      if (!briefId) return res.status(400).json({ error: 'Invalid brief id.' });

      const detail = getBriefDetail(db, briefId);
      if (!detail) return res.status(404).json({ error: 'Brief not found.' });

      const selected = detail.recommendations.filter((r) => r.selected);
      if (selected.length === 0) {
        return res.status(400).json({
          error: 'Select at least one channel recommendation before approving the plan.',
        });
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE briefs SET status = 'plan_approved', updated_at = ? WHERE id = ?`
      ).run(now, briefId);

      const estTotal = selected.reduce(
        (sum, r) => sum + r.estimated_registrations,
        0
      );
      logAudit(db, {
        user_name: authed.userName,
        user_role: authed.userRole,
        action: 'plan_approved',
        brief_id: briefId,
        details: `Approved plan with ${selected.length} channels (${selected
          .map((s) => s.channel)
          .join(', ')}); projected ${estTotal} registrations.`,
      });

      res.json(getBriefDetail(db, briefId));
    }
  );

  app.post(
    '/api/briefs/:id/drafts/generate',
    async (req: Request, res: Response) => {
      const authed = req as AuthedRequest;
      const briefId = parseId(req.params.id);
      if (!briefId) return res.status(400).json({ error: 'Invalid brief id.' });

      const detail = getBriefDetail(db, briefId);
      if (!detail) return res.status(404).json({ error: 'Brief not found.' });

      if (detail.brief.status === 'draft') {
        return res.status(400).json({
          error: 'Approve the channel recommendation plan before generating drafts.',
        });
      }

      const selected = detail.recommendations.filter((r) => r.selected);
      if (selected.length === 0) {
        return res.status(400).json({
          error: 'No channels selected for draft generation.',
        });
      }

      try {
        const now = new Date().toISOString();
        const generated: Array<{
          assetType: Asset['asset_type'];
          channel: ChannelKey | null;
          title: string;
          content: AssetContent;
        }> = [];

        for (const rec of selected) {
          const adCopy = await generator.generateAdCopy(
            detail.brief,
            rec.channel,
            0
          );
          generated.push({
            assetType: 'ad_copy',
            channel: rec.channel,
            title:
              rec.channel === 'Email'
                ? 'Email Invite Copy'
                : `${rec.channel} Ad Copy`,
            content: adCopy,
          });
        }

        const landing = await generator.generateLandingPage(detail.brief, 0);
        generated.push({
          assetType: 'landing_page',
          channel: null,
          title: 'Event Landing Page',
          content: landing,
        });

        const form = await generator.generateRegistrationForm(detail.brief, 0);
        generated.push({
          assetType: 'registration_form',
          channel: null,
          title: 'Registration Form',
          content: form,
        });

        db.prepare(`DELETE FROM assets WHERE brief_id = ?`).run(briefId);
        const insert = db.prepare(
          `INSERT INTO assets (
            brief_id, asset_type, channel, title, content_json, status,
            generator_source, updated_at, approved_at, approved_by
          ) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, NULL, NULL)`
        );

        for (const item of generated) {
          insert.run(
            briefId,
            item.assetType,
            item.channel,
            item.title,
            JSON.stringify(item.content),
            generator.mode,
            now
          );
        }

        db.prepare(`UPDATE briefs SET updated_at = ? WHERE id = ?`).run(
          now,
          briefId
        );

        logAudit(db, {
          user_name: authed.userName,
          user_role: authed.userRole,
          action: 'drafts_generated',
          brief_id: briefId,
          details: `Generated ${generated.length} draft assets (${selected.length} channel ads, 1 landing page, 1 registration form) via ${generator.mode} generator.`,
        });

        res.json(getBriefDetail(db, briefId));
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Draft generation failed.';
        res.status(502).json({ error: message });
      }
    }
  );

  app.put('/api/assets/:assetId', (req: Request, res: Response) => {
    const authed = req as AuthedRequest;
    const assetId = parseId(req.params.assetId);
    if (!assetId) return res.status(400).json({ error: 'Invalid asset id.' });

    const row = db
      .prepare(`SELECT * FROM assets WHERE id = ?`)
      .get(assetId) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ error: 'Asset not found.' });

    const current = mapAsset(row);
    const validatedContent = validateContentShape(
      current.asset_type,
      req.body?.content
    );
    if (!validatedContent) {
      return res.status(400).json({ error: 'Invalid asset content payload.' });
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE assets
       SET content_json = ?, status = 'draft', updated_at = ?, approved_at = NULL, approved_by = NULL
       WHERE id = ?`
    ).run(JSON.stringify(validatedContent), now, assetId);

    // If brief had previously launched, reopening a draft resets brief to plan_approved.
    db.prepare(
      `UPDATE briefs SET status = CASE WHEN status = 'launched' THEN 'plan_approved' ELSE status END, updated_at = ?
       WHERE id = ?`
    ).run(now, current.brief_id);

    const updatedRow = db
      .prepare(`SELECT * FROM assets WHERE id = ?`)
      .get(assetId) as Record<string, unknown>;
    const updated = mapAsset(updatedRow);

    logAudit(db, {
      user_name: authed.userName,
      user_role: authed.userRole,
      action: 'asset_edited',
      brief_id: current.brief_id,
      details: `Edited "${current.title}" (reset to draft pending review).${
        updated.validation.valid
          ? ''
          : ` ${updated.validation.errors.length} validation issue(s) flagged.`
      }`,
    });

    res.json({ asset: updated });
  });

  app.post(
    '/api/assets/:assetId/regenerate',
    async (req: Request, res: Response) => {
      const authed = req as AuthedRequest;
      const assetId = parseId(req.params.assetId);
      if (!assetId) return res.status(400).json({ error: 'Invalid asset id.' });

      const row = db
        .prepare(`SELECT * FROM assets WHERE id = ?`)
        .get(assetId) as Record<string, unknown> | undefined;
      if (!row) return res.status(404).json({ error: 'Asset not found.' });

      const current = mapAsset(row);
      const detail = getBriefDetail(db, current.brief_id);
      if (!detail) return res.status(404).json({ error: 'Brief not found.' });

      const variantSeed =
        typeof req.body?.variant === 'number'
          ? req.body.variant
          : Math.floor(Date.now() / 1000) % 7;

      try {
        let content: AssetContent;
        if (current.asset_type === 'ad_copy' && current.channel) {
          content = await generator.generateAdCopy(
            detail.brief,
            current.channel,
            variantSeed
          );
        } else if (current.asset_type === 'landing_page') {
          content = await generator.generateLandingPage(detail.brief, variantSeed);
        } else {
          content = await generator.generateRegistrationForm(
            detail.brief,
            variantSeed
          );
        }

        const now = new Date().toISOString();
        db.prepare(
          `UPDATE assets
           SET content_json = ?, status = 'draft', generator_source = ?, updated_at = ?, approved_at = NULL, approved_by = NULL
           WHERE id = ?`
        ).run(JSON.stringify(content), generator.mode, now, assetId);

        db.prepare(
          `UPDATE briefs SET status = CASE WHEN status = 'launched' THEN 'plan_approved' ELSE status END, updated_at = ?
           WHERE id = ?`
        ).run(now, current.brief_id);

        const updatedRow = db
          .prepare(`SELECT * FROM assets WHERE id = ?`)
          .get(assetId) as Record<string, unknown>;
        const updated = mapAsset(updatedRow);

        logAudit(db, {
          user_name: authed.userName,
          user_role: authed.userRole,
          action: 'asset_regenerated',
          brief_id: current.brief_id,
          details: `Regenerated "${current.title}" via ${generator.mode} generator (reset to draft).`,
        });

        res.json({ asset: updated });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Asset regeneration failed.';
        res.status(502).json({ error: message });
      }
    }
  );

  app.post('/api/assets/:assetId/approve', (req: Request, res: Response) => {
    const authed = req as AuthedRequest;
    const assetId = parseId(req.params.assetId);
    if (!assetId) return res.status(400).json({ error: 'Invalid asset id.' });

    const row = db
      .prepare(`SELECT * FROM assets WHERE id = ?`)
      .get(assetId) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ error: 'Asset not found.' });

    const current = mapAsset(row);
    const validation = validateAssetContent(
      current.asset_type,
      current.channel,
      current.content
    );

    if (!validation.valid) {
      logAudit(db, {
        user_name: authed.userName,
        user_role: authed.userRole,
        action: 'approval_blocked',
        brief_id: current.brief_id,
        details: `Blocked approval of "${current.title}": ${validation.errors
          .map((e) => e.message)
          .join(' ')}`,
      });
      return res.status(422).json({
        error: 'Asset failed server-side compliance checks and cannot be approved.',
        errors: validation.errors,
      });
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE assets
       SET status = 'approved', updated_at = ?, approved_at = ?, approved_by = ?
       WHERE id = ?`
    ).run(now, now, authed.userName, assetId);

    const updatedRow = db
      .prepare(`SELECT * FROM assets WHERE id = ?`)
      .get(assetId) as Record<string, unknown>;
    const updated = mapAsset(updatedRow);

    logAudit(db, {
      user_name: authed.userName,
      user_role: authed.userRole,
      action: 'asset_approved',
      brief_id: current.brief_id,
      details: `Approved "${current.title}" after passing all server-side compliance checks.`,
    });

    res.json({ asset: updated });
  });

  app.post('/api/briefs/:id/launch', (req: Request, res: Response) => {
    const authed = req as AuthedRequest;
    const briefId = parseId(req.params.id);
    if (!briefId) return res.status(400).json({ error: 'Invalid brief id.' });

    const detail = getBriefDetail(db, briefId);
    if (!detail) return res.status(404).json({ error: 'Brief not found.' });

    const check = evaluateLaunchGate(detail.brief, detail.assets);
    if (!check.ready) {
      logAudit(db, {
        user_name: authed.userName,
        user_role: authed.userRole,
        action: 'launch_blocked',
        brief_id: briefId,
        details: `Launch blocked: ${check.blockers.join(' ')}`,
      });
      return res.status(409).json({
        error: 'Launch gate blocked: every campaign asset must be approved and compliant.',
        blockers: check.blockers,
        launch_check: check,
      });
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE briefs SET status = 'launched', launched_at = ?, updated_at = ? WHERE id = ?`
    ).run(now, now, briefId);

    logAudit(db, {
      user_name: authed.userName,
      user_role: authed.userRole,
      action: 'campaign_launched',
      brief_id: briefId,
      details: `Simulated launch completed for "${detail.brief.title}" with ${detail.assets.length} approved assets.`,
    });

    res.json(getBriefDetail(db, briefId));
  });

  app.get('/api/audit-logs', (req: Request, res: Response) => {
    const briefIdRaw = req.query.brief_id;
    const briefId =
      typeof briefIdRaw === 'string' && briefIdRaw.trim()
        ? Number(briefIdRaw)
        : undefined;
    const action =
      typeof req.query.action === 'string' ? req.query.action : undefined;
    const query = typeof req.query.q === 'string' ? req.query.q : undefined;

    res.json({
      audit_logs: listAuditLogs(db, { briefId, action, query }),
    });
  });

  // Safe error handler for unexpected server errors.
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(500).json({ error: err.message || 'Internal server error' });
  });

  return { app, db, dbPath, generator };
}
