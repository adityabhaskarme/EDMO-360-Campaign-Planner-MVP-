import { GoogleGenAI } from '@google/genai';
import type {
  AdCopyContent,
  Brief,
  ChannelKey,
  GeneratedRecommendationDraft,
  LandingPageContent,
  RegistrationFormContent,
} from '../shared/types.js';
import {
  GOOGLE_DESCRIPTION_MAX,
  GOOGLE_HEADLINE_MAX,
} from './validation.js';

export const ALL_CHANNELS: ChannelKey[] = [
  'Meta',
  'LinkedIn',
  'Google Search',
  'Retargeting',
  'Email',
];

export const DEFAULT_GEMINI_MODEL =
  process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';

export interface TextGenerator {
  readonly mode: 'gemini' | 'template';
  readonly model: string;
  generateRecommendations(brief: Brief): Promise<GeneratedRecommendationDraft[]>;
  generateAdCopy(
    brief: Brief,
    channel: ChannelKey,
    variantSeed?: number
  ): Promise<AdCopyContent>;
  generateLandingPage(
    brief: Brief,
    variantSeed?: number
  ): Promise<LandingPageContent>;
  generateRegistrationForm(
    brief: Brief,
    variantSeed?: number
  ): Promise<RegistrationFormContent>;
}

function clampText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen).trim();
  const lastSpace = sliced.lastIndexOf(' ');
  return lastSpace > maxLen * 0.6 ? sliced.slice(0, lastSpace).trim() : sliced;
}

export function calcEstimatedRegistrations(
  channel: ChannelKey,
  budget: number,
  cpr: number,
  goal: number
): number {
  if (channel === 'Email') {
    const ownedBase = Math.max(12, Math.round(goal * 0.22));
    return budget > 0 ? ownedBase + Math.round(budget / Math.max(cpr, 1)) : ownedBase;
  }
  if (budget <= 0 || cpr <= 0) return 0;
  return Math.round(budget / cpr);
}

function slugEmail(program: string): string {
  const slug = program
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 18);
  return `${slug || 'admissions'}@example.edu`;
}

export class TemplateGenerator implements TextGenerator {
  readonly mode = 'template' as const;
  readonly model = 'template-offline';

  async generateRecommendations(
    brief: Brief
  ): Promise<GeneratedRecommendationDraft[]> {
    const total = Math.max(0, Math.round(brief.paid_budget));
    const specs: Array<{
      channel: ChannelKey;
      share: number;
      cpr: number;
      selected: boolean;
      audience: string;
      reason: string;
    }> = [
      {
        channel: 'Meta',
        share: 0.3,
        cpr: 55,
        selected: true,
        audience: `${brief.audience} with higher-ed and career-advancement interests`,
        reason: `Broad discovery across prospective learners exploring ${brief.program} programs in short-form feeds.`,
      },
      {
        channel: 'LinkedIn',
        share: 0.25,
        cpr: 95,
        selected: true,
        audience: `Mid-career professionals and recent graduates matching ${brief.audience}`,
        reason: `High-intent professional targeting tailored to ${brief.program} credentials and faculty-led events.`,
      },
      {
        channel: 'Google Search',
        share: 0.28,
        cpr: 70,
        selected: true,
        audience: `Active searchers querying "${brief.program}" and "${brief.event_type}"`,
        reason: `Captures demand from prospective students already comparing degree formats and upcoming sessions.`,
      },
      {
        channel: 'Retargeting',
        share: 0.17,
        cpr: 38,
        selected: false,
        audience: `Recent Connected University program page visitors and incomplete inquiries`,
        reason: `Re-engages warm prospects who previously viewed ${brief.program} curriculum or tuition pages.`,
      },
      {
        channel: 'Email',
        share: 0,
        cpr: 8,
        selected: true,
        audience: `Opted-in Connected University inquiry list (@example.edu CRM segment)`,
        reason: `Lowest-cost direct reminder sequence to existing opted-in prospects ahead of the live event.`,
      },
    ];

    return specs.map((spec) => {
      const budget =
        spec.channel === 'Email'
          ? 0
          : Math.round((total * spec.share) / 50) * 50;
      return {
        channel: spec.channel,
        audience: spec.audience,
        reason: spec.reason,
        budget,
        cpr: spec.cpr,
        estimated_registrations: calcEstimatedRegistrations(
          spec.channel,
          budget,
          spec.cpr,
          brief.registration_goal
        ),
        selected: spec.selected,
      };
    });
  }

