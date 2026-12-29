import type {
  AdCopyContent,
  Asset,
  Brief,
  LaunchCheck,
  RegistrationFormContent,
  ValidationIssue,
  ValidationResult,
} from '../shared/types.js';

export const GOOGLE_HEADLINE_MAX = 30;
export const GOOGLE_DESCRIPTION_MAX = 90;

const GUARANTEE_CHECKS: Array<{ regex: RegExp; label: string }> = [
  {
    regex:
      /\bguarantee(?:d|s|ing)?\b[\s\S]{0,30}\b(admission|admissions|acceptance|admit|admitted|enrollment|enroll|seat|spot|job|jobs|employment|placement|career|hire|hired|offer|salary)\b/i,
    label: 'guaranteed admission or job outcome',
  },
  {
    regex:
      /\b(admission|admissions|acceptance|job|jobs|employment|placement|career|salary|hire)\b[\s\S]{0,24}\bguarantee(?:d|s)?\b/i,
    label: 'guaranteed admission or job outcome',
  },
  {
    regex:
      /\b100%\s*(admission|admissions|acceptance|job|jobs|employment|placement|career|hire)\b/i,
    label: '100% admission or job outcome claim',
  },
  {
    regex:
      /\bassured\s+(admission|acceptance|enrollment|seat|job|employment|placement)\b/i,
    label: 'assured admission or job outcome claim',
  },
  {
    regex:
      /\bpromise(?:d|s)?\b[\s\S]{0,24}\b(admission|acceptance|job|employment|placement|hire)\b/i,
    label: 'promised admission or job outcome claim',
  },
];

function collectTextFields(
  value: unknown,
  prefix = ''
): Array<{ field: string; text: string }> {
  if (typeof value === 'string') {
    return [{ field: prefix || 'content', text: value }];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, idx) =>
      collectTextFields(item, `${prefix}[${idx}]`)
    );
  }
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) =>
      collectTextFields(v, prefix ? `${prefix}.${k}` : k)
    );
  }
  return [];
}

export function validateAssetContent(
  assetType: Asset['asset_type'],
  channel: Asset['channel'],
  content: Asset['content']
): ValidationResult {
  const errors: ValidationIssue[] = [];

  if (assetType === 'ad_copy' && channel === 'Google Search') {
    const ad = content as AdCopyContent;
    const headline = (ad.headline ?? '').trim();
    const description = (ad.description ?? '').trim();

    if (!headline) {
      errors.push({
        code: 'google_headline_required',
        field: 'headline',
        message: 'Google Search headline is required.',
      });
    } else if (headline.length > GOOGLE_HEADLINE_MAX) {
      errors.push({
        code: 'google_headline_too_long',
        field: 'headline',
        message: `Google Search headline must be ${GOOGLE_HEADLINE_MAX} characters or fewer (currently ${headline.length}).`,
      });
    }

    if (!description) {
      errors.push({
        code: 'google_description_required',
        field: 'description',
        message: 'Google Search description is required.',
      });
    } else if (description.length > GOOGLE_DESCRIPTION_MAX) {
      errors.push({
        code: 'google_description_too_long',
        field: 'description',
        message: `Google Search description must be ${GOOGLE_DESCRIPTION_MAX} characters or fewer (currently ${description.length}).`,
      });
    }
  }

  if (assetType === 'registration_form') {
    const form = content as RegistrationFormContent;
    if (form.email_consent !== true) {
      errors.push({
        code: 'missing_email_consent',
        field: 'email_consent',
        message:
          'Registration form must include email_consent: true before approval.',
      });
    }
  }

  const fields = collectTextFields(content);
  const flaggedFields = new Set<string>();
  for (const { field, text } of fields) {
    for (const check of GUARANTEE_CHECKS) {
      if (check.regex.test(text) && !flaggedFields.has(field)) {
        flaggedFields.add(field);
        errors.push({
          code: 'prohibited_guarantee_claim',
          field,
          message: `Compliance block in "${field}": remove language promising a ${check.label}.`,
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function evaluateLaunchGate(brief: Brief, assets: Asset[]): LaunchCheck {
  const blockers: string[] = [];

  if (brief.status === 'draft') {
    blockers.push('Approve the channel recommendation plan before launching.');
  }

  if (assets.length === 0) {
    blockers.push('Generate and approve campaign draft assets before launching.');
  }

  const unapproved = assets.filter((a) => a.status !== 'approved');
  if (unapproved.length > 0) {
    blockers.push(
      `${unapproved.length} asset${unapproved.length === 1 ? '' : 's'} still pending approval: ${unapproved
        .map((a) => a.title)
        .join(', ')}.`
    );
  }

  const invalid = assets.filter((a) => !a.validation.valid);
  if (invalid.length > 0) {
    blockers.push(
      `${invalid.length} asset${invalid.length === 1 ? '' : 's'} failed validation checks: ${invalid
        .map((a) => a.title)
        .join(', ')}.`
    );
  }

  const approvedCount = assets.filter((a) => a.status === 'approved').length;

  return {
    ready: blockers.length === 0,
    total_assets: assets.length,
    approved_assets: approvedCount,
    blockers,
  };
}
