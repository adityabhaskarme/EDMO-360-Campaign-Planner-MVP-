import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  RefreshCw,
  Save,
} from 'lucide-react';
import campusHeroImg from '../assets/images/connected_university_campus_1798552893563.jpg';
import type {
  AdCopyContent,
  Asset,
  AssetContent,
  Brief,
  LandingPageContent,
  RegistrationFormContent,
  ValidationIssue,
} from '../../shared/types';
import { ApiError } from '../api';

interface DraftsViewProps {
  brief: Brief;
  assets: Asset[];
  selectedAssetId: number | null;
  onSelectAsset: (assetId: number) => void;
  busy: boolean;
  onGenerateDrafts: () => Promise<void>;
  onSaveAsset: (assetId: number, content: AssetContent) => Promise<void>;
  onRegenerateAsset: (assetId: number, variant: number) => Promise<void>;
  onApproveAsset: (assetId: number) => Promise<void>;
  onGoToLaunch: () => void;
  onGoToRecommendations: () => void;
}

const GOOGLE_HEADLINE_MAX = 30;
const GOOGLE_DESCRIPTION_MAX = 90;

export function DraftsView({
  brief,
  assets,
  selectedAssetId,
  onSelectAsset,
  busy,
  onGenerateDrafts,
  onSaveAsset,
  onRegenerateAsset,
  onApproveAsset,
  onGoToLaunch,
  onGoToRecommendations,
}: DraftsViewProps) {
  const activeAsset =
    assets.find((a) => a.id === selectedAssetId) ?? assets[0] ?? null;

  const [draftState, setDraftState] = useState<{
    assetId: number;
    content: AssetContent;
  } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [variant, setVariant] = useState(1);
  const [serverErrors, setServerErrors] = useState<ValidationIssue[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    if (activeAsset) {
      setDraftState({
        assetId: activeAsset.id,
        content: structuredClone(activeAsset.content),
      });
      setDirty(false);
      setServerErrors(activeAsset.validation.errors);
      setErrorMsg(null);
    } else {
      setDraftState(null);
      setServerErrors([]);
      setErrorMsg(null);
    }
  }, [activeAsset?.id, activeAsset?.updated_at]);

  const draftContent =
    activeAsset && draftState?.assetId === activeAsset.id
      ? draftState.content
      : activeAsset?.content ?? null;

  if (assets.length === 0) {
    return (
      <div className="space-y-6">
        <div className="border-b border-[#E2E6EC] pb-5">
          <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">
            Campaign Drafts
          </h1>
          <p className="mt-1 text-sm text-[#4B5563]">
            Generate ad copy for each selected channel plus 1 landing page and 1 registration form.
          </p>
        </div>

        <div className="bg-white border border-[#E2E6EC] rounded-lg px-6 py-12 text-center space-y-4">
          <h2 className="text-base font-semibold text-[#111827]">
            {brief.status === 'draft'
              ? 'Approve your channel plan first'
              : 'No drafts generated yet'}
          </h2>
          <p className="text-sm text-[#4B5563] max-w-md mx-auto">
            {brief.status === 'draft'
              ? 'Once your selected channels are approved in Recommendations, you can generate compliant copy drafts here.'
              : 'Generate ad copy for every selected channel along with the Connected University event landing page and registration form.'}
          </p>
          {brief.status === 'draft' ? (
            <button
              type="button"
              onClick={onGoToRecommendations}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1D3557] rounded-md hover:bg-[#152842]"
            >
              Go to Recommendations
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onGenerateDrafts}
              disabled={busy}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1D3557] rounded-md hover:bg-[#152842] disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
              {busy ? 'Generating…' : 'Generate All Drafts'}
            </button>
          )}
        </div>
      </div>
    );
  }

  const approvedCount = assets.filter((a) => a.status === 'approved').length;

  const handleSave = async () => {
    if (!activeAsset || !draftContent) return;
    setErrorMsg(null);
    try {
      await onSaveAsset(activeAsset.id, draftContent);
      setDirty(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save draft.');
    }
  };

  const handleApprove = async () => {
    if (!activeAsset || !draftContent) return;
    setErrorMsg(null);
    setServerErrors([]);
    try {
      if (dirty) {
        await onSaveAsset(activeAsset.id, draftContent);
        setDirty(false);
      }
      await onApproveAsset(activeAsset.id);
    } catch (err) {
      if (err instanceof ApiError && err.errors?.length) {
        setServerErrors(err.errors);
        setErrorMsg(err.message);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Approval failed.');
      }
    }
  };

  const handleRegenerate = async () => {
    if (!activeAsset) return;
    setErrorMsg(null);
    setServerErrors([]);
    try {
      await onRegenerateAsset(activeAsset.id, variant);
      setVariant((v) => v + 1);
      setDirty(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Regeneration failed.');
    }
  };

  const patchContent = (next: AssetContent) => {
    if (!activeAsset) return;
    setDraftState({ assetId: activeAsset.id, content: next });
    setDirty(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2E6EC] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">
            Campaign Drafts
          </h1>
          <p className="mt-1 text-sm text-[#4B5563]">
            Review, edit, regenerate, and approve every asset. Server-side checks run before approval is granted.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs font-mono tabular-nums text-[#4B5563] whitespace-nowrap">
            {approvedCount} / {assets.length} approved
          </span>
          <button
            type="button"
            onClick={onGenerateDrafts}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#374151] bg-white border border-[#D1D5DB] rounded-md hover:bg-[#F9FAFB] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            Regenerate All
          </button>
          <button
            type="button"
            onClick={onGoToLaunch}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#1D3557] rounded-md hover:bg-[#152842] whitespace-nowrap shrink-0"
          >
            Launch Gate
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left asset list */}
        <div className="lg:col-span-4 bg-white border border-[#E2E6EC] rounded-lg divide-y divide-[#E2E6EC]">
          {assets.map((asset) => {
            const isSelected = activeAsset?.id === asset.id;
            const hasErrors = !asset.validation.valid;
            return (
              <button
                key={asset.id}
                type="button"
                onClick={() => onSelectAsset(asset.id)}
                className={`w-full text-left px-4 py-3.5 transition-colors flex items-start justify-between gap-3 ${
                  isSelected
                    ? 'bg-[#F1F5F9]'
                    : 'bg-white hover:bg-[#F9FAFB]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#111827] truncate">
                    {asset.title}
                  </div>
                  <div className="mt-0.5 text-xs text-[#6B7280] flex items-center gap-1.5">
                    <span>
                      {asset.asset_type === 'ad_copy'
                        ? asset.channel
                        : asset.asset_type === 'landing_page'
                          ? 'Landing page'
                          : 'Registration form'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{asset.generator_source}</span>
                  </div>
                </div>

                <span
                  className={`text-xs font-medium whitespace-nowrap shrink-0 pt-0.5 ${
                    hasErrors
                      ? 'text-[#B91C1C]'
                      : asset.status === 'approved'
                        ? 'text-[#15803D]'
                        : 'text-[#B45309]'
                  }`}
                >
                  {hasErrors
                    ? 'Blocked'
                    : asset.status === 'approved'
                      ? 'Approved'
                      : 'Pending'}
                </span>
              </button>
            );
          })}
        </div>

        {/* Right editor & preview */}
        {activeAsset && draftContent && (
          <div className="lg:col-span-8 bg-white border border-[#E2E6EC] rounded-lg p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E6EC] pb-4">
              <div>
                <h2 className="text-lg font-semibold text-[#111827]">
                  {activeAsset.title}
                </h2>
                <div className="mt-0.5 text-xs text-[#6B7280] flex items-center gap-2">
                  <span>
                    {activeAsset.status === 'approved'
                      ? `Approved by ${activeAsset.approved_by}`
                      : 'Draft — awaiting approval'}
                  </span>
                  {dirty && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#B45309] font-medium">Unsaved edits</span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRegenerate}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#374151] bg-white border border-[#D1D5DB] rounded-md hover:bg-[#F9FAFB] disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                  Regenerate
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={busy || !dirty}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111827] bg-white border border-[#D1D5DB] rounded-md hover:bg-[#F9FAFB] disabled:opacity-50 whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save
                </button>
                <button
                  type="button"
                  onClick={handleApprove}
                  disabled={busy || (!dirty && activeAsset.status === 'approved')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1D3557] rounded-md hover:bg-[#152842] disabled:opacity-50 whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  {activeAsset.status === 'approved' && !dirty
                    ? 'Approved'
                    : 'Approve Asset'}
                </button>
              </div>
            </div>

            {(errorMsg || serverErrors.length > 0) && (
              <div
                role="alert"
                className="rounded-md border border-[#FECACA] bg-[#FEF2F2] p-4 space-y-2"
              >
                <div className="flex items-center gap-2 text-sm font-medium text-[#991B1B]">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg || 'Server-side compliance check blocked approval.'}</span>
                </div>
                {serverErrors.length > 0 && (
                  <ul className="list-disc pl-6 text-xs text-[#991B1B] space-y-1">
                    {serverErrors.map((issue, idx) => (
                      <li key={`${issue.code}-${idx}`}>{issue.message}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {activeAsset.validation.valid &&
              activeAsset.status === 'approved' &&
              !dirty && (
                <div className="flex items-center gap-2 text-xs text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] rounded-md px-3.5 py-2.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Passed all server-side compliance checks and approved for launch.</span>
                </div>
              )}

            {/* Ad Copy Editor */}
            {activeAsset.asset_type === 'ad_copy' && (
              <AdCopyEditor
                channel={activeAsset.channel}
                content={draftContent as AdCopyContent}
                onChange={(next) => patchContent(next)}
              />
            )}

            {/* Landing Page Editor + Live Campus Preview */}
            {activeAsset.asset_type === 'landing_page' && (
              <LandingPageEditor
                content={draftContent as LandingPageContent}
                imgFailed={imgFailed}
                onImgError={() => setImgFailed(true)}
                onChange={(next) => patchContent(next)}
              />
            )}

            {/* Registration Form Editor */}
            {activeAsset.asset_type === 'registration_form' && (
              <RegistrationFormEditor
                content={draftContent as RegistrationFormContent}
                onChange={(next) => patchContent(next)}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function AdCopyEditor({
  channel,
  content,
  onChange,
}: {
  channel: Asset['channel'];
  content: AdCopyContent;
  onChange: (next: AdCopyContent) => void;
}) {
  const isGoogle = channel === 'Google Search';
  const headline = content.headline ?? '';
  const description = content.description ?? '';
  const headlineOver = isGoogle && headline.trim().length > GOOGLE_HEADLINE_MAX;
  const descOver = isGoogle && description.trim().length > GOOGLE_DESCRIPTION_MAX;

  return (
    <div className="space-y-4">
      <label className="block space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-[#374151]">
            {channel === 'Email' ? 'Subject Line' : 'Headline'}
          </span>
          {isGoogle && (
            <span
              className={`font-mono tabular-nums ${
                headlineOver ? 'text-[#B91C1C] font-medium' : 'text-[#6B7280]'
              }`}
            >
              {headline.trim().length} / {GOOGLE_HEADLINE_MAX}
            </span>
          )}
        </div>
        <input
          type="text"
          value={headline}
          onChange={(e) => onChange({ ...content, headline: e.target.value })}
          className={`w-full rounded-md border px-3 py-2 text-sm text-[#111827] ${
            headlineOver ? 'border-[#DC2626] bg-[#FEF2F2]/40' : 'border-[#D1D5DB] bg-white'
          }`}
        />
      </label>

      <label className="block space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-[#374151]">Description</span>
          {isGoogle && (
            <span
              className={`font-mono tabular-nums ${
                descOver ? 'text-[#B91C1C] font-medium' : 'text-[#6B7280]'
              }`}
            >
              {description.trim().length} / {GOOGLE_DESCRIPTION_MAX}
            </span>
          )}
        </div>
        <textarea
          rows={2}
          value={content.description}
          onChange={(e) => onChange({ ...content, description: e.target.value })}
          className={`w-full rounded-md border px-3 py-2 text-sm text-[#111827] ${
            descOver ? 'border-[#DC2626] bg-[#FEF2F2]/40' : 'border-[#D1D5DB] bg-white'
          }`}
        />
      </label>

      <label className="block space-y-1.5">
        <span className="text-xs font-medium text-[#374151]">
          {channel === 'Email' ? 'Email Body' : 'Primary Body Copy'}
        </span>
        <textarea
          rows={channel === 'Email' ? 7 : 4}
          value={content.body}
          onChange={(e) => onChange({ ...content, body: e.target.value })}
          className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827]"
        />
      </label>

      <label className="block space-y-1.5 max-w-xs">
        <span className="text-xs font-medium text-[#374151]">Call to Action</span>
        <input
          type="text"
          value={content.cta_text}
          onChange={(e) => onChange({ ...content, cta_text: e.target.value })}
          className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827]"
        />
      </label>

      {isGoogle && (
        <div className="pt-4 border-t border-[#E2E6EC]">
          <div className="text-xs font-medium text-[#6B7280] mb-2">
            Search snippet preview
          </div>
          <div className="rounded-md bg-[#F9FAFB] p-4 space-y-1">
            <div className="text-xs text-[#4B5563] font-mono">
              connected-university.example.edu
            </div>
            <div className="text-base font-medium text-[#1D3557]">
              {content.headline || 'Untitled headline'}
            </div>
            <div className="text-sm text-[#374151]">
              {content.description || 'Description preview'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function LandingPageEditor({
  content,
  imgFailed,
  onImgError,
  onChange,
}: {
  content: LandingPageContent;
  imgFailed: boolean;
  onImgError: () => void;
  onChange: (next: LandingPageContent) => void;
}) {
  return (
    <div className="space-y-5">
      {/* Live editorial preview */}
      <div className="rounded-lg overflow-hidden border border-[#E2E6EC] bg-[#F9FAFB]">
        <div className="relative h-44 w-full bg-[#1D3557] overflow-hidden">
          {!imgFailed ? (
            <img
              src={campusHeroImg}
              alt="Connected University modern limestone campus courtyard at morning light"
              referrerPolicy="no-referrer"
              onError={onImgError}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="h-full w-full bg-gradient-to-br from-[#1D3557] to-[#334E73] flex items-end p-5">
              <span className="text-white/80 text-xs font-medium">
                Connected University Campus
              </span>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent flex flex-col justify-end p-5">
            <div className="text-xs text-white/85">Connected University</div>
            <div className="text-lg font-semibold text-white leading-snug text-balance">
              {content.headline || 'Landing page headline'}
            </div>
            <div className="mt-1 text-xs text-white/85">
              {content.subheadline}
            </div>
          </div>
        </div>
        <div className="px-5 py-3 flex items-center justify-between gap-4 text-xs text-[#4B5563]">
          <span className="truncate">{content.schedule_note}</span>
          <span className="font-medium text-[#1D3557] whitespace-nowrap shrink-0">
            {content.cta_text}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[#374151]">Page Headline</span>
          <input
            type="text"
            value={content.headline}
            onChange={(e) => onChange({ ...content, headline: e.target.value })}
            className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827]"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[#374151]">Contact Email</span>
          <input
            type="email"
            value={content.contact_email}
            onChange={(e) =>
              onChange({ ...content, contact_email: e.target.value })
            }
            className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm font-mono text-[#111827]"
          />
        </label>
      </div>

      <label className="block space-y-1.5">
        <span className="text-xs font-medium text-[#374151]">Subheadline</span>
        <input
          type="text"
          value={content.subheadline}
          onChange={(e) => onChange({ ...content, subheadline: e.target.value })}
          className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827]"
        />
      </label>

      <label className="block space-y-1.5">
        <span className="text-xs font-medium text-[#374151]">Overview Copy</span>
        <textarea
          rows={4}
          value={content.body}
          onChange={(e) => onChange({ ...content, body: e.target.value })}
          className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827]"
        />
      </label>

      <label className="block space-y-1.5">
        <span className="text-xs font-medium text-[#374151]">
          Session Highlights (one per line)
        </span>
        <textarea
          rows={4}
          value={(content.highlights ?? []).join('\n')}
          onChange={(e) =>
            onChange({
              ...content,
              highlights: e.target.value
                .split('\n')
                .map((line) => line.trim())
                .filter(Boolean),
            })
          }
          className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827]"
        />
      </label>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[#374151]">Primary CTA</span>
          <input
            type="text"
            value={content.cta_text}
            onChange={(e) => onChange({ ...content, cta_text: e.target.value })}
            className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827]"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[#374151]">Schedule Note</span>
          <input
            type="text"
            value={content.schedule_note}
            onChange={(e) =>
              onChange({ ...content, schedule_note: e.target.value })
            }
            className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827]"
          />
        </label>
      </div>
    </div>
  );
}

function RegistrationFormEditor({
  content,
  onChange,
}: {
  content: RegistrationFormContent;
  onChange: (next: RegistrationFormContent) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[#374151]">Form Headline</span>
          <input
            type="text"
            value={content.headline}
            onChange={(e) => onChange({ ...content, headline: e.target.value })}
            className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827]"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[#374151]">Contact Email</span>
          <input
            type="email"
            value={content.contact_email}
            onChange={(e) =>
              onChange({ ...content, contact_email: e.target.value })
            }
            className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm font-mono text-[#111827]"
          />
        </label>
      </div>

      <label className="block space-y-1.5">
        <span className="text-xs font-medium text-[#374151]">Subheadline</span>
        <input
          type="text"
          value={content.subheadline}
          onChange={(e) => onChange({ ...content, subheadline: e.target.value })}
          className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827]"
        />
      </label>

      <label className="block space-y-1.5">
        <span className="text-xs font-medium text-[#374151]">
          Form Fields (one per line)
        </span>
        <textarea
          rows={5}
          value={(content.fields ?? []).join('\n')}
          onChange={(e) =>
            onChange({
              ...content,
              fields: e.target.value
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean),
            })
          }
          className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827]"
        />
      </label>

      <label className="block space-y-1.5 max-w-xs">
        <span className="text-xs font-medium text-[#374151]">Submit Button Label</span>
        <input
          type="text"
          value={content.submit_label}
          onChange={(e) =>
            onChange({ ...content, submit_label: e.target.value })
          }
          className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827]"
        />
      </label>

      <div className="pt-4 border-t border-[#E2E6EC] space-y-3">
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={content.email_consent}
            onChange={(e) =>
              onChange({ ...content, email_consent: e.target.checked })
            }
            className="mt-1 h-4 w-4 rounded border-[#D1D5DB] accent-[#1D3557]"
          />
          <div>
            <div className="text-sm font-medium text-[#111827]">
              Include required email consent field (email_consent: {String(content.email_consent)})
            </div>
            <div className="text-xs text-[#6B7280]">
              Server-side compliance blocks approval if email_consent is false.
            </div>
          </div>
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[#374151]">Consent Statement</span>
          <textarea
            rows={2}
            value={content.consent_text}
            onChange={(e) =>
              onChange({ ...content, consent_text: e.target.value })
            }
            className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827]"
          />
        </label>
      </div>
    </div>
  );
}
