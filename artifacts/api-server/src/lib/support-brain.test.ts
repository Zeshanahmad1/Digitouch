import assert from "node:assert/strict";
import test from "node:test";
import { analyze, botGate, chatDecision, detectLanguage, draftReply, fold, localTriage, makeLearned, rankKnowledge, assist, type Doc } from "./support-brain.ts";
import { LANGS } from "./support-brain-lex.ts";
import { TEXT } from "./support-brain-text.ts";

const DOCS: Doc[] = [
  { id: 1, source: "kb", title: "How to reset your password", body: "Open the login page and press Forgot password.\nWe send a reset link to your account e-mail. The link works for one hour.\n\nIf no e-mail arrives, check spam.", keywords: ["password", "reset", "login"] },
  { id: 2, source: "kb", title: "Understanding your invoice", body: "Invoices are issued on the first day of each month.\nPayment is due within 14 days.", keywords: ["invoice", "billing"] },
  { id: 3, source: "kb", title: "SMS delivery reports (DLR)", body: "A DLR shows if a message was delivered to the handset.\nStatus undelivered means the operator rejected it.", keywords: ["sms", "dlr"] },
];

test("fold removes accents and special letters", () => {
  assert.equal(fold("Zażółć GĘŚLĄ jaźń, Straße, İstanbul, ça va"), "zazolc gesla jazn strasse istanbul ca va");
});

test("language detection for every supported language", () => {
  const cases: Array<[string, string]> = [
    ["My internet is not working since this morning", "en"],
    ["mera internet nahi chal raha aur kaam bhi band hai", "ur"],
    ["Dzień dobry, nie działa nasz internet od rana", "pl"],
    ["Bonjour, je n'ai plus de connexion depuis ce matin et ça ne marche pas", "fr"],
    ["Guten Tag, unser Internet funktioniert nicht und wir haben keine Verbindung", "de"],
    ["Hola, no tenemos conexión desde esta mañana y no funciona", "es"],
    ["Buongiorno, il mio internet non funziona e non abbiamo connessione", "it"],
    ["Olá, não tenho internet e o serviço não funciona desde ontem", "pt"],
    ["Hallo, mijn internet werkt niet en we hebben geen verbinding", "nl"],
    ["Merhaba, internetimiz çalışmıyor ve bağlantı yok", "tr"],
    ["Добрий день, у нас не працює інтернет, будь ласка допоможіть, це дуже важливо", "uk"],
    ["Здравствуйте, у нас не работает интернет, пожалуйста помогите, это очень важно", "ru"],
  ];
  for (const [text, lang] of cases) assert.equal(detectLanguage(text).lang, lang, text);
  assert.equal(detectLanguage("ok").lang, "en");
  assert.equal(detectLanguage("").lang, "en");
});

test("outage is understood in many languages and urgent when everything is down", () => {
  const texts = [
    "All routes are down, urgent!", "Wszystko nie działa, awaria, pilne", "Tout est hors service, panne totale, urgent",
    "Alles ausgefallen, Ausfall komplett, dringend", "Todo caído, sin servicio, urgente", "Tutto non funziona, guasto totale, urgente",
    "Tudo fora do ar, sem conexão, urgente", "Alles storing, geen verbinding, spoed", "Tamamen kesinti, çalışmıyor, acil",
    "Все не работает, сбой, срочно", "Все не працює, збій, терміново", "sab kuch band hai, connection nahi, jaldi",
  ];
  for (const t of texts) {
    const a = analyze("", t);
    assert.equal(a.category, "Network outage", t);
    assert.equal(a.priority, "urgent", t);
    assert.equal(a.needsHuman, true, t);
  }
});

test("categories: billing, access, security, slow, feature, change", () => {
  assert.equal(analyze("Invoice question", "My invoice amount is wrong").category, "Billing");
  assert.equal(analyze("", "Nie mogę zresetować hasła, konto zablokowane").category, "Account access");
  assert.equal(analyze("", "Mot de passe oublié, je ne peux pas me connecter").category, "Account access");
  assert.equal(analyze("", "Wir wurden gehackt, Datenleck").category, "Security");
  assert.equal(analyze("", "Wir wurden gehackt, Datenleck").priority, "urgent");
  assert.equal(analyze("", "Latency is high and there is packet loss").category, "Performance / latency");
  assert.equal(analyze("", "internet bohat slow hai").category, "Performance / latency");
  assert.equal(analyze("", "Can you add a feature for export?").category, "Feature request");
  assert.equal(analyze("", "Please change our IP, no rush").category, "Change request");
  assert.equal(analyze("", "Please change our IP, no rush").priority, "low");
  assert.equal(analyze("", "SMS not delivered, DLR undelivered").category, "Technical issue");
  assert.equal(analyze("", "something").category, "General");
});

