import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from '../server/app.js';
import { TemplateGenerator } from '../server/generator.js';
import type {
  AdCopyContent,
  Asset,
  AuditLogEntry,
  BriefDetail,
  LandingPageContent,
  RegistrationFormContent,
} from '../shared/types.js';

interface TestServer {
  baseUrl: string;
  close: () => Promise<void>;
}

async function startTestServer(dbPath = ':memory:'): Promise<TestServer> {
  const { app, db } = createApp({
    dbPath,
    seed: false,
    generator: new TemplateGenerator(),
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
      db.close();
    },
  };
}

const MARKETING_HEADERS = {
  'Content-Type': 'application/json',
  'X-User-Role': 'marketing',
  'X-User-Name': 'maya.chen@example.edu',
};

const ADMISSIONS_HEADERS = {
  'Content-Type': 'application/json',
  'X-User-Role': 'admissions',
  'X-User-Name': 'david.kim@example.edu',
};

async function createBrief(baseUrl: string, overrides: Record<string, unknown> = {}) {
  const res = await fetch(`${baseUrl}/api/briefs`, {
    method: 'POST',
    headers: MARKETING_HEADERS,
    body: JSON.stringify({
      event_type: 'Virtual Open House',
      program: 'M.S. Data Science',
      title: 'Fall 2026 Data Science Open House',
      event_datetime: 'Feb 18, 2027 · 6:00 PM EST',
      audience: 'Working STEM professionals',
      registration_goal: 150,
      paid_budget: 9000,
      ...overrides,
    }),
  });
  assert.equal(res.status, 201);
  return (await res.json()) as BriefDetail;
}

async function createSampleBriefAndDrafts(baseUrl: string): Promise<BriefDetail> {
  const created = await createBrief(baseUrl);

  const recRes = await fetch(
    `${baseUrl}/api/briefs/${created.brief.id}/recommendations/generate`,
    { method: 'POST', headers: MARKETING_HEADERS }
  );
  assert.equal(recRes.status, 200);

  const approvePlanRes = await fetch(
    `${baseUrl}/api/briefs/${created.brief.id}/recommendations/approve`,
    { method: 'POST', headers: MARKETING_HEADERS }
  );
  assert.equal(approvePlanRes.status, 200);

  const draftRes = await fetch(
    `${baseUrl}/api/briefs/${created.brief.id}/drafts/generate`,
    { method: 'POST', headers: MARKETING_HEADERS }
  );
  assert.equal(draftRes.status, 200);
  return (await draftRes.json()) as BriefDetail;
}

