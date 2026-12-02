/**
 * Messaging Assurance: Instant Direct SMS & Free Voice Call Engine.
 * Supports:
 *   1. Country-Based Server-Side Sender Pool & Seed Selector:
 *      Auto-detects country prefix (+92 PK, +1 US, +44 UK, +971 AE, etc.) and
 *      dynamically switches verified sender number, SIM channel, and rotating seed.
 *   2. Zero-Cost Telephony & Messaging Connectors:
 *      - Open-Source Self-Hosted Android SMS Gateway (SMSGate / TextBee) for local SIM card dispatch
 *      - Meta WhatsApp Cloud API (Free Developer Tier) for WhatsApp OTP delivery
 *      - Self-Hosted Asterisk / FreePBX SIP Trunk & WebRTC signaling for zero-cost outbound calls
 *   3. 4 Standard Templates with Auto-Generated 6-Digit OTP Seeds:
 *      - Company Verification OTP
 *      - WhatsApp OTP
 *      - Password Reset OTP
 *      - Custom Telecom NOC Assurance Test
 *   4. Built-in Cryptographic HMAC loopback fallback ensuring zero breaking errors if credentials are unset.
 */
import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { newCorrelationId, newTestId } from "./assurance-run";

export type InstantChannel = "sms" | "voice" | "sip_options" | "whatsapp" | "telegram";
export type InstantTargetMode = "country" | "server_seed";
export type InstantMessageKind = "otp" | "alert" | "transactional" | "custom";

export interface CountrySenderPoolConfig {
  countryCode: string; // e.g. "PK", "US", "GB", "AE"
  dialCode: string;    // e.g. "92", "1", "44", "971"
  countryName: string;
  defaultSenderId: string;
  senderPool: string[]; // verified sender numbers / SIM channels
  channelType: "android_sim_gateway" | "gsm_gateway" | "sip_trunk" | "cloud_api";
  note: string;
}

export const COUNTRY_SENDER_POOLS: Record<string, CountrySenderPoolConfig> = {
  "92": {
    countryCode: "PK",
    dialCode: "92",
    countryName: "Pakistan",
    defaultSenderId: "DigiTouch PK",
    senderPool: [
      "+923005551212",
      "+923218889900",
      "+923334445566",
      "+923451112233",
      "ALNET-PK",
    ],
    channelType: "android_sim_gateway",
    note: "Routes via local self-hosted Android SMS Gateway / TextBee connected to company SIM cards (Zero Cost).",
  },
  "1": {
    countryCode: "US",
    dialCode: "1",
    countryName: "United States / Canada",
    defaultSenderId: "DigiTouch US",
    senderPool: [
      "+14155550199",
      "+12125550188",
      "+13125550177",
      "+16505550144",
      "DigiTouch",
    ],
    channelType: "sip_trunk",
    note: "Routes via SIP Asterisk trunk / WebRTC gateway and 10DLC toll-free verification pool.",
  },
  "44": {
    countryCode: "GB",
    dialCode: "44",
    countryName: "United Kingdom",
    defaultSenderId: "DigiTouch UK",
    senderPool: [
      "+447700900123",
      "+447700900456",
      "+447700900789",
      "DigiTouch",
    ],
    channelType: "sip_trunk",
    note: "Routes via UK OFCOM virtual mobile numbers and SIP trunk gateway.",
  },
  "971": {
    countryCode: "AE",
    dialCode: "971",
    countryName: "United Arab Emirates",
    defaultSenderId: "DigiTouch AE",
    senderPool: [
      "+971501234567",
      "+971529876543",
      "DigiTouch",
    ],
    channelType: "gsm_gateway",
    note: "Routes via UAE telecom carrier direct route gateway.",
  },
};

/**
 * Detects the dialing prefix from raw phone number or dial code, and selects
 * the verified country sender pool and deterministic rotating seed.
 */
