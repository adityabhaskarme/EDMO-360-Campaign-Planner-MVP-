import React, { useEffect, useState } from 'react';
import { ArrowRight, Save } from 'lucide-react';
import type { Brief, CreateBriefInput } from '../../shared/types';

interface BriefViewProps {
  brief: Brief | null;
  isCreating: boolean;
  busy: boolean;
  onSave: (input: CreateBriefInput, generateAfter: boolean) => Promise<void>;
  onCancelCreate: () => void;
  onGoToRecommendations: () => void;
}

const EVENT_TYPES = [
  'Virtual Open House',
  'Program Webinar',
  'Campus Visit Day',
  'Application Workshop',
  'Faculty Q&A Panel',
];

const EMPTY_FORM: CreateBriefInput = {
  event_type: 'Virtual Open House',
  program: 'B.S. Cybersecurity',
  title: 'Spring 2027 B.S. Cybersecurity Virtual Open House',
  event_datetime: 'Mar 12, 2027 · 5:30 PM EST',
  audience: 'Transfer students and career-changers exploring IT security degrees',
  registration_goal: 150,
  paid_budget: 9000,
};

export function BriefView({
  brief,
  isCreating,
  busy,
  onSave,
  onCancelCreate,
  onGoToRecommendations,
}: BriefViewProps) {
  const [form, setForm] = useState<CreateBriefInput>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isCreating || !brief) {
      setForm(EMPTY_FORM);
    } else {
      setForm({
        event_type: brief.event_type,
        program: brief.program,
        title: brief.title,
        event_datetime: brief.event_datetime,
        audience: brief.audience,
        registration_goal: brief.registration_goal,
        paid_budget: brief.paid_budget,
      });
    }
    setError(null);
  }, [brief, isCreating]);

  const handleSubmit = async (generateAfter: boolean) => {
    setError(null);
    if (!form.title.trim() || !form.program.trim() || !form.audience.trim()) {
      setError('Complete the title, program, and audience fields before saving.');
      return;
    }
    if (form.registration_goal < 1) {
      setError('Registration goal must be at least 1.');
      return;
    }
    if (form.paid_budget < 0) {
      setError('Paid budget cannot be negative.');
      return;
    }
    try {
      await onSave(form, generateAfter);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save brief.');
    }
  };

  const cprEstimate =
    form.registration_goal > 0
      ? form.paid_budget / form.registration_goal
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2E6EC] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">
            {isCreating || !brief ? 'New Campaign Brief' : 'Campaign Brief'}
          </h1>
          <p className="mt-1 text-sm text-[#4B5563]">
            Define event goals, target audience, and paid media budget for Connected University.
          </p>
        </div>
        {!isCreating && brief && (
          <div className="text-xs text-[#6B7280] font-mono tabular-nums whitespace-nowrap">
            ID #{brief.id} · Created by {brief.created_by}
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 bg-white border border-[#E2E6EC] rounded-lg p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#374151]">Event Type</span>
              <select
                value={form.event_type}
                onChange={(e) => setForm({ ...form, event_type: e.target.value })}
                className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827]"
              >
                {EVENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#374151]">Academic Program</span>
              <input
                type="text"
                value={form.program}
                onChange={(e) => setForm({ ...form, program: e.target.value })}
                placeholder="e.g., M.S. Data Science"
                className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827]"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#374151]">Campaign / Event Title</span>
            <input
              type="text"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="e.g., Fall 2026 M.S. Data Science Virtual Open House"
              className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827]"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#374151]">Event Date &amp; Time</span>
            <input
              type="text"
              value={form.event_datetime}
              onChange={(e) => setForm({ ...form, event_datetime: e.target.value })}
              placeholder="e.g., Feb 18, 2027 · 6:00 PM EST"
              className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827]"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#374151]">Target Audience</span>
            <textarea
              rows={3}
              value={form.audience}
              onChange={(e) => setForm({ ...form, audience: e.target.value })}
              placeholder="Describe the prospective student segment you want to reach."
              className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827]"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#374151]">Registration Goal</span>
              <input
                type="number"
                min={1}
                step={1}
                value={form.registration_goal}
                onChange={(e) =>
                  setForm({
                    ...form,
                    registration_goal: Math.max(1, Number(e.target.value) || 0),
                  })
                }
                className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm font-mono tabular-nums text-[#111827]"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#374151]">Paid Media Budget (USD)</span>
              <input
                type="number"
                min={0}
                step={100}
                value={form.paid_budget}
                onChange={(e) =>
                  setForm({
                    ...form,
                    paid_budget: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm font-mono tabular-nums text-[#111827]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#E2E6EC]">
            <div className="flex items-center gap-2">
              {isCreating && brief && (
                <button
                  type="button"
                  onClick={onCancelCreate}
                  disabled={busy}
                  className="px-4 py-2 text-sm font-medium text-[#374151] bg-white border border-[#D1D5DB] rounded-md hover:bg-[#F9FAFB] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
              )}
              <button
                type="button"
                onClick={() => handleSubmit(false)}
                disabled={busy}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#111827] bg-white border border-[#D1D5DB] rounded-md hover:bg-[#F9FAFB] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Save className="w-4 h-4" />
                {isCreating || !brief ? 'Save Brief' : 'Update Brief'}
              </button>
            </div>

            <button
              type="button"
              onClick={() => handleSubmit(true)}
              disabled={busy}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1D3557] rounded-md hover:bg-[#152842] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {busy ? 'Working…' : 'Save & Generate Recommendations'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <aside className="bg-white border border-[#E2E6EC] rounded-lg p-6 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-[#111827]">Planning Target</h2>
            <p className="mt-1 text-xs text-[#6B7280]">
              Derived benchmarks used when proposing your 5-channel mix.
            </p>
          </div>

          <dl className="divide-y divide-[#E2E6EC] text-sm">
            <div className="py-3 flex items-center justify-between">
              <dt className="text-[#4B5563]">Goal registrations</dt>
              <dd className="font-mono tabular-nums font-medium text-[#111827]">
                {form.registration_goal.toLocaleString()}
              </dd>
            </div>
            <div className="py-3 flex items-center justify-between">
              <dt className="text-[#4B5563]">Paid budget</dt>
              <dd className="font-mono tabular-nums font-medium text-[#111827]">
                ${form.paid_budget.toLocaleString()}
              </dd>
            </div>
            <div className="py-3 flex items-center justify-between">
              <dt className="text-[#4B5563]">Target blended CPR</dt>
              <dd className="font-mono tabular-nums font-medium text-[#111827]">
                ${cprEstimate.toFixed(2)}
              </dd>
            </div>
            <div className="py-3 flex items-center justify-between">
              <dt className="text-[#4B5563]">Institution domain</dt>
              <dd className="font-mono text-xs text-[#111827]">@example.edu</dd>
            </div>
          </dl>

          <div className="pt-2 border-t border-[#E2E6EC] space-y-2 text-xs text-[#4B5563]">
            <p className="font-medium text-[#111827]">Compliance guardrails active</p>
            <ul className="space-y-1.5 list-disc pl-4">
              <li>Google Search headlines capped at 30 chars, descriptions at 90 chars.</li>
              <li>Guaranteed admission or job outcome language blocked on approval.</li>
              <li>Registration form requires explicit email consent.</li>
            </ul>
          </div>

          {!isCreating && brief && (
            <button
              type="button"
              onClick={onGoToRecommendations}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-[#1D3557] bg-[#F1F5F9] rounded-md hover:bg-[#E2E8F0] whitespace-nowrap"
            >
              Open Channel Recommendations
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </aside>
      </div>
    </div>
  );
}