describe('EDMO 360 Campaign Planner — Assignment Requirements', () => {
  let srv: TestServer;

  beforeEach(async () => {
    srv = await startTestServer();
  });

  afterEach(async () => {
    await srv.close();
  });

  // Requirement 1: Brief creation & validation
  it('1. Brief: saves all required fields and rejects missing/invalid inputs', async () => {
    const created = await createBrief(srv.baseUrl);
    assert.equal(created.brief.event_type, 'Virtual Open House');
    assert.equal(created.brief.program, 'M.S. Data Science');
    assert.equal(created.brief.registration_goal, 150);
    assert.equal(created.brief.paid_budget, 9000);
    assert.equal(created.brief.status, 'draft');

    const badRes = await fetch(`${srv.baseUrl}/api/briefs`, {
      method: 'POST',
      headers: MARKETING_HEADERS,
      body: JSON.stringify({ title: 'x', registration_goal: 0, paid_budget: -10 }),
    });
    assert.equal(badRes.status, 400);
  });

  // Technical requirement: Data survives reload (SQLite file persistence)
  it('2. Persistence: brief and audit records survive database reopen', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edmo-persist-'));
    const dbFile = path.join(tmpDir, 'test.db');

    let first: TestServer | null = null;
    let second: TestServer | null = null;
    try {
      first = await startTestServer(dbFile);
      const created = await createBrief(first.baseUrl, {
        title: 'Online MBA Info Session',
        program: 'Online MBA',
      });
      await first.close();
      first = null;

      second = await startTestServer(dbFile);
      const fetchedRes = await fetch(
        `${second.baseUrl}/api/briefs/${created.brief.id}`,
        { headers: MARKETING_HEADERS }
      );
      assert.equal(fetchedRes.status, 200);
      const fetched = (await fetchedRes.json()) as BriefDetail;
      assert.equal(fetched.brief.title, 'Online MBA Info Session');
      assert.equal(fetched.brief.program, 'Online MBA');
      assert.ok(fetched.audit_logs.some((l) => l.action === 'brief_created'));
    } finally {
      if (first) await first.close();
      if (second) await second.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  // Requirement 2: Recommendations (4-6 options, audience, reason, editable budget, est regs)
  it('3. Recommendations: generates 4–6 options and recalculates est. registrations on budget edit', async () => {
    const created = await createBrief(srv.baseUrl);
    const recRes = await fetch(
      `${srv.baseUrl}/api/briefs/${created.brief.id}/recommendations/generate`,
      { method: 'POST', headers: MARKETING_HEADERS }
    );
    assert.equal(recRes.status, 200);
    const withRecs = (await recRes.json()) as BriefDetail;

    assert.ok(
      withRecs.recommendations.length >= 4 && withRecs.recommendations.length <= 6,
      'Must generate 4 to 6 recommendations'
    );
    for (const r of withRecs.recommendations) {
      assert.ok(r.audience.length > 0);
      assert.ok(r.reason.length > 0);
      assert.ok(r.cpr > 0);
    }

    const meta = withRecs.recommendations.find((r) => r.channel === 'Meta')!;
    const editRes = await fetch(
      `${srv.baseUrl}/api/briefs/${created.brief.id}/recommendations`,
      {
        method: 'PUT',
        headers: MARKETING_HEADERS,
        body: JSON.stringify({
          items: [{ id: meta.id, selected: true, budget: meta.cpr * 20 }],
        }),
      }
    );
    assert.equal(editRes.status, 200);
    const edited = (await editRes.json()) as BriefDetail;
    const updatedMeta = edited.recommendations.find((r) => r.id === meta.id)!;
    assert.equal(updatedMeta.budget, meta.cpr * 20);
    assert.equal(updatedMeta.estimated_registrations, 20);
  });

  // Requirement 2 -> 3 Gate: Plan must be approved with >= 1 channel before drafts
  it('4. Plan approval gate: blocks approving empty plan and blocks drafts before approval', async () => {
    const created = await createBrief(srv.baseUrl);
    const recRes = await fetch(
      `${srv.baseUrl}/api/briefs/${created.brief.id}/recommendations/generate`,
      { method: 'POST', headers: MARKETING_HEADERS }
    );
    const withRecs = (await recRes.json()) as BriefDetail;

    // Draft generation blocked before plan approval
    const earlyDrafts = await fetch(
      `${srv.baseUrl}/api/briefs/${created.brief.id}/drafts/generate`,
      { method: 'POST', headers: MARKETING_HEADERS }
    );
    assert.equal(earlyDrafts.status, 400);

    // Deselect all options -> plan approval must be blocked
    await fetch(`${srv.baseUrl}/api/briefs/${created.brief.id}/recommendations`, {
      method: 'PUT',
      headers: MARKETING_HEADERS,
      body: JSON.stringify({
        items: withRecs.recommendations.map((r) => ({
          id: r.id,
          selected: false,
          budget: r.budget,
        })),
      }),
    });
    const emptyApprove = await fetch(
      `${srv.baseUrl}/api/briefs/${created.brief.id}/recommendations/approve`,
      { method: 'POST', headers: MARKETING_HEADERS }
    );
    assert.equal(emptyApprove.status, 400);
  });

  // Requirement 3: Drafts (1 ad copy per selected channel + 1 landing page + 1 reg form)
  it('5. Drafts: generates ad copy per approved channel, 1 landing page, and 1 registration form', async () => {
    const detail = await createSampleBriefAndDrafts(srv.baseUrl);
    const selectedChannels = detail.recommendations
      .filter((r) => r.selected)
      .map((r) => r.channel)
      .sort();
    const adAssets = detail.assets.filter((a) => a.asset_type === 'ad_copy');
    const landingAssets = detail.assets.filter(
      (a) => a.asset_type === 'landing_page'
    );
    const formAssets = detail.assets.filter(
      (a) => a.asset_type === 'registration_form'
    );

    assert.deepEqual(
      adAssets.map((a) => a.channel).sort(),
      selectedChannels
    );
    assert.equal(landingAssets.length, 1);
    assert.equal(formAssets.length, 1);
  });

  // Requirement 3: Edit & regenerate reset an approved asset back to draft
  it('6. Drafts: editing or regenerating an approved asset resets status to draft', async () => {
    const detail = await createSampleBriefAndDrafts(srv.baseUrl);
    const meta = detail.assets.find((a) => a.channel === 'Meta')!;

    const approveRes = await fetch(`${srv.baseUrl}/api/assets/${meta.id}/approve`, {
      method: 'POST',
      headers: MARKETING_HEADERS,
    });
    assert.equal(approveRes.status, 200);
    assert.equal(
      ((await approveRes.json()) as { asset: Asset }).asset.status,
      'approved'
    );

    const editRes = await fetch(`${srv.baseUrl}/api/assets/${meta.id}`, {
      method: 'PUT',
      headers: MARKETING_HEADERS,
      body: JSON.stringify({
        content: {
          ...(meta.content as AdCopyContent),
          headline: 'Updated Meta Event Headline',
        },
      }),
    });
    assert.equal(editRes.status, 200);
    assert.equal(
      ((await editRes.json()) as { asset: Asset }).asset.status,
      'draft'
    );

    // Approve again, then regenerate -> must reset back to draft
    await fetch(`${srv.baseUrl}/api/assets/${meta.id}/approve`, {
      method: 'POST',
      headers: MARKETING_HEADERS,
    });
    const regenRes = await fetch(
      `${srv.baseUrl}/api/assets/${meta.id}/regenerate`,
      {
        method: 'POST',
        headers: MARKETING_HEADERS,
        body: JSON.stringify({ variant: 2 }),
      }
    );
    assert.equal(regenRes.status, 200);
    assert.equal(
      ((await regenRes.json()) as { asset: Asset }).asset.status,
      'draft'
    );
  });

  // Requirement 4: Google Search headline limit (30 exact OK, 31 blocked)
  it('7. Checks: Google Search headline allows 30 chars and blocks 31 chars', async () => {
    const detail = await createSampleBriefAndDrafts(srv.baseUrl);
    const google = detail.assets.find((a) => a.channel === 'Google Search')!;

    const ok30 = 'a'.repeat(30);
    await fetch(`${srv.baseUrl}/api/assets/${google.id}`, {
      method: 'PUT',
      headers: MARKETING_HEADERS,
      body: JSON.stringify({
        content: { ...(google.content as AdCopyContent), headline: ok30 },
      }),
    });
    const passRes = await fetch(`${srv.baseUrl}/api/assets/${google.id}/approve`, {
      method: 'POST',
      headers: MARKETING_HEADERS,
    });
    assert.equal(passRes.status, 200);

    const bad31 = 'a'.repeat(31);
    await fetch(`${srv.baseUrl}/api/assets/${google.id}`, {
      method: 'PUT',
      headers: MARKETING_HEADERS,
      body: JSON.stringify({
        content: { ...(google.content as AdCopyContent), headline: bad31 },
      }),
    });
    const failRes = await fetch(`${srv.baseUrl}/api/assets/${google.id}/approve`, {
      method: 'POST',
      headers: MARKETING_HEADERS,
    });
    assert.equal(failRes.status, 422);
    const payload = (await failRes.json()) as { errors: Array<{ code: string }> };
    assert.ok(payload.errors.some((e) => e.code === 'google_headline_too_long'));
  });

  // Requirement 4: Google Search description limit (90 exact OK, 91 blocked)
  it('8. Checks: Google Search description allows 90 chars and blocks 91 chars', async () => {
    const detail = await createSampleBriefAndDrafts(srv.baseUrl);
    const google = detail.assets.find((a) => a.channel === 'Google Search')!;

    await fetch(`${srv.baseUrl}/api/assets/${google.id}`, {
      method: 'PUT',
      headers: MARKETING_HEADERS,
      body: JSON.stringify({
        content: { ...(google.content as AdCopyContent), description: 'd'.repeat(90) },
      }),
    });
    const passRes = await fetch(`${srv.baseUrl}/api/assets/${google.id}/approve`, {
      method: 'POST',
      headers: MARKETING_HEADERS,
    });
    assert.equal(passRes.status, 200);

    await fetch(`${srv.baseUrl}/api/assets/${google.id}`, {
      method: 'PUT',
      headers: MARKETING_HEADERS,
      body: JSON.stringify({
        content: { ...(google.content as AdCopyContent), description: 'd'.repeat(91) },
      }),
    });
    const failRes = await fetch(`${srv.baseUrl}/api/assets/${google.id}/approve`, {
      method: 'POST',
      headers: MARKETING_HEADERS,
    });
    assert.equal(failRes.status, 422);
    const payload = (await failRes.json()) as { errors: Array<{ code: string }> };
    assert.ok(payload.errors.some((e) => e.code === 'google_description_too_long'));
  });

  // Requirement 4: Blocks guaranteed admission / job outcomes on ads and landing page
  it('9. Checks: blocks admission or outcome promises on both ads and landing pages', async () => {
    const detail = await createSampleBriefAndDrafts(srv.baseUrl);
    const meta = detail.assets.find((a) => a.channel === 'Meta')!;
    const landing = detail.assets.find((a) => a.asset_type === 'landing_page')!;

    await fetch(`${srv.baseUrl}/api/assets/${meta.id}`, {
      method: 'PUT',
      headers: MARKETING_HEADERS,
      body: JSON.stringify({
        content: {
          ...(meta.content as AdCopyContent),
          body: 'RSVP today for guaranteed admission to Connected University.',
        },
      }),
    });
    const adFail = await fetch(`${srv.baseUrl}/api/assets/${meta.id}/approve`, {
      method: 'POST',
      headers: MARKETING_HEADERS,
    });
    assert.equal(adFail.status, 422);

    await fetch(`${srv.baseUrl}/api/assets/${landing.id}`, {
      method: 'PUT',
      headers: MARKETING_HEADERS,
      body: JSON.stringify({
        content: {
          ...(landing.content as LandingPageContent),
          body: 'Graduates receive 100% job placement within 30 days.',
        },
      }),
    });
    const landingFail = await fetch(
      `${srv.baseUrl}/api/assets/${landing.id}/approve`,
      { method: 'POST', headers: MARKETING_HEADERS }
    );
    assert.equal(landingFail.status, 422);
  });

  // Requirement 4: Registration form requires email consent
  it('10. Checks: blocks registration form approval when email_consent is false', async () => {
    const detail = await createSampleBriefAndDrafts(srv.baseUrl);
    const form = detail.assets.find((a) => a.asset_type === 'registration_form')!;

    await fetch(`${srv.baseUrl}/api/assets/${form.id}`, {
      method: 'PUT',
      headers: MARKETING_HEADERS,
      body: JSON.stringify({
        content: {
          ...(form.content as RegistrationFormContent),
          email_consent: false,
        },
      }),
    });
    const failRes = await fetch(`${srv.baseUrl}/api/assets/${form.id}/approve`, {
      method: 'POST',
      headers: MARKETING_HEADERS,
    });
    assert.equal(failRes.status, 422);
    const payload = (await failRes.json()) as { errors: Array<{ code: string }> };
    assert.ok(payload.errors.some((e) => e.code === 'missing_email_consent'));
  });

  // Requirement 5: Launch gate blocks until ALL assets are approved, then launches
  it('11. Launch gate: blocks with partial approvals, allows when all approved, re-blocks on edit', async () => {
    const detail = await createSampleBriefAndDrafts(srv.baseUrl);

    // Approve all except the last asset -> must stay blocked (409)
    for (const asset of detail.assets.slice(0, -1)) {
      const r = await fetch(`${srv.baseUrl}/api/assets/${asset.id}/approve`, {
        method: 'POST',
        headers: MARKETING_HEADERS,
      });
      assert.equal(r.status, 200);
    }
    const partialLaunch = await fetch(
      `${srv.baseUrl}/api/briefs/${detail.brief.id}/launch`,
      { method: 'POST', headers: MARKETING_HEADERS }
    );
    assert.equal(partialLaunch.status, 409);

    // Approve final asset -> launch succeeds
    const last = detail.assets[detail.assets.length - 1];
    assert.equal(
      (
        await fetch(`${srv.baseUrl}/api/assets/${last.id}/approve`, {
          method: 'POST',
          headers: MARKETING_HEADERS,
        })
      ).status,
      200
    );
    const okLaunch = await fetch(
      `${srv.baseUrl}/api/briefs/${detail.brief.id}/launch`,
      { method: 'POST', headers: MARKETING_HEADERS }
    );
    assert.equal(okLaunch.status, 200);
    const launched = (await okLaunch.json()) as BriefDetail;
    assert.equal(launched.brief.status, 'launched');
    assert.ok(launched.brief.launched_at);

    // Editing a live asset reopens draft and re-blocks launch
    const meta = detail.assets.find((a) => a.channel === 'Meta')!;
    await fetch(`${srv.baseUrl}/api/assets/${meta.id}`, {
      method: 'PUT',
      headers: MARKETING_HEADERS,
      body: JSON.stringify({
        content: {
          ...(meta.content as AdCopyContent),
          cta_text: 'Learn More',
        },
      }),
    });
    const reblocked = await fetch(
      `${srv.baseUrl}/api/briefs/${detail.brief.id}/launch`,
      { method: 'POST', headers: MARKETING_HEADERS }
    );
    assert.equal(reblocked.status, 409);
  });

  // Requirement 6: RBAC blocks admissions and missing roles across API
  it('12. Roles: blocks admissions and missing role headers with 403 across endpoints', async () => {
    const detail = await createSampleBriefAndDrafts(srv.baseUrl);
    const asset = detail.assets[0];

    const targets: Array<[string, string]> = [
      ['GET', '/api/meta'],
      ['GET', '/api/briefs'],
      ['GET', `/api/briefs/${detail.brief.id}`],
      ['POST', '/api/briefs'],
      ['POST', `/api/briefs/${detail.brief.id}/recommendations/generate`],
      ['POST', `/api/assets/${asset.id}/approve`],
      ['POST', `/api/briefs/${detail.brief.id}/launch`],
      ['GET', '/api/audit-logs'],
    ];

    for (const [method, url] of targets) {
      const admRes = await fetch(`${srv.baseUrl}${url}`, {
        method,
        headers: ADMISSIONS_HEADERS,
        body: method === 'POST' ? JSON.stringify({}) : undefined,
      });
      assert.equal(admRes.status, 403, `admissions ${method} ${url}`);

      const anonRes = await fetch(`${srv.baseUrl}${url}`, {
        method,
        body: method === 'POST' ? JSON.stringify({}) : undefined,
      });
      assert.equal(anonRes.status, 403, `missing role ${method} ${url}`);
    }
  });

  // Requirement 6: Audit log records user, timestamp, action on edits, approvals, blocks, and launch
  it('13. Audit log: logs edits, blocked checks, approvals, and launch with user and timestamp', async () => {
    const detail = await createSampleBriefAndDrafts(srv.baseUrl);
    const meta = detail.assets.find((a) => a.channel === 'Meta')!;

    // Trigger an edit
    await fetch(`${srv.baseUrl}/api/assets/${meta.id}`, {
      method: 'PUT',
      headers: MARKETING_HEADERS,
      body: JSON.stringify({
        content: { ...(meta.content as AdCopyContent), cta_text: 'Save Seat' },
      }),
    });

    // Trigger a blocked launch
    await fetch(`${srv.baseUrl}/api/briefs/${detail.brief.id}/launch`, {
      method: 'POST',
      headers: MARKETING_HEADERS,
    });

    // Approve all & launch
    for (const asset of detail.assets) {
      await fetch(`${srv.baseUrl}/api/assets/${asset.id}/approve`, {
        method: 'POST',
        headers: MARKETING_HEADERS,
      });
    }
    await fetch(`${srv.baseUrl}/api/briefs/${detail.brief.id}/launch`, {
      method: 'POST',
      headers: MARKETING_HEADERS,
    });

    const logsRes = await fetch(
      `${srv.baseUrl}/api/audit-logs?brief_id=${detail.brief.id}`,
      { headers: MARKETING_HEADERS }
    );
    assert.equal(logsRes.status, 200);
    const { audit_logs } = (await logsRes.json()) as {
      audit_logs: AuditLogEntry[];
    };
    const actions = new Set(audit_logs.map((l) => l.action));

    assert.ok(actions.has('brief_created'));
    assert.ok(actions.has('recommendations_generated'));
    assert.ok(actions.has('plan_approved'));
    assert.ok(actions.has('drafts_generated'));
    assert.ok(actions.has('asset_edited'));
    assert.ok(actions.has('launch_blocked'));
    assert.ok(actions.has('asset_approved'));
    assert.ok(actions.has('campaign_launched'));
    assert.ok(
      audit_logs.every(
        (l) =>
          l.user_name === 'maya.chen@example.edu' &&
          l.user_role === 'marketing' &&
          !Number.isNaN(Date.parse(l.timestamp))
      )
    );
  });

  // Deliverable: Fictional @example.edu emails only in generated assets
  it('14. Data hygiene: generated landing page and form use @example.edu emails only', async () => {
    const detail = await createSampleBriefAndDrafts(srv.baseUrl);
    const landing = detail.assets.find((a) => a.asset_type === 'landing_page')!;
    const form = detail.assets.find((a) => a.asset_type === 'registration_form')!;

    assert.match(
      (landing.content as LandingPageContent).contact_email,
      /@example\.edu$/
    );
    assert.match(
      (form.content as RegistrationFormContent).contact_email,
      /@example\.edu$/
    );
  });
});