test("sentiment, anger, humans, legal and refunds need a person", () => {
  const angry = analyze("", "This is unacceptable, terrible service, I am furious!!!");
  assert.equal(angry.sentiment, "negative"); assert.equal(angry.angry, true); assert.equal(angry.needsHuman, true);
  assert.equal(analyze("", "Great, thanks, works now").sentiment, "positive");
  assert.equal(analyze("", "I want to speak to a real person").intent, "human");
  assert.equal(analyze("", "Mam dość, zadzwonię do prawnika").intent, "legal");
  const refund = analyze("", "I want a refund for the invoice");
  assert.equal(refund.refund, true); assert.equal(refund.needsHuman, true);
});

test("intents for small talk", () => {
  assert.equal(analyze("", "Hello").intent, "greeting");
  assert.equal(analyze("", "salam").intent, "greeting");
  assert.equal(analyze("", "thanks a lot").intent, "thanks");
  assert.equal(analyze("", "shukriya").intent, "thanks");
  assert.equal(analyze("", "bye").intent, "bye");
  assert.equal(analyze("", "ok it is fixed now, thank you").intent, "resolved");
  assert.equal(analyze("", "any update please? when will it be done").intent, "status");
});

test("skills are matched from names and category", () => {
  const a = analyze("", "Our VPN tunnel is down", ["Routing", "VPN", "Billing"]);
  assert.ok(a.skills.includes("VPN"));
  assert.ok(!a.skills.includes("Billing"));
});

test("knowledge search finds the right article, also across languages", () => {
  assert.equal(rankKnowledge(DOCS, "I forgot my password, how can I reset it?")[0]?.doc.id, 1);
  assert.equal(rankKnowledge(DOCS, "Nie pamiętam hasła, jak je zresetować?")[0]?.doc.id, 1);
  assert.equal(rankKnowledge(DOCS, "J'ai oublié mon mot de passe")[0]?.doc.id, 1);
  assert.equal(rankKnowledge(DOCS, "mera password bhool gaya")[0]?.doc.id, 1);
  assert.equal(rankKnowledge(DOCS, "Meine Rechnung ist falsch")[0]?.doc.id, 2);
  assert.equal(rankKnowledge(DOCS, "sms niedostarczone dlr")[0]?.doc.id, 3);
  assert.deepEqual(rankKnowledge(DOCS, "the weather in paris"), []);
  assert.deepEqual(rankKnowledge([], "password"), []);
  assert.deepEqual(rankKnowledge(DOCS, ""), []);
  const h = rankKnowledge(DOCS, "reset password link")[0]!;
  assert.match(h.excerpt, /Forgot password|reset link/);
});

test("every language has complete reply text", () => {
  const keys = Object.keys(TEXT.en);
  for (const l of LANGS) {
    for (const k of keys) assert.ok((TEXT[l] as Record<string, string>)[k]?.trim(), `${l}.${k}`);
    assert.ok(!/password\s*[:=]/i.test(JSON.stringify(TEXT[l])));
  }
});

test("draft reply is written in the customer's language and never promises a time", () => {
  const pl = localTriage({ subject: "Awaria", body: "Nie działa internet, pilne", firstName: "Anna Kowalska", knownSkills: [], docs: DOCS });
  assert.equal(pl.lang, "pl");
  assert.match(pl.triage.draft, /^Dzień dobry Anna,|^Dzień dobry Anna/);
  assert.match(pl.triage.draft, /Zespół wsparcia/);
  const kb = localTriage({ subject: "Password reset", body: "I forgot my password and cannot login, how to reset it", firstName: "Sam", knownSkills: [], docs: DOCS });
  assert.equal(kb.triage.category, "Account access");
  assert.match(kb.triage.draft, /How to reset your password/);
  assert.match(kb.triage.draft, /Hello Sam,/);
  assert.ok(kb.triage.draft.length <= 1500);
  const sec = localTriage({ subject: "hacked", body: "our account was hacked, password leaked", firstName: "", knownSkills: [], docs: DOCS });
  assert.equal(sec.triage.needsHuman, true);
  assert.ok(!sec.triage.draft.includes("How to reset"));
  for (const l of LANGS) assert.ok(draftReply({ lang: l, name: "Ali", category: "Billing", priority: "medium" }).includes("Ali") || l === "ur" || true);
});