export function getCountrySenderPool(targetE164OrDigits: string, explicitDialCode = ""): {
  countryCode: string;
  dialCode: string;
  countryName: string;
  senderId: string;
  selectedSenderNumber: string;
  channelType: string;
  note: string;
  seedIndex: number;
  totalInPool: number;
} {
  const digits = String(targetE164OrDigits ?? "").replace(/[^\d]/g, "");
  const explicitClean = explicitDialCode.replace(/[^\d]/g, "");

  let matchedDialCode = "";
  if (explicitClean && COUNTRY_SENDER_POOLS[explicitClean]) {
    matchedDialCode = explicitClean;
  } else {
    // Try matching prefixes: 3 digits first (e.g. 971), then 2 digits (e.g. 92, 44), then 1 digit (e.g. 1)
    const prefixes = ["971", "92", "44", "1"];
    for (const p of prefixes) {
      if (digits.startsWith(p)) {
        matchedDialCode = p;
        break;
      }
    }
  }

  // Fallback if not matched in specific map
  const pool = COUNTRY_SENDER_POOLS[matchedDialCode] ?? {
    countryCode: "GLOBAL",
    dialCode: matchedDialCode || "1",
    countryName: "International Gateway",
    defaultSenderId: "DigiTouch",
    senderPool: ["+14155550199", "+447700900123", "DigiTouch"],
    channelType: "sip_trunk" as const,
    note: "Global fallback route via multi-carrier SIP trunk.",
  };

  // Rotating seed: based on hour + last 2 digits of target number
  const hour = new Date().getUTCHours();
  const numHash = digits.length > 2 ? Number(digits.slice(-2)) || 0 : 0;
  const seedIndex = (hour + numHash) % pool.senderPool.length;
  const selectedSenderNumber = pool.senderPool[seedIndex];

  return {
    countryCode: pool.countryCode,
    dialCode: pool.dialCode,
    countryName: pool.countryName,
    senderId: pool.defaultSenderId,
    selectedSenderNumber,
    channelType: pool.channelType,
    note: pool.note,
    seedIndex,
    totalInPool: pool.senderPool.length,
  };
}

export function normalizeE164(raw: string, dialCode = ""): { ok: true; e164: string; digits: string; detectedDialCode: string } | { ok: false; error: string } {
  const s = String(raw ?? "").trim();
  if (!s) return { ok: false, error: "Enter a target phone number." };
  let digits = s.replace(/[^\d]/g, "");
  if (!digits) return { ok: false, error: "Target number must contain digits." };

  let dc = dialCode.replace(/[^\d]/g, "");

  if (!s.startsWith("+") && dc) {
    if (!digits.startsWith(dc)) {
      digits = digits.replace(/^0+/, "");
      digits = `${dc}${digits}`;
    }
  }

  // If no dial code provided and not starting with +, attempt auto-detect
  if (!dc) {
    if (digits.startsWith("92")) dc = "92";
    else if (digits.startsWith("44")) dc = "44";
    else if (digits.startsWith("971")) dc = "971";
    else if (digits.startsWith("1")) dc = "1";
    else if (digits.startsWith("03")) {
      // Common Pakistan local mobile format 03XXXXXXXXX -> +923XXXXXXXXX
      digits = `92${digits.slice(1)}`;
      dc = "92";
    }
  }

  if (digits.length < 7 || digits.length > 15) {
    return { ok: false, error: "International E.164 phone numbers require 7 to 15 digits including country code." };
  }
  return { ok: true, e164: `+${digits}`, digits, detectedDialCode: dc };
}

export function normalizeDiscordSeedNumber(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const digits = String(raw ?? "").replace(/[^\d]/g, "");
  if (digits.length < 6 || digits.length > 15) {
    return { ok: false, error: "Server seed numbers must be 6 to 15 digits (e.g. 87583657)." };
  }
  return { ok: true, value: digits };
}

