import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, RefreshCw, Save } from 'lucide-react';
import type { Brief, Recommendation } from '../../shared/types';

interface RecommendationsViewProps {
  brief: Brief;
  recommendations: Recommendation[];
  busy: boolean;
  onGenerate: () => Promise<void>;
  onSaveMix: (
    items: Array<{ id: number; selected: boolean; budget: number }>
  ) => Promise<void>;
  onApproveAndGenerateDrafts: () => Promise<void>;
}

function estimateRow(rec: Recommendation, budget: number, goal: number): number {
  if (rec.channel === 'Email') {
    const ownedBase = Math.max(12, Math.round(goal * 0.22));
    return budget > 0 ? ownedBase + Math.round(budget / Math.max(rec.cpr, 1)) : ownedBase;
  }
  if (budget <= 0 || rec.cpr <= 0) return 0;
  return Math.round(budget / rec.cpr);
}

export function RecommendationsView({
  brief,
  recommendations,
  busy,
  onGenerate,
  onSaveMix,
  onApproveAndGenerateDrafts,
}: RecommendationsViewProps) {
  const [rows, setRows] = useState<
    Array<{ id: number; selected: boolean; budget: number }>
  >([]);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setRows(
      recommendations.map((r) => ({
        id: r.id,
        selected: r.selected,
        budget: r.budget,
      }))
    );
    setDirty(false);
  }, [recommendations]);

  const rowMap = new Map(rows.map((r) => [r.id, r]));

  const updateRow = (id: number, patch: Partial<{ selected: boolean; budget: number }>) => {
    setRows((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
    setDirty(true);
  };

  const selectedRecs = recommendations.filter(
    (r) => rowMap.get(r.id)?.selected ?? r.selected
  );

  const selectedBudget = selectedRecs.reduce((sum, r) => {
    const b = rowMap.get(r.id)?.budget ?? r.budget;
    return sum + Math.max(0, b);
  }, 0);

  const selectedEst = selectedRecs.reduce((sum, r) => {
    const b = rowMap.get(r.id)?.budget ?? r.budget;
    return sum + estimateRow(r, b, brief.registration_goal);
  }, 0);

  const goalPct =
    brief.registration_goal > 0
      ? Math.min(100, Math.round((selectedEst / brief.registration_goal) * 100))
      : 0;
  const overGoal = selectedEst >= brief.registration_goal;
  const budgetDelta = selectedBudget - brief.paid_budget;

  const handleSave = async () => {
    await onSaveMix(rows);
    setDirty(false);
  };

  const handleApproveAndDraft = async () => {
    if (dirty) {
      await onSaveMix(rows);
      setDirty(false);
    }
    await onApproveAndGenerateDrafts();
  };

  if (recommendations.length === 0) {
    return (
      <div className="space-y-6">
        <div className="border-b border-[#E2E6EC] pb-5">
          <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">
            Channel Recommendations
          </h1>
          <p className="mt-1 text-sm text-[#4B5563]">
            Generate 5 tailored channel options (Meta, LinkedIn, Google Search, Retargeting, Email) for {brief.title}.
          </p>
        </div>

        <div className="bg-white border border-[#E2E6EC] rounded-lg px-6 py-12 text-center space-y-4">
          <h2 className="text-base font-semibold text-[#111827]">
            No recommendations generated yet
          </h2>
          <p className="text-sm text-[#4B5563] max-w-md mx-auto">
            Create channel recommendations sized to your ${brief.paid_budget.toLocaleString()} paid budget and {brief.registration_goal} registration goal.
          </p>
          <button
            type="button"
            onClick={onGenerate}
            disabled={busy}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1D3557] rounded-md hover:bg-[#152842] disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
            {busy ? 'Generating…' : 'Generate 5 Channel Options'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2E6EC] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">
            Channel Recommendations
          </h1>
          <p className="mt-1 text-sm text-[#4B5563]">
            Select channels, adjust budgets, and approve the media plan before generating drafts.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onGenerate}
            disabled={busy}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#374151] bg-white border border-[#D1D5DB] rounded-md hover:bg-[#F9FAFB] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            Regenerate Mix
          </button>
        </div>
      </div>

      {/* Summary projection bar */}
      <div className="bg-white border border-[#E2E6EC] rounded-lg p-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 pb-4">
          <div>
            <div className="text-xs text-[#6B7280]">Selected channels</div>
            <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-[#111827]">
              {selectedRecs.length} of {recommendations.length}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#6B7280]">Allocated budget</div>
            <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-[#111827]">
              ${selectedBudget.toLocaleString()}
            </div>
            <div
              className={`mt-0.5 text-xs font-mono tabular-nums ${
                budgetDelta > 0 ? 'text-[#B45309]' : 'text-[#6B7280]'
              }`}
            >
              {budgetDelta === 0
                ? 'On brief budget'
                : budgetDelta > 0
                  ? `+$${budgetDelta.toLocaleString()} over brief`
                  : `$${Math.abs(budgetDelta).toLocaleString()} unallocated`}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#6B7280]">Projected registrations</div>
            <div
              className={`mt-1 text-xl font-semibold font-mono tabular-nums ${
                overGoal ? 'text-[#15803D]' : 'text-[#111827]'
              }`}
            >
              {selectedEst.toLocaleString()}
            </div>
            <div className="mt-0.5 text-xs text-[#6B7280] font-mono tabular-nums">
              Goal: {brief.registration_goal.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#6B7280]">Plan status</div>
            <div
              className={`mt-1 text-sm font-semibold ${
                brief.status === 'plan_approved' || brief.status === 'launched'
                  ? 'text-[#15803D]'
                  : 'text-[#B45309]'
              }`}
            >
              {brief.status === 'launched'
                ? 'Launched'
                : brief.status === 'plan_approved'
                  ? 'Plan approved'
                  : 'Pending approval'}
            </div>
            <div className="mt-0.5 text-xs text-[#6B7280]">
              {dirty ? 'Unsaved budget edits' : 'Synced with database'}
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#4B5563]">
            <span>Estimated registration attainment vs. goal</span>
            <span className="font-mono tabular-nums font-medium">
              {selectedEst} / {brief.registration_goal} ({Math.round((selectedEst / Math.max(1, brief.registration_goal)) * 100)}%)
            </span>
          </div>
          <div className="h-2 w-full rounded bg-[#EEF2F6] overflow-hidden">
            <div
              className={`h-full transition-all duration-200 ${
                overGoal ? 'bg-[#15803D]' : 'bg-[#1D3557]'
              }`}
              style={{ width: `${goalPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Recommendations table */}
      <div className="bg-white border border-[#E2E6EC] rounded-lg overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[780px]">
          <thead>
            <tr className="border-b border-[#E2E6EC] bg-[#F9FAFB] text-xs font-medium text-[#4B5563]">
              <th className="py-3 pl-5 pr-3 w-12">Use</th>
              <th className="py-3 px-3 w-36">Channel</th>
              <th className="py-3 px-3">Audience &amp; Rationale</th>
              <th className="py-3 px-3 text-right w-36">Budget ($)</th>
              <th className="py-3 px-3 text-right w-24">CPR ($)</th>
              <th className="py-3 pl-3 pr-5 text-right w-28">Est. Regs</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E6EC] text-sm">
            {recommendations.map((rec) => {
              const state = rowMap.get(rec.id) ?? {
                id: rec.id,
                selected: rec.selected,
                budget: rec.budget,
              };
              const est = estimateRow(rec, state.budget, brief.registration_goal);

              return (
                <tr
                  key={rec.id}
                  className={`transition-colors ${
                    state.selected ? 'bg-white' : 'bg-[#FAFAFB] opacity-75'
                  } hover:bg-[#F8FAFC]`}
                >
                  <td className="py-3.5 pl-5 pr-3 align-top">
                    <input
                      type="checkbox"
                      checked={state.selected}
                      onChange={(e) =>
                        updateRow(rec.id, { selected: e.target.checked })
                      }
                      aria-label={`Select ${rec.channel}`}
                      className="mt-0.5 h-4 w-4 rounded border-[#D1D5DB] accent-[#1D3557]"
                    />
                  </td>
                  <td className="py-3.5 px-3 align-top">
                    <div className="font-medium text-[#111827]">{rec.channel}</div>
                    <div className="mt-0.5 text-xs text-[#6B7280]">
                      {rec.channel === 'Email' ? 'Owned CRM' : 'Paid media'}
                    </div>
                  </td>
                  <td className="py-3.5 px-3 align-top space-y-1">
                    <div className="text-[#111827]">{rec.audience}</div>
                    <div className="text-xs text-[#6B7280]">{rec.reason}</div>
                  </td>
                  <td className="py-3.5 px-3 align-top text-right">
                    <input
                      type="number"
                      min={0}
                      step={50}
                      value={state.budget}
                      onChange={(e) =>
                        updateRow(rec.id, {
                          budget: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      aria-label={`${rec.channel} budget`}
                      className="w-28 rounded-md border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-right text-sm font-mono tabular-nums text-[#111827]"
                    />
                  </td>
                  <td className="py-3.5 px-3 align-top text-right font-mono tabular-nums text-[#374151] pt-5">
                    ${rec.cpr}
                  </td>
                  <td className="py-3.5 pl-3 pr-5 align-top text-right font-mono tabular-nums font-medium text-[#111827] pt-5">
                    {est}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-[#6B7280]">
          Email includes an owned opted-in baseline projected from your registration goal even at $0 paid spend.
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSave}
            disabled={busy || !dirty}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#111827] bg-white border border-[#D1D5DB] rounded-md hover:bg-[#F9FAFB] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Save className="w-4 h-4" />
            Save Budgets
          </button>

          <button
            type="button"
            onClick={handleApproveAndDraft}
            disabled={busy || selectedRecs.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1D3557] rounded-md hover:bg-[#152842] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Check className="w-4 h-4" />
            {busy ? 'Processing…' : 'Approve Plan & Generate Drafts'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
