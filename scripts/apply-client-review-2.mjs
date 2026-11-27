// One-off: applies the client's second review (late November 2026) to the live content in Sanity.
//   - top photo description, Who we are photo caption, the bucket clip caption
//   - menstrual health FAQ no longer names one school; new health checks FAQ answer
//   - "Blood glucose screening" and "Blood pressure assessment" in the checks list
//
// Run with:  node scripts/apply-client-review-2.mjs
// Needs SANITY_WRITE_TOKEN in .env (an "Editor" token from sanity.io/manage → API → Tokens; delete it afterwards).
// Running it twice is safe.
import fs from "node:fs";
import { home } from "../content/defaults.js";

for (const line of fs.readFileSync(".env", "utf8").split(/\r?\n/)) {
  const m = /^\s*(\w+)\s*=\s*(.*?)\s*$/.exec(line);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const projectId = process.env.SANITY_PROJECT_ID;
const dataset = process.env.SANITY_DATASET || "production";
const token = process.env.SANITY_WRITE_TOKEN;
if (!projectId || !token) {
  console.error("Add SANITY_PROJECT_ID and SANITY_WRITE_TOKEN to .env first (see the comment at the top of this file).");
  process.exit(1);
}
const api = `https://${projectId}.api.sanity.io/v2025-02-19/data`;
const auth = { Authorization: `Bearer ${token}` };

const q = new URL(`${api}/query/${dataset}`);
q.searchParams.set("query", `*[_id in ["homePage", "drafts.homePage"]]{_id, "checks": impact.checks, "clips": outreach.clips[]{_key, caption}, "faq": faq.items[]{_key, question}}`);
q.searchParams.set("perspective", "raw");
const docs = (await (await fetch(q, { headers: auth })).json()).result || [];
if (!docs.some((d) => d._id === "homePage")) {
  console.error("Could not find the Home page in Sanity. Check the project ID and that the token has Editor rights.");
  process.exit(1);
}

const faqAnswer = (question) => home.faq.items.find((i) => i.question === question).answer;
const RENAMED_CHECKS = { "Blood sugar": "Blood glucose screening", "Blood pressure": "Blood pressure assessment" };

const mutations = docs.map((d) => {
  const set = {
    "hero.image.alt": home.hero.image.alt,
    "about.caption": home.about.caption,
  };
  if (d.checks) set["impact.checks"] = d.checks.map((c) => RENAMED_CHECKS[c] || c);
  const bucket = (d.clips || []).find((c) => /lend a hand|material donation/i.test(c.caption || ""));
  if (bucket) {
    const clip = home.outreach.clips.find((c) => c.video.local.includes("students-helping"));
    set[`outreach.clips[_key=="${bucket._key}"].caption`] = clip.caption;
    set[`outreach.clips[_key=="${bucket._key}"].label`] = clip.label;
  }
  for (const item of d.faq || []) {
    const key = /menstrual health/i.test(item.question) ? "How do you help with menstrual health and period poverty?"
      : /health checks/i.test(item.question) ? "What health checks are offered at your outreaches?" : null;
    if (key) set[`faq.items[_key=="${item._key}"].answer`] = faqAnswer(key);
  }
  return { patch: { id: d._id, set } };
});

const res = await fetch(`${api}/mutate/${dataset}`, {
  method: "POST",
  headers: { ...auth, "Content-Type": "application/json" },
  body: JSON.stringify({ mutations }),
});
if (!res.ok) {
  console.error(`Sanity refused the change: HTTP ${res.status} ${await res.text()}`);
  process.exit(1);
}
console.log(`Done. Updated: ${docs.map((d) => d._id).join(", ")}`);
console.log("The site rebuilds by itself in a minute or two. Now delete the token in sanity.io/manage and remove it from .env.");