  async generateAdCopy(
    brief: Brief,
    channel: ChannelKey,
    variantSeed = 0
  ): Promise<AdCopyContent> {
    const idx = Math.abs(variantSeed) % 3;
    const shortProg = brief.program
      .replace(/Master of Science in /i, 'M.S. ')
      .replace(/Bachelor of Science in /i, 'B.S. ');

    if (channel === 'Google Search') {
      const headlines = [
        clampText(`${shortProg} Open House`, GOOGLE_HEADLINE_MAX),
        clampText(`Explore ${shortProg} Live`, GOOGLE_HEADLINE_MAX),
        clampText(`Join ${shortProg} Session`, GOOGLE_HEADLINE_MAX),
      ];
      const descriptions = [
        clampText(
          `Meet Connected University faculty for ${shortProg}. Register for ${brief.event_datetime}.`,
          GOOGLE_DESCRIPTION_MAX
        ),
        clampText(
          `Preview curriculum, schedules, and admissions Q&A for ${shortProg}. Reserve your seat.`,
          GOOGLE_DESCRIPTION_MAX
        ),
        clampText(
          `Connect live with advisors and current students in ${shortProg}. RSVP online today.`,
          GOOGLE_DESCRIPTION_MAX
        ),
      ];
      return {
        headline: headlines[idx],
        description: descriptions[idx],
        body: `Search preview for Connected University — ${brief.title}. Event date: ${brief.event_datetime}.`,
        cta_text: 'Register Now',
      };
    }

    if (channel === 'Email') {
      const subjects = [
        `You're invited: ${brief.title}`,
        `Save your seat for Connected University's ${brief.event_type}`,
        `Live Q&A with ${brief.program} faculty — ${brief.event_datetime}`,
      ];
      return {
        headline: subjects[idx],
        description: `Direct invitation to opted-in ${brief.audience.toLowerCase()} from ${slugEmail(brief.program)}.`,
        body: `Hello,\n\nJoin Connected University on ${brief.event_datetime} for ${brief.title}. During this interactive ${brief.event_type.toLowerCase()}, ${brief.program} faculty and admissions advisors will walk through coursework, application timelines, and student support resources.\n\nQuestions before the session? Reply to ${slugEmail(brief.program)}.\n\nWe look forward to seeing you there.\nConnected University Events Team`,
        cta_text: 'Reserve Your Seat',
      };
    }

    if (channel === 'LinkedIn') {
      const headlines = [
        `Advance your knowledge in ${shortProg}`,
        `Inside Connected University's ${shortProg}`,
        `Meet our ${shortProg} faculty live`,
      ];
      return {
        headline: headlines[idx],
        description: `Designed for ${brief.audience.toLowerCase()} evaluating flexible ${brief.program} study.`,
        body: `Considering your next academic step? Join Connected University for ${brief.title} on ${brief.event_datetime}. Explore real curriculum projects, speak directly with faculty, and get clear answers on admissions requirements.`,
        cta_text: 'Register on Campus Site',
      };
    }

    if (channel === 'Retargeting') {
      const headlines = [
        `Still exploring ${shortProg}?`,
        `Your invitation to ${brief.event_type}`,
        `Return for live ${shortProg} Q&A`,
      ];
      return {
        headline: headlines[idx],
        description: `Follow-up reminder for prospective students who viewed ${brief.program}.`,
        body: `You recently explored ${brief.program} at Connected University. Attend ${brief.title} on ${brief.event_datetime} to hear directly from program advisors and plan your application timeline.`,
        cta_text: 'Complete Your RSVP',
      };
    }

    // Meta default
    const headlines = [
      `Join ${brief.title}`,
      `Discover ${shortProg} at Connected U`,
      `Live ${brief.event_type}: ${shortProg}`,
    ];
    return {
      headline: headlines[idx],
      description: `Interactive session on ${brief.event_datetime} for ${brief.audience.toLowerCase()}.`,
      body: `Get an inside look at Connected University's ${brief.program} program during ${brief.title}. Meet faculty, explore flexible learning pathways, and bring your questions to the live Q&A on ${brief.event_datetime}.`,
      cta_text: 'RSVP Free',
    };
  }

