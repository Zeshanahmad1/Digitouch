import assert from "node:assert/strict";
import test from "node:test";
import { deflateRawSync } from "node:zlib";
import { decodeCv, extractDocxText, findDuplicates, nextJobStatus, parseCvText, validateCandidate, validateJob, validateMove, materialChanged, sniffCv, isPublic } from "./recruitment.ts";

function zipWith(name: string, content: string, method: 0 | 8): Buffer {
  const raw = Buffer.from(content), data = method === 8 ? deflateRawSync(raw) : raw, nm = Buffer.from(name);
  const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(method, 8); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nm.length, 26);
  const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(method, 10); cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(raw.length, 24); cd.writeUInt16LE(nm.length, 28); cd.writeUInt32LE(0, 42);
  const local = Buffer.concat([lh, nm, data]), central = Buffer.concat([cd, nm]);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(central.length, 12); end.writeUInt32LE(local.length, 16);
  return Buffer.concat([local, central, end]);
}
const XML = '<w:document><w:p><w:r><w:t>Ali Khan</w:t></w:r></w:p><w:p><w:r><w:t>ali@example.com &amp; 5 years BGP</w:t></w:r></w:p></w:document>';

test("stage moves: prerequisites and reasons", () => {
  assert.equal(validateMove("new_application", "cv_screening", "", []).ok, true);
  assert.equal(validateMove("shortlisted", "offer_letter", "x", []).ok, false);
  assert.equal(validateMove("final_selection", "offer_letter", "", []).ok, true);
  assert.equal(validateMove("offer_letter", "offer_accepted", "", []).ok, false, "acceptance needs a confirmation note");
  assert.equal(validateMove("offer_letter", "offer_accepted", "Signed letter received by email", []).ok, true);
  assert.equal(validateMove("offer_accepted", "hired", "", []).ok, false);
  assert.equal(validateMove("background_verification", "hired", "", []).ok, true);
  assert.equal(validateMove("hired", "rejected", "changed mind", []).ok, false);
  assert.equal(validateMove("hr_interview", "rejected", "", []).ok, false);
  assert.equal(validateMove("hr_interview", "shortlisted", "", []).ok, false, "moving back needs a reason");
  assert.equal(validateMove("hr_interview", "shortlisted", "needs another look", []).ok, true);
  assert.equal(validateMove("shortlisted", "technical_interview", "", ["technical_interview"]).ok, false, "switched-off stage");
  assert.equal(validateMove("rejected", "cv_screening", "second chance", []).ok, true);
});

test("vacancy validation and approval flow", () => {
  assert.equal(validateJob({ title: "NOC Engineer", description: "Monitor the network around the clock.", salaryMin: 100, salaryMax: 50 }).ok, false);
  assert.equal(validateJob({ title: "NOC Engineer", description: "Monitor the network around the clock.", salaryMin: 100 }).ok, false);
  const ok = validateJob({ title: "NOC Engineer", description: "Monitor the network around the clock.", salaryMin: 100, salaryMax: 200, showSalary: true });
  assert.ok(ok.ok && ok.value.showSalary && ok.value.currency === "PKR");
  assert.equal(nextJobStatus("approve", "pending_approval", { role: "hr_manager", id: 1, requestedById: 1 }).ok, false);
  assert.equal(nextJobStatus("approve", "pending_approval", { role: "ceo", id: 2, requestedById: 1 }).ok, true);
  assert.equal(nextJobStatus("publish", "draft", { role: "hr_manager", id: 1, requestedById: 1 }).ok, false, "cannot publish without approval");
  assert.equal(nextJobStatus("publish", "approved", { role: "hr_manager", id: 1, requestedById: 1 }).ok, true);
  assert.equal(materialChanged({ title: "A", salaryMin: 1 } as never, { title: "A", salaryMin: 2 }), true);
  assert.equal(materialChanged({ title: "A", salaryMin: 1 } as never, { title: "A" }), false);
  assert.equal(isPublic({ status: "open", closingDate: "2000-01-01" }, Date.now()), false);
  assert.equal(isPublic({ status: "open", closingDate: null }, Date.now()), true);
  assert.equal(isPublic({ status: "approved", closingDate: null }, Date.now()), false);
});

test("candidate validation, profile links and duplicates", () => {
  assert.equal(validateCandidate({ name: "Sara Ahmed" }).ok, false);
  assert.equal(validateCandidate({ name: "Sara Ahmed", email: "bad" }).ok, false);
  assert.equal(validateCandidate({ name: "Sara Ahmed", email: "s@x.com", links: [{ platform: "linkedin", url: "evil.com/x" }] }).ok, false);
  const c = validateCandidate({ name: "Sara Ahmed", email: "S@X.com", links: [{ platform: "linkedin", url: "linkedin.com/in/sara" }], skills: "BGP, OSPF", tags: ["Senior Hire"] });
  assert.ok(c.ok && c.value.email === "s@x.com" && c.value.links[0].url.startsWith("https://") && c.value.skills.length === 2 && c.value.tags[0] === "senior-hire");
  const list = [{ id: 1, name: "Sara Ahmed", email: "s@x.com", phone: "" }, { id: 2, name: "Ahmed Sara", email: "o@x.com", phone: "+92 300 1234567" }, { id: 3, name: "Bob", email: "b@x.com", phone: "0300-1234567" }];
  const d = findDuplicates({ name: "Sara Ahmed", email: "S@x.com", phone: "" }, list);
  assert.deepEqual(d.map((x) => [x.id, x.exact]), [[1, true], [2, false]]);
  assert.equal(findDuplicates({ name: "Zed", email: "", phone: "03001234567" }, list).filter((x) => x.exact).length, 2);
});

test("CV upload: real type from bytes, docx text, parser", () => {
  const docx = zipWith("word/document.xml", XML, 8);
  assert.equal(sniffCv(docx), "docx");
  assert.equal(extractDocxText(zipWith("word/document.xml", XML, 0)), "Ali Khan\nali@example.com & 5 years BGP");
  assert.equal(sniffCv(zipWith("other.txt", "x", 0)), null, "a zip that is not a docx is refused");
  assert.equal(sniffCv(Buffer.from("%PDF-1.4 ...")), "pdf");
  assert.equal(sniffCv(Buffer.from([0x4d, 0x5a, 0, 0, 0])), null, "an exe is refused");
  assert.equal(decodeCv("a.pdf", Buffer.from("%PDF-1.4 x").toString("base64")).ok, true);
  assert.equal(decodeCv("a.pdf", "!!!").ok, false);
  const p = parseCvText("Ali Khan\nali@example.com | +92 300 1234567\nlinkedin.com/in/alikhan\n5 years of BGP, OSPF and Linux");
  assert.equal(p.name, "Ali Khan"); assert.equal(p.email, "ali@example.com"); assert.equal(p.experienceYears, 5);
  assert.ok(p.skills.includes("bgp") && p.skills.includes("linux") && p.links[0].platform === "linkedin");
});