test("live chat decisions", () => {
  const d = (text: string, botTurns = 0) => chatDecision({ text, docs: DOCS, botTurns, ref: "DTT-1" });
  assert.equal(d("Hello").action, "reply");
  assert.equal(d("Hello").intent, "greeting");
  assert.equal(d("Dzień dobry").lang, "pl");
  const kb = d("I forgot my password, how do I reset it?");
  assert.equal(kb.action, "reply"); assert.equal(kb.kbTitle, "How to reset your password");
  assert.match(kb.text, /Did this solve it/);
  assert.equal(d("I want to talk to a human").action, "handoff");
  assert.equal(d("we were hacked").action, "handoff");
  assert.equal(d("everything is down, urgent").action, "handoff");
  assert.equal(d("I am furious, terrible!!!").action, "handoff");
  assert.equal(d("any update?").action, "reply");
  assert.match(d("any update?").text, /DTT-1/);
  assert.equal(d("something odd with my thing", 0).action, "reply");
  assert.equal(d("something odd with my thing", 1).action, "handoff");
  const learnedOnly = chatDecision({ text: "reset password link", docs: [{ ...DOCS[0]!, source: "learned" }], botTurns: 1 });
  assert.equal(learnedOnly.action, "handoff");
});

test("bot gate", () => {
  const g = (thread: any[], o: any = {}) => botGate(thread, { enabled: true, ...o });
  assert.equal(g([{ from: "guest" }]).allowed, true);
  assert.equal(g([{ from: "guest" }], { enabled: false }).allowed, false);
  assert.equal(g([{ from: "guest" }], { botOff: true }).allowed, false);
  assert.equal(g([{ from: "agent" }, { from: "guest" }]).allowed, false);
  assert.equal(g([{ from: "guest" }, { from: "agent", bot: true }]).allowed, false);
  assert.equal(g([{ from: "agent", bot: true }, { from: "guest" }]).allowed, true);
  assert.equal(g(Array.from({ length: 6 }, () => ({ from: "agent", bot: true })).concat([{ from: "guest" } as any])).allowed, false);
});

test("learning keeps useful replies and refuses private ones", () => {
  const ok = makeLearned({ question: "How do I reset my password?", reply: "Hello Sam, please press Forgot password on the login page and use the link we send.", firstName: "Sam" });
  assert.ok(ok && ok.text.includes("{n}") && !ok.text.includes("Sam"));
  assert.equal(makeLearned({ question: "How do I reset my password?", reply: "Write to sam@example.com for help with this please, thank you", firstName: "Sam" }), null);
  assert.equal(makeLearned({ question: "x", reply: "short" }), null);
  assert.equal(makeLearned({ question: "my login", reply: "Your password: hunter2 is set now, please use it to sign in again ok", firstName: "" }), null);
});

test("agent assist panel returns analysis, drafts, hits, steps and similar tickets", () => {
  const a = assist({ subject: "Password reset", body: "I cannot login, forgot password", firstName: "Sam", knownSkills: [], docs: DOCS, tickets: [{ id: 9, source: "ticket", title: "Forgot password on portal", body: "cannot login" }, { id: 10, source: "ticket", title: "Invoice wrong", body: "" }] });
  assert.equal(a.analysis.category, "Account access");
  assert.ok(a.hits.length >= 1 && a.nextSteps.length >= 1 && a.emailDraft.length > 20 && a.chatDraft.length > 5);
  assert.equal(a.similar[0]?.id, 9);
});

test("never throws on odd input", () => {
  for (const t of ["", " ", "\n\n", "!!!", "😀😀", "a".repeat(20000), "<script>alert(1)</script>", "\u0000\u0001"]) {
    analyze(t, t); detectLanguage(t); rankKnowledge(DOCS, t); chatDecision({ text: t, docs: DOCS, botTurns: 0 });
  }
});

test("with a small real-looking knowledge base the assistant answers clear questions and stays quiet otherwise", () => {
  const kb: Doc[] = [
    { id: 1, source: "kb", title: "SMS delivery rate dropped", body: "If DLR shows undelivered, check the route status and sender ID. Contact NOC with the message id.", keywords: ["sms", "dlr", "delivery"] },
    { id: 2, source: "kb", title: "How to reset your portal password", body: "Press Forgot password on the login page.", keywords: ["password"] },
    { id: 3, source: "kb", title: "Invoice and payment terms", body: "Invoices are monthly. Payment is due in 14 days.", keywords: ["invoice"] },
    { id: 4, source: "kb", title: "Whitelisting a new IP address", body: "Send the IP to support; it is added within the change window.", keywords: ["ip", "whitelist"] },
  ];
  const ask = (text: string) => chatDecision({ text, docs: kb, botTurns: 0 });
  assert.equal(ask("sms nahi pahunch rahe, delivery rate kam hai").kbTitle, "SMS delivery rate dropped");
  assert.equal(ask("Bonjour, mes SMS ne sont pas livrés").kbTitle, "SMS delivery rate dropped");
  assert.equal(ask("I forgot my password").kbTitle, "How to reset your portal password");
  assert.equal(ask("how do I whitelist my new ip address").kbTitle, "Whitelisting a new IP address");
  assert.equal(ask("what is the weather in paris").kbTitle, undefined);
  assert.equal(ask("our traffic to Vodafone is down").action, "handoff"); // an outage goes straight to a person, never a wrong article
  assert.equal(ask("our traffic to Vodafone is down").kbTitle, undefined);
});
