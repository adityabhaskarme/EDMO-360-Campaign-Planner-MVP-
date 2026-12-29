import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { AuditLogEntry } from '../../shared/types';

interface AuditLogViewProps {
  logs: AuditLogEntry[];
  briefTitle: string | null;
  scope: 'current' | 'all';
  onScopeChange: (scope: 'current' | 'all') => void;
}

const FILTERS = [
  { id: 'all', label: 'All Events' },
  { id: 'brief', label: 'Briefs' },
  { id: 'plan', label: 'Plans' },
  { id: 'asset', label: 'Assets' },
  { id: 'blocked', label: 'Blocks' },
  { id: 'launch', label: 'Launches' },
] as const;

type FilterId = (typeof FILTERS)[number]['id'];

function matchesFilter(action: string, filter: FilterId): boolean {
  if (filter === 'all') return true;
  if (filter === 'brief') return action.startsWith('brief_');
  if (filter === 'plan')
    return action.includes('recommendation') || action.startsWith('plan_');
  if (filter === 'asset')
    return action.startsWith('drafts_') || action.startsWith('asset_');
  if (filter === 'blocked') return action.includes('blocked');
  if (filter === 'launch') return action.includes('launch');
  return true;
}

function actionLabel(action: string): { label: string; color: string } {
  if (action.includes('blocked')) {
    return { label: action.replace(/_/g, ' '), color: 'text-[#B91C1C]' };
  }
  if (action.includes('approved') || action === 'campaign_launched') {
    return { label: action.replace(/_/g, ' '), color: 'text-[#15803D]' };
  }
  return { label: action.replace(/_/g, ' '), color: 'text-[#1D3557]' };
}

function formatUtc(iso: string): string {
  return iso.replace('T', ' ').slice(0, 19) + 'Z';
}

export function AuditLogView({
  logs,
  briefTitle,
  scope,
  onScopeChange,
}: AuditLogViewProps) {
  const [filter, setFilter] = useState<FilterId>('all');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (!matchesFilter(entry.action, filter)) return false;
      if (!q) return true;
      return (
        entry.details.toLowerCase().includes(q) ||
        entry.user_name.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q)
      );
    });
  }, [logs, filter, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2E6EC] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">
            Audit Log
          </h1>
          <p className="mt-1 text-sm text-[#4B5563]">
            Immutable record of brief edits, plan approvals, draft changes, compliance blocks, and launches.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-[#EEF2F6] rounded-md self-start">
          <button
            type="button"
            onClick={() => onScopeChange('current')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              scope === 'current'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            This Campaign
          </button>
          <button
            type="button"
            onClick={() => onScopeChange('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              scope === 'all'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            All Campaigns
          </button>
        </div>
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EEF2F6] rounded-md">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                filter === f.id
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search user, action, or details…"
            aria-label="Search audit log"
            className="w-full rounded-md border border-[#D1D5DB] bg-white pl-9 pr-3 py-1.5 text-sm text-[#111827]"
          />
        </div>
      </div>

      <div className="bg-white border border-[#E2E6EC] rounded-lg overflow-x-auto">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-[#6B7280]">
            No audit events match this filter
            {scope === 'current' && briefTitle ? ` for "${briefTitle}"` : ''}.
          </div>
        ) : (
          <table className="w-full text-left border-collapse min-w-[760px]">
            <thead>
              <tr className="border-b border-[#E2E6EC] bg-[#F9FAFB] text-xs font-medium text-[#4B5563]">
                <th className="py-3 pl-5 pr-3 w-44">Timestamp (UTC)</th>
                <th className="py-3 px-3 w-48">User</th>
                <th className="py-3 px-3 w-24">Role</th>
                <th className="py-3 px-3 w-44">Action</th>
                <th className="py-3 pl-3 pr-5">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E6EC] text-sm">
              {filtered.map((entry) => {
                const meta = actionLabel(entry.action);
                return (
                  <tr key={entry.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 pl-5 pr-3 align-top font-mono tabular-nums text-xs text-[#4B5563] whitespace-nowrap">
                      {formatUtc(entry.timestamp)}
                    </td>
                    <td className="py-3 px-3 align-top font-mono text-xs text-[#111827]">
                      {entry.user_name}
                    </td>
                    <td className="py-3 px-3 align-top text-xs text-[#4B5563]">
                      {entry.user_role}
                    </td>
                    <td className={`py-3 px-3 align-top text-xs font-medium capitalize ${meta.color}`}>
                      {meta.label}
                    </td>
                    <td className="py-3 pl-3 pr-5 align-top text-xs text-[#374151] leading-relaxed">
                      {entry.details}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