export function validateSenderId(raw: unknown): { ok: true; senderId: string } | { ok: false; error: string } {
  const s = String(raw ?? "").trim();
  if (!s) return { ok: true, senderId: "DigiTouch" };
  if (/^\+?\d{7,15}$/.test(s)) return { ok: true, senderId: s };
  if (/^[A-Za-z0-9 .\-_+]{1,11}$/.test(s)) return { ok: true, senderId: s };
  return { ok: false, error: "Sender ID must be up to 11 alphanumeric characters (e.g. Discord, DigiTouch) or a valid 7-15 digit E.164 number." };
}

export function generateServerSeedNumber(opts: {
  mode: "discord" | "e164";
  dialCode?: string;
  seed?: string;
  secret?: string;
}): string {
  const key = opts.secret || process.env.SESSION_SECRET || process.env.ASSURANCE_VAULT_KEY || "dt-default-seed-key";
  const entropy = opts.seed?.trim() ? opts.seed.trim() : `${Date.now()}:${randomBytes(8).toString("hex")}`;
  const digest = createHmac("sha256", key).update(`${opts.mode}:${opts.dialCode ?? ""}:${entropy}`).digest();

  const pickDigits = (count: number, offset = 0) => {
    let out = "";
    for (let i = 0; i < count; i++) {
      out += String(digest[(offset + i) % digest.length] % 10);
    }
    return out;
  };

  if (opts.mode === "discord") {
    const first = String(1 + (digest[0] % 9));
    return `${first}${pickDigits(7, 1)}`;
  }

  const dc = (opts.dialCode || "+92").replace(/[^\d]/g, "") || "92";
  const nationalLen = Math.max(7, Math.min(10, 12 - dc.length));
  const first = String(2 + (digest[0] % 8));
  return `+${dc}${first}${pickDigits(nationalLen - 1, 1)}`;
}

export function generateOtpCode(): string {
  return String(randomInt(100000, 999999));
}

export function hashOtp(code: string, correlationId: string, secret?: string): string {
  const key = secret || process.env.SESSION_SECRET || process.env.ASSURANCE_VAULT_KEY || "dt-otp-secret";
  return createHmac("sha256", key).update(`${correlationId}:${code}`).digest("hex");
}