  async generateLandingPage(
    brief: Brief,
    variantSeed = 0
  ): Promise<LandingPageContent> {
    const idx = Math.abs(variantSeed) % 2;
    const contactEmail = slugEmail(brief.program);
    return {
      headline:
        idx === 0
          ? brief.title
          : `${brief.program}: ${brief.event_type}`,
      subheadline: `Hosted live by Connected University on ${brief.event_datetime}`,
      body: `Designed specifically for ${brief.audience.toLowerCase()}, this session gives prospective students a clear, candid overview of Connected University's ${brief.program} curriculum, faculty mentorship model, tuition options, and application steps. Attendees will have dedicated time to ask admissions advisors questions live.`,
      highlights: [
        `Overview of ${brief.program} coursework and capstone expectations`,
        `Live Q&A with faculty leads and enrollment advisors`,
        `Step-by-step review of application requirements and deadlines`,
        `Financial aid, scholarship, and scheduling guidance`,
      ],
      cta_text: 'Save My Seat',
      schedule_note: `60-minute live session · ${brief.event_datetime} · Recording sent to registered attendees`,
      contact_email: contactEmail,
    };
  }

  async generateRegistrationForm(
    brief: Brief,
    variantSeed = 0
  ): Promise<RegistrationFormContent> {
    const idx = Math.abs(variantSeed) % 2;
    return {
      headline:
        idx === 0
          ? `Register for ${brief.title}`
          : `Reserve Your Spot: ${brief.program}`,
      subheadline: `Complete the short form below to receive your session confirmation and calendar invite.`,
      submit_label: 'Confirm Registration',
      fields: [
        'Full Name',
        'Email Address (@example.edu or personal)',
        'Intended Start Term',
        'Current Academic or Career Background',
        'Questions for Faculty (Optional)',
      ],
      email_consent: true,
      consent_text: `Yes, I consent to receive event reminders, recording links, and program information emails from Connected University (${slugEmail(brief.program)}). I can opt out at any time.`,
      contact_email: slugEmail(brief.program),
    };
  }
}

export class GeminiGenerator implements TextGenerator {
  readonly mode = 'gemini' as const;
  readonly model: string;
  private readonly ai: GoogleGenAI;

  constructor(apiKey: string, model = DEFAULT_GEMINI_MODEL) {
    this.model = model;
    this.ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }

  private async runStructured<T>(
    systemInstruction: string,
    prompt: string,
    schema: Record<string, unknown>
  ): Promise<T> {
    const interaction = await this.ai.interactions.create({
      model: this.model,
      input: prompt,
      system_instruction: systemInstruction,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
    });
    const text = interaction.output_text?.trim();
    if (!text) {
      throw new Error('Gemini returned an empty structured response.');
    }
    return JSON.parse(text) as T;
  }

  private readonly baseRules =
    'You are writing recruitment campaign plans and compliant marketing copy for Connected University (fictional institution; use ONLY @example.edu email addresses). Never promise or imply guaranteed admission, guaranteed acceptance, or guaranteed job/placement outcomes. Keep copy clear, grounded, and academic.';

