/**
 * Organization identity and multi-tenant configuration (10 structured sections):
 * 1. Company Profile: name, logo, address, registration and contact details
 * 2. Branding & Appearance: colors, logos, login background, favicon and themes
 * 3. Email & Notifications: email signatures, sender details and notification templates
 * 4. Ticketing Configuration: ticket prefixes, SLA, categories and templates
 * 5. Generator & Code Rules: DTI, DTO, DTT and other configurable generators
 * 6. Users & Organization: departments, teams, roles and company membership
 * 7. Integrations: email, SMS, voice, network devices and external services
 * 8. Security & Permissions: tenant isolation, access policies and audit logs
 * 9. Regional Settings: timezone, currency, language and date formats
 * 10. Documents & Templates: reports, PDFs, exports and company letterheads
 */

export type OrgSettings = {
  // 1. Company Profile
  companyName: string;
  supportEmail: string;
  legalName?: string;
  registrationNumber?: string;
  taxId?: string;
  contactPhone?: string;
  address?: string;
  websiteUrl?: string;

  // 2. Branding & Appearance
  ticketPrefix: string;
  primaryColor: string; // an HSL triplet, e.g. "174 70% 32%"
  logoUrl: string;
  faviconUrl?: string;
  loginBackdrop?: string;
  themePreset?: "system" | "light" | "dark";

  // 3. Email & Notifications
  emailSignature: string;
  senderName?: string;
  senderEmail?: string;
  notificationTemplates?: string;

  // 4. Ticketing Configuration
  defaultSlaHours?: number;
  criticalSlaHours?: number;
  ticketCategories?: string;

  // 5. Generator & Code Rules
  dtiPrefix?: string;
  dtoPrefix?: string;
  dttPrefix?: string;
  generatorPadding?: number;

  // 6. Users & Organization
  defaultRole?: string;
  require2fa?: boolean;
  allowedDomains?: string;

  // 7. Integrations
  activeConnectors?: string[];
  webhookUrl?: string;

  // 8. Security & Permissions
  tenantIsolation?: boolean;
  sessionTimeoutMinutes?: number;
  ipGuardActive?: boolean;

  // 9. Regional Settings
  timezone?: string;
  currency?: string;
  language?: string;
  dateFormat?: string;

  // 10. Documents & Templates
  reportLetterhead?: string;
  reportFooter?: string;
  exportWatermark?: string;
};

export const DEFAULT_ORG_SETTINGS: OrgSettings = {
  companyName: "Digi-Touch",
  supportEmail: "",
  legalName: "Digi-Touch Global Telecom Technologies Ltd.",
  registrationNumber: "REG-947455-NOC",
  taxId: "TAX-PK-2026-DT",
  contactPhone: "+1 (800) 555-DIGI",
  address: "Telecom Hub, Commercial Center, Phase 8",
  websiteUrl: "https://digitouch.telecom",

  ticketPrefix: "DTT",
  primaryColor: "174 70% 32%",
  logoUrl: "",
  faviconUrl: "/favicon.svg",
  loginBackdrop: "circuit",
  themePreset: "system",

  emailSignature: "Thanks,\nDigi-Touch Operations Team",
  senderName: "Digi-Touch Support Desk",
  senderEmail: "support@digitouch.telecom",
  notificationTemplates: "Standard Operations Notification",

  defaultSlaHours: 4,
  criticalSlaHours: 1,
  ticketCategories: "Network, Routing, Margin Drop, Alaris Switch, Hardware",

  dtiPrefix: "DTI",
  dtoPrefix: "DTO",
  dttPrefix: "DTT",
  generatorPadding: 6,

  defaultRole: "member",
  require2fa: false,
  allowedDomains: "digitouch.telecom, zeshantech.com",

  activeConnectors: ["Email", "SMS-SMPP", "Alaris-Voice", "Network-SNMP"],
  webhookUrl: "",

  tenantIsolation: true,
  sessionTimeoutMinutes: 480,
  ipGuardActive: true,

  timezone: "Asia/Karachi",
  currency: "PKR",
  language: "English",
  dateFormat: "YYYY-MM-DD",

  reportLetterhead: "DIGI-TOUCH OPERATIONS & TELECOM NOC",
  reportFooter: "CONFIDENTIAL & PROPRIETARY — DIGI-TOUCH ENTERPRISE",
  exportWatermark: "DIGI-TOUCH NOC",
};

