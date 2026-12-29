export type UserRole = 'marketing' | 'admissions';

export type ChannelKey =
  | 'Meta'
  | 'LinkedIn'
  | 'Google Search'
  | 'Retargeting'
  | 'Email';

export type AssetType = 'ad_copy' | 'landing_page' | 'registration_form';
export type AssetStatus = 'draft' | 'approved';
export type BriefStatus = 'draft' | 'plan_approved' | 'launched';

export interface Brief {
  id: number;
  event_type: string;
  program: string;
  title: string;
  event_datetime: string;
  audience: string;
  registration_goal: number;
  paid_budget: number;
  status: BriefStatus;
  launched_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface BriefSummary extends Brief {
  recommendation_count: number;
  selected_channel_count: number;
  asset_count: number;
  approved_asset_count: number;
}

export interface Recommendation {
  id: number;
  brief_id: number;
  channel: ChannelKey;
  audience: string;
  reason: string;
  budget: number;
  cpr: number;
  estimated_registrations: number;
  selected: boolean;
}

export interface AdCopyContent {
  headline: string;
  description: string;
  body: string;
  cta_text: string;
}

export interface LandingPageContent {
  headline: string;
  subheadline: string;
  body: string;
  highlights: string[];
  cta_text: string;
  schedule_note: string;
  contact_email: string;
}

export interface RegistrationFormContent {
  headline: string;
  subheadline: string;
  submit_label: string;
  fields: string[];
  email_consent: boolean;
  consent_text: string;
  contact_email: string;
}

export type AssetContent =
  | AdCopyContent
  | LandingPageContent
  | RegistrationFormContent;

export interface ValidationIssue {
  code: string;
  field: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
}

export interface Asset {
  id: number;
  brief_id: number;
  asset_type: AssetType;
  channel: ChannelKey | null;
  title: string;
  content: AssetContent;
  status: AssetStatus;
  generator_source: 'template' | 'gemini';
  updated_at: string;
  approved_at: string | null;
  approved_by: string | null;
  validation: ValidationResult;
}

export interface AuditLogEntry {
  id: number;
  timestamp: string;
  user_name: string;
  user_role: string;
  action: string;
  brief_id: number | null;
  details: string;
}

export interface LaunchCheck {
  ready: boolean;
  total_assets: number;
  approved_assets: number;
  blockers: string[];
}

export interface BriefDetail {
  brief: Brief;
  recommendations: Recommendation[];
  assets: Asset[];
  launch_check: LaunchCheck;
  audit_logs: AuditLogEntry[];
}

export interface AppMeta {
  institution: string;
  generator_mode: 'gemini' | 'template';
  model: string;
  user_name: string;
  user_role: UserRole;
}

export interface CreateBriefInput {
  event_type: string;
  program: string;
  title: string;
  event_datetime: string;
  audience: string;
  registration_goal: number;
  paid_budget: number;
}

export interface GeneratedRecommendationDraft {
  channel: ChannelKey;
  audience: string;
  reason: string;
  budget: number;
  cpr: number;
  estimated_registrations: number;
  selected: boolean;
}
