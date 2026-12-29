import React, { useCallback, useEffect, useState } from 'react';
import { Menu, Plus, ShieldAlert, X } from 'lucide-react';
import type {
  AppMeta,
  AssetContent,
  AuditLogEntry,
  BriefDetail,
  BriefSummary,
  CreateBriefInput,
} from '../shared/types';
import { api, ApiError, type ActiveSession } from './api';
import { BriefView } from './components/BriefView';
import { RecommendationsView } from './components/RecommendationsView';
import { DraftsView } from './components/DraftsView';
import { LaunchView } from './components/LaunchView';
import { AuditLogView } from './components/AuditLogView';

type TabKey = 'brief' | 'recommendations' | 'drafts' | 'launch' | 'audit';

const USERS: ActiveSession[] = [
  { userName: 'maya.chen@example.edu', userRole: 'marketing' },
  { userName: 'david.kim@example.edu', userRole: 'admissions' },
];

const NAV_TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'brief', label: 'Brief' },
  { key: 'recommendations', label: 'Recommendations' },
  { key: 'drafts', label: 'Drafts' },
  { key: 'launch', label: 'Launch' },
  { key: 'audit', label: 'Audit Log' },
];

export function App() {
  const [session, setSession] = useState<ActiveSession>(USERS[0]);
  const [tab, setTab] = useState<TabKey>('brief');
  const [meta, setMeta] = useState<AppMeta | null>(null);
  const [briefs, setBriefs] = useState<BriefSummary[]>([]);
  const [activeBriefId, setActiveBriefId] = useState<number | null>(null);
  const [detail, setDetail] = useState<BriefDetail | null>(null);
  const [selectedAssetId, setSelectedAssetId] = useState<number | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [auditScope, setAuditScope] = useState<'current' | 'all'>('current');
  const [globalLogs, setGlobalLogs] = useState<AuditLogEntry[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [forbiddenMessage, setForbiddenMessage] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const showToast = useCallback((text: string, kind: 'ok' | 'error' = 'ok') => {
    setToast({ text, kind });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  }, []);

  const loadWorkspace = useCallback(
    async (sess: ActiveSession, preferredBriefId?: number | null) => {
      setLoading(true);
      setForbiddenMessage(null);
      try {
        const [metaRes, briefsRes] = await Promise.all([
          api.getMeta(sess),
          api.listBriefs(sess),
        ]);
        setMeta(metaRes);
        setBriefs(briefsRes.briefs);

        const targetId =
          preferredBriefId &&
          briefsRes.briefs.some((b) => b.id === preferredBriefId)
            ? preferredBriefId
            : briefsRes.briefs[0]?.id ?? null;

        setActiveBriefId(targetId);
        if (targetId) {
          const detailRes = await api.getBrief(sess, targetId);
          setDetail(detailRes);
          setSelectedAssetId(detailRes.assets[0]?.id ?? null);
          setIsCreating(false);
        } else {
          setDetail(null);
          setSelectedAssetId(null);
          setIsCreating(true);
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 403) {
          setForbiddenMessage(err.message);
          setBriefs([]);
          setDetail(null);
        } else {
          showToast(
            err instanceof Error ? err.message : 'Unable to load workspace.',
            'error'
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    loadWorkspace(session, activeBriefId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.userRole, session.userName]);

  const refreshDetail = useCallback(
    async (briefId: number) => {
      const [detailRes, briefsRes] = await Promise.all([
        api.getBrief(session, briefId),
        api.listBriefs(session),
      ]);
      setDetail(detailRes);
      setBriefs(briefsRes.briefs);
      if (auditScope === 'all') {
        const allRes = await api.getAuditLogs(session);
        setGlobalLogs(allRes.audit_logs);
      }
    },
    [session, auditScope]
  );

  useEffect(() => {
    if (tab === 'audit' && auditScope === 'all' && !forbiddenMessage) {
      api
        .getAuditLogs(session)
        .then((res) => setGlobalLogs(res.audit_logs))
        .catch(() => {});
    }
  }, [tab, auditScope, session, forbiddenMessage]);

  const handleSelectBrief = async (briefId: number) => {
    setSidebarOpen(false);
    setIsCreating(false);
    setActiveBriefId(briefId);
    setBusy(true);
    try {
      const detailRes = await api.getBrief(session, briefId);
      setDetail(detailRes);
      setSelectedAssetId(detailRes.assets[0]?.id ?? null);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to load brief.',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleNewCampaign = () => {
    setSidebarOpen(false);
    setIsCreating(true);
    setTab('brief');
  };

  const handleSaveBrief = async (
    input: CreateBriefInput,
    generateAfter: boolean
  ) => {
    setBusy(true);
    try {
      let saved: BriefDetail;
      if (isCreating || !detail) {
        saved = await api.createBrief(session, input);
        setIsCreating(false);
        setActiveBriefId(saved.brief.id);
      } else {
        saved = await api.updateBrief(session, detail.brief.id, input);
      }

      if (generateAfter) {
        saved = await api.generateRecommendations(session, saved.brief.id);
        setTab('recommendations');
        showToast('Brief saved and 5 channel recommendations generated.');
      } else {
        showToast('Campaign brief saved.');
      }

      setDetail(saved);
      const list = await api.listBriefs(session);
      setBriefs(list.briefs);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setForbiddenMessage(err.message);
      }
      throw err;
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateRecommendations = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      const updated = await api.generateRecommendations(session, detail.brief.id);
      setDetail(updated);
      const list = await api.listBriefs(session);
      setBriefs(list.briefs);
      showToast('Generated 5 channel recommendations.');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to generate recommendations.',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMix = async (
    items: Array<{ id: number; selected: boolean; budget: number }>
  ) => {
    if (!detail) return;
    setBusy(true);
    try {
      const updated = await api.updateRecommendations(
        session,
        detail.brief.id,
        items
      );
      setDetail(updated);
      showToast('Channel selection and budgets saved.');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to save budgets.',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleApproveAndGenerateDrafts = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      await api.approvePlan(session, detail.brief.id);
      const drafted = await api.generateDrafts(session, detail.brief.id);
      setDetail(drafted);
      setSelectedAssetId(drafted.assets[0]?.id ?? null);
      const list = await api.listBriefs(session);
      setBriefs(list.briefs);
      setTab('drafts');
      showToast('Plan approved and campaign drafts generated.');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to approve plan.',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateDrafts = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      const drafted = await api.generateDrafts(session, detail.brief.id);
      setDetail(drafted);
      setSelectedAssetId(drafted.assets[0]?.id ?? null);
      const list = await api.listBriefs(session);
      setBriefs(list.briefs);
      showToast('Regenerated all campaign drafts.');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to generate drafts.',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAsset = async (assetId: number, content: AssetContent) => {
    if (!detail) return;
    setBusy(true);
    try {
      await api.updateAsset(session, assetId, content);
      await refreshDetail(detail.brief.id);
      showToast('Draft changes saved.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerateAsset = async (assetId: number, variant: number) => {
    if (!detail) return;
    setBusy(true);
    try {
      await api.regenerateAsset(session, assetId, variant);
      await refreshDetail(detail.brief.id);
      showToast('Draft regenerated.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveAsset = async (assetId: number) => {
    if (!detail) return;
    setBusy(true);
    try {
      await api.approveAsset(session, assetId);
      await refreshDetail(detail.brief.id);
      showToast('Asset passed compliance checks and was approved.');
    } catch (err) {
      // Refresh detail so the blocked audit log entry appears immediately.
      await refreshDetail(detail.brief.id).catch(() => {});
      throw err;
    } finally {
      setBusy(false);
    }
  };

  const handleLaunch = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      const updated = await api.launchBrief(session, detail.brief.id);
      setDetail(updated);
      const list = await api.listBriefs(session);
      setBriefs(list.briefs);
      showToast('Simulated launch completed.');
    } catch (err) {
      await refreshDetail(detail.brief.id).catch(() => {});
      throw err;
    } finally {
      setBusy(false);
    }
  };

  const handleReviewAsset = (assetId: number) => {
    setSelectedAssetId(assetId);
    setTab('drafts');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8FA] text-[#111827]">
      {/* Top Bar Contract: exactly 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 h-14 bg-white border-b border-[#E2E6EC] px-4 lg:px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label="Toggle campaigns sidebar"
            className="lg:hidden p-1.5 rounded-md text-[#4B5563] hover:bg-[#F3F4F6]"
          >
            {sidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <a
            href="#brief"
            onClick={(e) => {
              e.preventDefault();
              setTab('brief');
            }}
            className="font-display text-base font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0"
          >
            Connected University
          </a>
        </div>

        {/* Zone 2: 5 concise single-line nav links */}
        <nav
          aria-label="Campaign workflow"
          className="hidden md:flex items-center gap-6 h-full text-sm font-medium"
        >
          {NAV_TABS.map((item) => {
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`h-full inline-flex items-center border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#1D3557] text-[#111827]'
                    : 'border-transparent text-[#6B7280] hover:text-[#111827]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={handleNewCampaign}
            disabled={session.userRole !== 'marketing'}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1D3557] rounded-md hover:bg-[#152842] disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Campaign
          </button>
        </div>
      </header>

      {/* Mobile workflow bar */}
      <nav
        aria-label="Campaign workflow mobile"
        className="md:hidden flex items-center gap-1 overflow-x-auto bg-white border-b border-[#E2E6EC] px-3 py-1.5"
      >
        {NAV_TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
              tab === item.key
                ? 'bg-[#1D3557] text-white'
                : 'text-[#4B5563] hover:bg-[#F3F4F6]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <div className="flex-1 flex relative">
        {/* Sidebar */}
        <aside
          className={`${
            sidebarOpen ? 'fixed inset-y-14 left-0 z-20 flex' : 'hidden'
          } lg:flex lg:static w-64 shrink-0 flex-col bg-white border-r border-[#E2E6EC]`}
        >
          <div className="p-4 border-b border-[#E2E6EC]">
            <div className="text-xs font-semibold text-[#111827]">
              EDMO 360 Campaign Planner
            </div>
            <div className="mt-0.5 text-xs text-[#6B7280]">
              {meta
                ? meta.generator_mode === 'gemini'
                  ? `Generator: ${meta.model}`
                  : 'Generator: Offline template'
                : 'Connected University'}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-1">
            <div className="px-2 py-1.5 text-xs font-medium text-[#6B7280]">
              Campaigns
            </div>
            {forbiddenMessage ? (
              <div className="px-2 py-3 text-xs text-[#991B1B]">
                Access restricted for admissions role.
              </div>
            ) : briefs.length === 0 && !loading ? (
              <div className="px-2 py-3 text-xs text-[#6B7280]">
                No campaigns created yet.
              </div>
            ) : (
              briefs.map((b) => {
                const selected = !isCreating && activeBriefId === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => handleSelectBrief(b.id)}
                    className={`w-full text-left px-3 py-2.5 rounded-md transition-colors ${
                      selected
                        ? 'bg-[#F1F5F9] text-[#111827]'
                        : 'text-[#374151] hover:bg-[#F9FAFB]'
                    }`}
                  >
                    <div className="text-xs font-medium truncate">{b.title}</div>
                    <div className="mt-0.5 text-[11px] text-[#6B7280] font-mono tabular-nums flex items-center gap-1.5">
                      <span>{b.status === 'launched' ? 'Launched' : b.status === 'plan_approved' ? 'Approved plan' : 'Draft'}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {b.approved_asset_count}/{b.asset_count} assets
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Active session role switcher */}
          <div className="p-4 border-t border-[#E2E6EC] space-y-2.5 bg-[#FAFAFB]">
            <div className="text-xs font-medium text-[#374151]">
              Active Role Header
            </div>
            <div className="space-y-1.5">
              {USERS.map((u) => {
                const active = session.userRole === u.userRole;
                return (
                  <button
                    key={u.userRole}
                    type="button"
                    onClick={() => setSession(u)}
                    className={`w-full text-left px-3 py-2 rounded-md border text-xs transition-colors ${
                      active
                        ? 'border-[#1D3557] bg-white text-[#111827]'
                        : 'border-[#E2E6EC] bg-transparent text-[#4B5563] hover:bg-white'
                    }`}
                  >
                    <div className="font-medium capitalize">{u.userRole}</div>
                    <div className="font-mono text-[11px] text-[#6B7280] truncate">
                      {u.userName}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Main Viewport */}
        <main className="flex-1 min-w-0 p-5 sm:p-8 lg:p-10">
          <div className="max-w-[1120px] mx-auto space-y-6">
            {toast && (
              <div
                role="status"
                className={`rounded-md px-4 py-2.5 text-sm border ${
                  toast.kind === 'error'
                    ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                    : 'bg-white border-[#E2E6EC] text-[#111827]'
                }`}
              >
                {toast.text}
              </div>
            )}

            {forbiddenMessage ? (
              <div className="bg-white border border-[#FECACA] rounded-lg p-8 max-w-xl mx-auto text-center space-y-4">
                <ShieldAlert className="w-8 h-8 text-[#B91C1C] mx-auto" />
                <h1 className="text-xl font-semibold text-[#111827]">
                  403 Forbidden
                </h1>
                <p className="text-sm text-[#4B5563]">{forbiddenMessage}</p>
                <p className="text-xs text-[#6B7280] font-mono">
                  Sent headers: X-User-Role: {session.userRole} · X-User-Name: {session.userName}
                </p>
                <button
                  type="button"
                  onClick={() => setSession(USERS[0])}
                  className="px-4 py-2 text-sm font-medium text-white bg-[#1D3557] rounded-md hover:bg-[#152842]"
                >
                  Switch to marketing role
                </button>
              </div>
            ) : loading ? (
              <div className="space-y-4">
                <div className="h-8 w-64 bg-[#E5E7EB] rounded animate-pulse" />
                <div className="h-4 w-96 bg-[#EEF2F6] rounded animate-pulse" />
                <div className="h-64 w-full bg-white border border-[#E2E6EC] rounded-lg animate-pulse" />
              </div>
            ) : tab === 'brief' || isCreating || !detail ? (
              <BriefView
                brief={detail?.brief ?? null}
                isCreating={isCreating || !detail}
                busy={busy}
                onSave={handleSaveBrief}
                onCancelCreate={() => setIsCreating(false)}
                onGoToRecommendations={() => setTab('recommendations')}
              />
            ) : tab === 'recommendations' ? (
              <RecommendationsView
                brief={detail.brief}
                recommendations={detail.recommendations}
                busy={busy}
                onGenerate={handleGenerateRecommendations}
                onSaveMix={handleSaveMix}
                onApproveAndGenerateDrafts={handleApproveAndGenerateDrafts}
              />
            ) : tab === 'drafts' ? (
              <DraftsView
                brief={detail.brief}
                assets={detail.assets}
                selectedAssetId={selectedAssetId}
                onSelectAsset={setSelectedAssetId}
                busy={busy}
                onGenerateDrafts={handleGenerateDrafts}
                onSaveAsset={handleSaveAsset}
                onRegenerateAsset={handleRegenerateAsset}
                onApproveAsset={handleApproveAsset}
                onGoToLaunch={() => setTab('launch')}
                onGoToRecommendations={() => setTab('recommendations')}
              />
            ) : tab === 'launch' ? (
              <LaunchView
                brief={detail.brief}
                assets={detail.assets}
                launchCheck={detail.launch_check}
                busy={busy}
                onLaunch={handleLaunch}
                onReviewAsset={handleReviewAsset}
              />
            ) : (
              <AuditLogView
                logs={auditScope === 'all' ? globalLogs : detail.audit_logs}
                briefTitle={detail.brief.title}
                scope={auditScope}
                onScopeChange={setAuditScope}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

export default App;