  async generateRecommendations(
    brief: Brief
  ): Promise<GeneratedRecommendationDraft[]> {
    const data = await this.runStructured<{
      recommendations: Array<{
        channel: ChannelKey;
        audience: string;
        reason: string;
        budget: number;
        cpr: number;
        selected: boolean;
      }>;
    }>(
      this.baseRules,
      `Generate exactly 5 channel recommendations for this campaign brief (channels must be exactly: Meta, LinkedIn, Google Search, Retargeting, Email). Paid budget total should align near $${brief.paid_budget}. Email budget should be 0. Brief: ${JSON.stringify(brief)}`,
      {
        type: 'object',
        properties: {
          recommendations: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                channel: { type: 'string' },
                audience: { type: 'string' },
                reason: { type: 'string' },
                budget: { type: 'number' },
                cpr: { type: 'number' },
                selected: { type: 'boolean' },
              },
              required: [
                'channel',
                'audience',
                'reason',
                'budget',
                'cpr',
                'selected',
              ],
            },
          },
        },
        required: ['recommendations'],
      }
    );

    const byChannel = new Map(
      data.recommendations.map((r) => [r.channel, r])
    );

    return ALL_CHANNELS.map((channel) => {
      const rec = byChannel.get(channel);
      const budget = Math.max(0, Math.round(rec?.budget ?? 0));
      const cpr = Math.max(1, Math.round(rec?.cpr ?? (channel === 'Email' ? 8 : 65)));
      return {
        channel,
        audience: rec?.audience?.trim() || `${brief.audience} via ${channel}`,
        reason:
          rec?.reason?.trim() ||
          `Reaches prospective ${brief.program} students through ${channel}.`,
        budget: channel === 'Email' ? 0 : budget,
        cpr,
        estimated_registrations: calcEstimatedRegistrations(
          channel,
          channel === 'Email' ? 0 : budget,
          cpr,
          brief.registration_goal
        ),
        selected: rec?.selected ?? channel !== 'Retargeting',
      };
    });
  }

  async generateAdCopy(
    brief: Brief,
    channel: ChannelKey,
    variantSeed = 0
  ): Promise<AdCopyContent> {
    const channelRule =
      channel === 'Google Search'
        ? `CRITICAL: headline MUST be ${GOOGLE_HEADLINE_MAX} characters or fewer. description MUST be ${GOOGLE_DESCRIPTION_MAX} characters or fewer.`
        : 'Keep headline crisp and action-oriented.';

    const out = await this.runStructured<AdCopyContent>(
      `${this.baseRules} ${channelRule}`,
      `Write ${channel} ad copy (variant #${variantSeed + 1}) for Connected University brief: ${JSON.stringify(brief)}`,
      {
        type: 'object',
        properties: {
          headline: { type: 'string' },
          description: { type: 'string' },
          body: { type: 'string' },
          cta_text: { type: 'string' },
        },
        required: ['headline', 'description', 'body', 'cta_text'],
      }
    );

    return {
      headline:
        channel === 'Google Search'
          ? clampText(out.headline, GOOGLE_HEADLINE_MAX)
          : out.headline.trim(),
      description:
        channel === 'Google Search'
          ? clampText(out.description, GOOGLE_DESCRIPTION_MAX)
          : out.description.trim(),
      body: out.body.trim(),
      cta_text: out.cta_text.trim(),
    };
  }

  async generateLandingPage(
    brief: Brief,
    variantSeed = 0
  ): Promise<LandingPageContent> {
    const out = await this.runStructured<LandingPageContent>(
      this.baseRules,
      `Write event landing page copy (variant #${variantSeed + 1}) for Connected University brief: ${JSON.stringify(brief)}. contact_email must end with @example.edu.`,
      {
        type: 'object',
        properties: {
          headline: { type: 'string' },
          subheadline: { type: 'string' },
          body: { type: 'string' },
          highlights: { type: 'array', items: { type: 'string' } },
          cta_text: { type: 'string' },
          schedule_note: { type: 'string' },
          contact_email: { type: 'string' },
        },
        required: [
          'headline',
          'subheadline',
          'body',
          'highlights',
          'cta_text',
          'schedule_note',
          'contact_email',
        ],
      }
    );

    const safeEmail = out.contact_email.endsWith('@example.edu')
      ? out.contact_email
      : slugEmail(brief.program);

    return {
      ...out,
      contact_email: safeEmail,
    };
  }

  async generateRegistrationForm(
    brief: Brief,
    variantSeed = 0
  ): Promise<RegistrationFormContent> {
    const out = await this.runStructured<RegistrationFormContent>(
      this.baseRules,
      `Write event registration form copy (variant #${variantSeed + 1}) for Connected University brief: ${JSON.stringify(brief)}. Set email_consent to true and use an @example.edu contact_email.`,
      {
        type: 'object',
        properties: {
          headline: { type: 'string' },
          subheadline: { type: 'string' },
          submit_label: { type: 'string' },
          fields: { type: 'array', items: { type: 'string' } },
          email_consent: { type: 'boolean' },
          consent_text: { type: 'string' },
          contact_email: { type: 'string' },
        },
        required: [
          'headline',
          'subheadline',
          'submit_label',
          'fields',
          'email_consent',
          'consent_text',
          'contact_email',
        ],
      }
    );

    return {
      ...out,
      email_consent: true,
      contact_email: out.contact_email.endsWith('@example.edu')
        ? out.contact_email
        : slugEmail(brief.program),
    };
  }
}

export function createGenerator(): TextGenerator {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (apiKey) {
    return new GeminiGenerator(apiKey, DEFAULT_GEMINI_MODEL);
  }
  return new TemplateGenerator();
}
