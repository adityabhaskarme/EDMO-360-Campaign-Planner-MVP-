import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Rocket,
} from 'lucide-react';
import type { Asset, Brief, LaunchCheck } from '../../shared/types';
import { ApiError } from '../api';

interface LaunchViewProps {
  brief: Brief;
  assets: Asset[];
  launchCheck: LaunchCheck;
  busy: boolean;
  onLaunch: () => Promise<void>;
  onReviewAsset: (assetId: number) => void;
}

export function LaunchView({
  brief,
  assets,
  launchCheck,
  busy,
  onLaunch,
  onReviewAsset,
}: LaunchViewProps) {
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [serverBlockers, setServerBlockers] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);

  const handleLaunchClick = async () => {
    setLaunchError(null);
    setServerBlockers([]);
    try {
      await onLaunch();
      setConfirming(false);
    } catch (err) {
      setConfirming(false);
      if (err instanceof ApiError) {
        setLaunchError(err.message);
        if (err.blockers) setServerBlockers(err.blockers);
      } else {
        setLaunchError(err instanceof Error ? err.message : 'Launch blocked.');
      }
    }
  };

  const isLaunched = brief.status === 'launched';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2E6EC] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">
            Launch Gate
          </h1>
          <p className="mt-1 text-sm text-[#4B5563]">
            Simulated launch stays blocked until every campaign asset is approved and passes server-side validation.
          </p>
        </div>

        <span
          className={`text-sm font-semibold whitespace-nowrap ${
            isLaunched
              ? 'text-[#15803D]'
              : launchCheck.ready
                ? 'text-[#15803D]'
                : 'text-[#B45309]'
          }`}
        >
          {isLaunched
            ? 'Campaign launched'
            : launchCheck.ready
              ? 'Ready to launch'
              : 'Launch blocked'}
        </span>
      </div>

      {isLaunched && (
        <div className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg p-5 flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[#14532D]">
              Simulated launch completed for {brief.title}
            </h2>
            <p className="text-xs text-[#166534] font-mono tabular-nums">
              Launched at {brief.launched_at ? brief.launched_at.replace('T', ' ').slice(0, 19) + 'Z' : 'recorded'} · {assets.length} approved assets live · Connected University
            </p>
          </div>
        </div>
      )}

      {(launchError || (!launchCheck.ready && !isLaunched)) && (
        <div
          role={launchError ? 'alert' : undefined}
          className="bg-[#FFFBEB] border border-[#FDE68A] rounded-lg p-5 space-y-2"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#92400E]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {launchError || 'Remaining prerequisites before launch'}
            </span>
          </div>
          <ul className="list-disc pl-6 text-xs text-[#92400E] space-y-1">
            {(serverBlockers.length > 0
              ? serverBlockers
              : launchCheck.blockers
            ).map((msg, i) => (
              <li key={i}>{msg}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Checklist table */}
      <div className="bg-white border border-[#E2E6EC] rounded-lg overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-[#E2E6EC] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#111827]">
            {isLaunched ? 'What Went Live' : 'Asset Approval Checklist'}
          </h2>
          <span className="text-xs font-mono tabular-nums text-[#4B5563]">
            {launchCheck.approved_assets} / {launchCheck.total_assets} approved
          </span>
        </div>

        {assets.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-[#6B7280]">
            No assets have been generated for this campaign yet.
          </div>
        ) : (
          <table className="w-full text-left border-collapse min-w-[640px]">
            <thead>
              <tr className="border-b border-[#E2E6EC] bg-[#F9FAFB] text-xs font-medium text-[#4B5563]">
                <th className="py-2.5 pl-5 pr-3">Asset</th>
                <th className="py-2.5 px-3 w-36">Channel / Type</th>
                <th className="py-2.5 px-3 w-32">Compliance</th>
                <th className="py-2.5 px-3 w-28">Status</th>
                <th className="py-2.5 pl-3 pr-5 text-right w-28">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E6EC] text-sm">
              {assets.map((asset) => (
                <tr key={asset.id} className="hover:bg-[#F8FAFC]">
                  <td className="py-3 pl-5 pr-3 font-medium text-[#111827]">
                    {asset.title}
                  </td>
                  <td className="py-3 px-3 text-xs text-[#4B5563]">
                    {asset.channel ??
                      (asset.asset_type === 'landing_page'
                        ? 'Landing Page'
                        : 'Registration Form')}
                  </td>
                  <td
                    className={`py-3 px-3 text-xs font-medium ${
                      asset.validation.valid ? 'text-[#15803D]' : 'text-[#B91C1C]'
                    }`}
                  >
                    {asset.validation.valid
                      ? 'Pass'
                      : `${asset.validation.errors.length} issue(s)`}
                  </td>
                  <td
                    className={`py-3 px-3 text-xs font-medium ${
                      asset.status === 'approved'
                        ? 'text-[#15803D]'
                        : 'text-[#B45309]'
                    }`}
                  >
                    {isLaunched
                      ? 'Live'
                      : asset.status === 'approved'
                        ? 'Approved'
                        : 'Pending'}
                  </td>
                  <td className="py-3 pl-3 pr-5 text-right">
                    <button
                      type="button"
                      onClick={() => onReviewAsset(asset.id)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#1D3557] hover:underline whitespace-nowrap"
                    >
                      Review
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {confirming && !isLaunched && (
        <div className="bg-white border border-[#1D3557] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-sm font-semibold text-[#111827]">
              Confirm simulated launch?
            </div>
            <div className="text-xs text-[#4B5563]">
              This will mark all {assets.length} approved assets for &ldquo;{brief.title}&rdquo; as live and record the launch in the Audit Log.
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={busy}
              className="px-4 py-2 text-xs font-medium text-[#374151] bg-white border border-[#D1D5DB] rounded-md hover:bg-[#F9FAFB] whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleLaunchClick}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1D3557] rounded-md hover:bg-[#152842] disabled:opacity-50 whitespace-nowrap"
            >
              <Rocket className="w-3.5 h-3.5" />
              {busy ? 'Launching…' : 'Confirm & Launch'}
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <p className="text-xs text-[#6B7280]">
          Launching verifies approval state on the server and records the launch in the Audit Log.
        </p>

        {!confirming && (
          <button
            type="button"
            onClick={() =>
              launchCheck.ready ? setConfirming(true) : handleLaunchClick()
            }
            disabled={busy || isLaunched}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#1D3557] rounded-md hover:bg-[#152842] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Rocket className="w-4 h-4" />
            {isLaunched
              ? 'Campaign Launched'
              : busy
                ? 'Checking Gate…'
                : 'Launch Campaign'}
          </button>
        )}
      </div>
    </div>
  );
}
