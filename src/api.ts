import type {
  AppMeta,
  Asset,
  AssetContent,
  AuditLogEntry,
  BriefDetail,
  BriefSummary,
  CreateBriefInput,
  UserRole,
  ValidationIssue,
} from '../shared/types';

export interface ActiveSession {
  userName: string;
  userRole: UserRole;
}

export class ApiError extends Error {
  status: number;
  errors?: ValidationIssue[];
  blockers?: string[];

  constructor(
    message: string,
    status: number,
    options?: { errors?: ValidationIssue[]; blockers?: string[] }
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = options?.errors;
    this.blockers = options?.blockers;
  }
}

async function request<T>(
  path: string,
  session: ActiveSession,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-User-Role', session.userRole);
  headers.set('X-User-Name', session.userName);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...init,
    headers,
  });

  const payload = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new ApiError(
      payload.error || `Request failed (${res.status})`,
      res.status,
      {
        errors: payload.errors,
        blockers: payload.blockers,
      }
    );
  }

  return payload as T;
}

export const api = {
  getMeta(session: ActiveSession) {
    return request<AppMeta>('/api/meta', session);
  },

  listBriefs(session: ActiveSession) {
    return request<{ briefs: BriefSummary[] }>('/api/briefs', session);
  },

  getBrief(session: ActiveSession, briefId: number) {
    return request<BriefDetail>(`/api/briefs/${briefId}`, session);
  },

  createBrief(session: ActiveSession, input: CreateBriefInput) {
    return request<BriefDetail>('/api/briefs', session, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateBrief(session: ActiveSession, briefId: number, input: CreateBriefInput) {
    return request<BriefDetail>(`/api/briefs/${briefId}`, session, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },

  generateRecommendations(session: ActiveSession, briefId: number) {
    return request<BriefDetail>(
      `/api/briefs/${briefId}/recommendations/generate`,
      session,
      { method: 'POST' }
    );
  },

  updateRecommendations(
    session: ActiveSession,
    briefId: number,
    items: Array<{ id: number; selected: boolean; budget: number }>
  ) {
    return request<BriefDetail>(
      `/api/briefs/${briefId}/recommendations`,
      session,
      {
        method: 'PUT',
        body: JSON.stringify({ items }),
      }
    );
  },

  approvePlan(session: ActiveSession, briefId: number) {
    return request<BriefDetail>(
      `/api/briefs/${briefId}/recommendations/approve`,
      session,
      { method: 'POST' }
    );
  },

  generateDrafts(session: ActiveSession, briefId: number) {
    return request<BriefDetail>(
      `/api/briefs/${briefId}/drafts/generate`,
      session,
      { method: 'POST' }
    );
  },

  updateAsset(session: ActiveSession, assetId: number, content: AssetContent) {
    return request<{ asset: Asset }>(`/api/assets/${assetId}`, session, {
      method: 'PUT',
      body: JSON.stringify({ content }),
    });
  },

  regenerateAsset(session: ActiveSession, assetId: number, variant: number) {
    return request<{ asset: Asset }>(
      `/api/assets/${assetId}/regenerate`,
      session,
      {
        method: 'POST',
        body: JSON.stringify({ variant }),
      }
    );
  },

  approveAsset(session: ActiveSession, assetId: number) {
    return request<{ asset: Asset }>(
      `/api/assets/${assetId}/approve`,
      session,
      { method: 'POST' }
    );
  },

  launchBrief(session: ActiveSession, briefId: number) {
    return request<BriefDetail>(`/api/briefs/${briefId}/launch`, session, {
      method: 'POST',
    });
  },

  getAuditLogs(
    session: ActiveSession,
    params?: { briefId?: number; action?: string; q?: string }
  ) {
    const qs = new URLSearchParams();
    if (params?.briefId) qs.set('brief_id', String(params.briefId));
    if (params?.action && params.action !== 'all') qs.set('action', params.action);
    if (params?.q && params.q.trim()) qs.set('q', params.q.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ audit_logs: AuditLogEntry[] }>(
      `/api/audit-logs${suffix}`,
      session
    );
  },
};