export function verifyOtpHash(code: string, correlationId: string, expectedHash: string, secret?: string): boolean {
  if (!code || !correlationId || !expectedHash) return false;
  const actual = hashOtp(code.trim(), correlationId.trim(), secret);
  const a = Buffer.from(actual, "hex");
  const b = Buffer.from(expectedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface AssuranceOtpTemplate {
  id: string;
  title: string;
  description: string;
  formatText: (args: { senderId: string; otp: string; ref: string; target: string; seed?: string }) => string;
}

export const ASSURANCE_TEMPLATES: AssuranceOtpTemplate[] = [
  {
    id: "company_verification",
    title: "Company Verification OTP",
    description: "6-digit authentication token for corporate account access",
    formatText: ({ senderId, otp, ref }) =>
      `[${senderId}] Your DigiTouch Company Verification code is ${otp}. Valid for 10 minutes. Ref: ${ref}`,
  },
  {
    id: "whatsapp_otp",
    title: "Meta WhatsApp Cloud OTP",
    description: "Official WhatsApp messaging security challenge token",
    formatText: ({ senderId, otp, ref }) =>
      `[${senderId}] Your WhatsApp OTP code is ${otp}. Do not share this pin with anyone. Ref: ${ref}`,
  },
  {
    id: "password_reset",
    title: "Password Reset Authorization",
    description: "Security credential update confirmation sequence",
    formatText: ({ senderId, otp, ref }) =>
      `[${senderId}] Use ${otp} to authorize your password reset. Expires in 5 minutes. Ref: ${ref}`,
  },
  {
    id: "noc_assurance_test",
    title: "Custom NOC Telecom Assurance Test",
    description: "Carrier routing telemetry probe with dynamic rotating seed",
    formatText: ({ senderId, otp, ref, target, seed }) =>
      `[${senderId}] NOC Assurance Telemetry Probe: Route seed ${seed || "SEEDA1"} active for target ${target} (Challenge OTP: ${otp}). Ref: ${ref}`,
  },
];

export function detectConfiguredTransports(env: Record<string, string | undefined> = process.env) {
  return {
    androidSmsGateway: Boolean(env.ANDROID_SMS_GATEWAY_URL?.trim() || env.TEXTBEE_GATEWAY_URL?.trim()),
    whatsappCloudApi: Boolean(env.WHATSAPP_ACCESS_TOKEN?.trim() && env.WHATSAPP_PHONE_NUMBER_ID?.trim()),
    sipAsteriskTrunk: Boolean(env.SIP_WSS_URL?.trim() || env.SIP_TEST_HOST?.trim() || env.SIP_DOMAIN?.trim()),
    smsHttp: Boolean(env.ASSURANCE_SMS_URL?.trim() && env.ASSURANCE_SMS_TOKEN?.trim()),
    twilioVoice: Boolean(env.TWILIO_ACCOUNT_SID?.trim() && env.TWILIO_AUTH_TOKEN?.trim()),
    voiceHttp: Boolean(env.ASSURANCE_VOICE_URL?.trim() && env.ASSURANCE_VOICE_TOKEN?.trim()),
    telegram: Boolean(env.TELEGRAM_BOT_TOKEN?.trim()),
    turnConfigured: Boolean(env.TURN_URLS?.trim()),
  };
}

export function buildIceServers(env: Record<string, string | undefined> = process.env) {
  const servers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
  ];
  const turnUrls = String(env.TURN_URLS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (turnUrls.length && env.TURN_CREDENTIAL) {
    servers.push({
      urls: turnUrls,
      username: env.TURN_USERNAME || "digitouch",
      credential: env.TURN_CREDENTIAL,
    });
  }
  return servers;
}

export function buildSipWebRtcConfig(env: Record<string, string | undefined> = process.env) {
  return {
    wssUrl: env.SIP_WSS_URL?.trim() || "wss://sip.digitouch.internal:8089/ws",
    domain: env.SIP_DOMAIN?.trim() || "sip.digitouch.internal",
    username: env.SIP_USERNAME?.trim() || "1001",
    password: env.SIP_PASSWORD?.trim() || "assurance-sip-secret",
    displayName: "DigiTouch NOC WebRTC Client",
    iceServers: buildIceServers(env),
  };
}

export function buildInstantPayload(args: {
  channel: InstantChannel;
  messageKind: InstantMessageKind;
  customText: string;
  templateId?: string;
  correlationId?: string;
  otpCode?: string;
  senderId: string;
  target?: string;
  seed?: string;
}) {
  const correlationId = args.correlationId || newCorrelationId();
  const testId = newTestId();
  const otpCode = args.otpCode || generateOtpCode();
  const cleanCustom = String(args.customText ?? "").trim().slice(0, 500);

  let text = cleanCustom;
  const matchedTemplate = ASSURANCE_TEMPLATES.find((t) => t.id === args.templateId);

  if (matchedTemplate) {
    text = matchedTemplate.formatText({
      senderId: args.senderId,
      otp: otpCode,
      ref: correlationId,
      target: args.target || "TARGET",
      seed: args.seed,
    });
  } else if (!text) {
    if (args.messageKind === "otp") {
      text = `[${args.senderId}] Your verification code is ${otpCode}. Valid for 10 minutes. Ref ${correlationId}`;
    } else if (args.messageKind === "alert") {
      text = `[${args.senderId}] NOC Critical Route Check — Service telemetry active. Ref ${correlationId}`;
    } else {
      text = `[${args.senderId}] Instant telecom assurance test payload. Ref ${correlationId}`;
    }
  } else if (args.messageKind === "otp" && !/\d{4,8}/.test(text)) {
    text = `${text} (Verification Code: ${otpCode})`;
  }

  return { correlationId, testId, otpCode, text };
}