const clean = (v: unknown) => String(v ?? "").trim();

/** Keeps only letters/digits, upper-cased, 2-8 characters — e.g. "DTT", "ACME". */
export function normalizeTicketPrefix(v: unknown): string {
  return clean(v).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
}

export function isHslTriplet(v: unknown): boolean {
  return typeof v === "string" && /^\d{1,3}\s+\d{1,3}%\s+\d{1,3}%$/.test(v.trim());
}

export function isSafeAssetUrl(v: unknown, maxBytes = 400_000): boolean {
  const url = clean(v);
  if (!url) return true;
  if (url.length > maxBytes) return false;
  if (/^https:\/\/\S+$/.test(url)) return true;
  if (/^\/[^\s"'<>]+$/.test(url)) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(url)) return true;
  return false;
}

/** Merge a (possibly partial, possibly entirely missing) stored record over the built-in defaults. Never throws. */
export function withDefaults(stored: Partial<OrgSettings> | null | undefined): OrgSettings {
  const s = stored ?? {};
  const prefix = normalizeTicketPrefix(s.ticketPrefix);
  return {
    ...DEFAULT_ORG_SETTINGS,
    ...s,
    companyName: clean(s.companyName) || DEFAULT_ORG_SETTINGS.companyName,
    supportEmail: clean(s.supportEmail),
    ticketPrefix: prefix.length >= 2 ? prefix : DEFAULT_ORG_SETTINGS.ticketPrefix,
    emailSignature: typeof s.emailSignature === "string" ? s.emailSignature : DEFAULT_ORG_SETTINGS.emailSignature,
    primaryColor: isHslTriplet(s.primaryColor) ? String(s.primaryColor).trim() : DEFAULT_ORG_SETTINGS.primaryColor,
    logoUrl: isSafeAssetUrl(s.logoUrl) ? clean(s.logoUrl) : "",
    faviconUrl: isSafeAssetUrl(s.faviconUrl) ? clean(s.faviconUrl) || DEFAULT_ORG_SETTINGS.faviconUrl : DEFAULT_ORG_SETTINGS.faviconUrl,
  };
}

export type Res<T> = { ok: true; value: T } | { ok: false; error: string };

/** Validates a Settings-page save. */
export function parseOrgSettings(body: unknown, partial = false): Res<Partial<OrgSettings>> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const value: Partial<OrgSettings> = {};

  if (!partial || b.companyName !== undefined) {
    const name = clean(b.companyName);
    if (name.length < 2 || name.length > 80) return { ok: false, error: "Company name must be 2-80 characters." };
    value.companyName = name;
  }
  if (!partial || b.supportEmail !== undefined) {
    const email = clean(b.supportEmail);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "Enter a valid support email, or leave it blank." };
    value.supportEmail = email;
  }
  if (!partial || b.ticketPrefix !== undefined) {
    const prefix = normalizeTicketPrefix(b.ticketPrefix);
    if (prefix.length < 2 || prefix.length > 8) return { ok: false, error: "Ticket prefix must be 2-8 letters/numbers (e.g. DTT, ACME)." };
    value.ticketPrefix = prefix;
  }
  if (!partial || b.emailSignature !== undefined) {
    const sig = typeof b.emailSignature === "string" ? b.emailSignature : "";
    if (sig.length > 2000) return { ok: false, error: "Email signature is too long (max 2000 characters)." };
    value.emailSignature = sig;
  }
  if (!partial || b.primaryColor !== undefined) {
    if (b.primaryColor !== undefined && clean(b.primaryColor) !== "" && !isHslTriplet(b.primaryColor)) {
      return { ok: false, error: 'Primary color must look like "174 70% 32%" (hue saturation% lightness%).' };
    }
    value.primaryColor = isHslTriplet(b.primaryColor) ? String(b.primaryColor).trim() : "";
  }
  if (!partial || b.logoUrl !== undefined) {
    const url = clean(b.logoUrl);
    if (url && !isSafeAssetUrl(url)) return { ok: false, error: "Logo must be an uploaded image, a full https:// URL, or left blank." };
    value.logoUrl = url;
  }

  // Optional extensions across sections
  if (b.legalName !== undefined) value.legalName = clean(b.legalName).slice(0, 120);
  if (b.registrationNumber !== undefined) value.registrationNumber = clean(b.registrationNumber).slice(0, 60);
  if (b.taxId !== undefined) value.taxId = clean(b.taxId).slice(0, 60);
  if (b.contactPhone !== undefined) value.contactPhone = clean(b.contactPhone).slice(0, 40);
  if (b.address !== undefined) value.address = clean(b.address).slice(0, 240);
  if (b.websiteUrl !== undefined) value.websiteUrl = clean(b.websiteUrl).slice(0, 240);

  if (b.faviconUrl !== undefined) {
    const fav = clean(b.faviconUrl);
    if (fav && !isSafeAssetUrl(fav, 120_000)) return { ok: false, error: "Favicon must be a small uploaded image, /favicon.svg, or https:// URL." };
    value.faviconUrl = fav;
  }
  if (b.loginBackdrop !== undefined) value.loginBackdrop = clean(b.loginBackdrop).slice(0, 60);
  if (b.themePreset !== undefined && ["system", "light", "dark"].includes(String(b.themePreset))) {
    value.themePreset = b.themePreset as "system" | "light" | "dark";
  }

  if (b.senderName !== undefined) value.senderName = clean(b.senderName).slice(0, 80);
  if (b.senderEmail !== undefined) value.senderEmail = clean(b.senderEmail).slice(0, 120);
  if (b.notificationTemplates !== undefined) value.notificationTemplates = clean(b.notificationTemplates).slice(0, 500);

  if (b.defaultSlaHours !== undefined) value.defaultSlaHours = Math.max(1, Math.min(720, Number(b.defaultSlaHours) || 4));
  if (b.criticalSlaHours !== undefined) value.criticalSlaHours = Math.max(1, Math.min(48, Number(b.criticalSlaHours) || 1));
  if (b.ticketCategories !== undefined) value.ticketCategories = clean(b.ticketCategories).slice(0, 300);

  if (b.dtiPrefix !== undefined) value.dtiPrefix = normalizeTicketPrefix(b.dtiPrefix) || "DTI";
  if (b.dtoPrefix !== undefined) value.dtoPrefix = normalizeTicketPrefix(b.dtoPrefix) || "DTO";
  if (b.dttPrefix !== undefined) value.dttPrefix = normalizeTicketPrefix(b.dttPrefix) || "DTT";
  if (b.generatorPadding !== undefined) value.generatorPadding = Math.max(4, Math.min(12, Number(b.generatorPadding) || 6));

  if (b.defaultRole !== undefined) value.defaultRole = clean(b.defaultRole).slice(0, 40);
  if (b.require2fa !== undefined) value.require2fa = Boolean(b.require2fa);
  if (b.allowedDomains !== undefined) value.allowedDomains = clean(b.allowedDomains).slice(0, 300);

  if (Array.isArray(b.activeConnectors)) value.activeConnectors = b.activeConnectors.map(String);
  if (b.webhookUrl !== undefined) value.webhookUrl = clean(b.webhookUrl).slice(0, 240);

  if (b.tenantIsolation !== undefined) value.tenantIsolation = Boolean(b.tenantIsolation);
  if (b.sessionTimeoutMinutes !== undefined) value.sessionTimeoutMinutes = Math.max(15, Math.min(10080, Number(b.sessionTimeoutMinutes) || 480));
  if (b.ipGuardActive !== undefined) value.ipGuardActive = Boolean(b.ipGuardActive);

  if (b.timezone !== undefined) value.timezone = clean(b.timezone).slice(0, 60);
  if (b.currency !== undefined) value.currency = clean(b.currency).slice(0, 10);
  if (b.language !== undefined) value.language = clean(b.language).slice(0, 40);
  if (b.dateFormat !== undefined) value.dateFormat = clean(b.dateFormat).slice(0, 30);

  if (b.reportLetterhead !== undefined) value.reportLetterhead = clean(b.reportLetterhead).slice(0, 200);
  if (b.reportFooter !== undefined) value.reportFooter = clean(b.reportFooter).slice(0, 200);
  if (b.exportWatermark !== undefined) value.exportWatermark = clean(b.exportWatermark).slice(0, 100);

  return { ok: true, value };
}
