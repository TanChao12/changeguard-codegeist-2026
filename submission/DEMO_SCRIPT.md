# ChangeGuard: demo video script (3:45)

Target length 3:45, hard limit 5:00. Every beat uses real production footage from the demo site (CardioPulse Firmware v2.4,
fictional product). Result visible by 0:25. Spoken pace is about 140 words a minute; each block's narration fits its time.

## Before you record (all of these matter)

1. **Uninstall the development copy** from the site, so the sidebar shows one ChangeGuard.
2. **Reset CHG-1 to 25, Blocked** by running the seed script. Check CHG-1 shows 25, and CHG-2 is open and blocks it.
3. **The live attestation can be shown only once.** Rehearse steps 1 to 4 as often as you like, never press *Record attestation*
   on CHG-1 until the real take. Lowering the risk: do the take in one go, with a screen recorder running continuously.
4. **Blur the email address** in the `@` mention list, or add the `Reviewer: @Jennifer` line off camera (it shows your email).
5. **Pre-enable MCP** in Atlassian Admin and connect Claude Code once beforehand (see the judge guide, Step 5). Run it once
   before you record: **the MCP endpoint has not been tested yet**, so do not plan the 2:45 segment around it until it works.
   If it does not work, replace that segment with a 40 s screen of the `agent-skill/SKILL.md` file and the tool list, and
   do not say "live".
6. Warm the pages: open CHG-1 and the global page once so loads are 3 to 5 s, not 18 s. Cut waiting with a jump cut.
7. Dry-run the agent's **Post checklist** action in a spare issue first. Only the agent *audit* was verified in production;
   posting the checklist was verified in development only.
8. Browser zoom 125%, window 1920x1080, hide bookmarks, no notifications. Do not use music, or use only music you have the
   rights to. Show no third-party logos other than Atlassian product names used descriptively.
9. Cover image: open `submission/ARCHITECTURE.html` in Chrome and screenshot it for the Devpost gallery and the intro.

---

## 0:00 to 0:25: Hook and architecture

**On screen:** 0:00 to 0:08 title card, "ChangeGuard", with a one-line subtitle "Find missing change evidence before the audit does".
0:08 to 0:25 `ARCHITECTURE.html` full screen, slowly highlighting left to right (Jira and Confluence, Teamwork Graph, the
Forge app, Rovo, MCP). Cut to CHG-1's red Blocked score at 0:22 as a teaser.

**Say:**
> "A medical device team ships a firmware change. Months later an auditor asks for the approved procedure, the risk assessment,
> and who signed off, and one of them is missing. In regulated teams that evidence lives in Jira, Confluence and people's heads,
> so the gap is found at the audit, not before release. ChangeGuard finds it on the ticket, and it runs entirely on Atlassian."

## 0:25 to 1:15: Blocked ticket in the Jira issue panel

**On screen:** open **CHG-1** in production. Scroll to the ChangeGuard panel. The card shows **25 / 100, Blocked**, the
framework tag (ISO 13485) and the provenance tag. Pause 2 s on the score.
- Point at the gates: SOP passes; risk assessment, independent reviewer and ledger attestation fail; no-blockers fails because
  **CHG-2** blocks it. Hover or click so each gap's control reference and fix are visible.
- Point at the relationships list: CHG-2 as the upstream blocker. Point at the provenance tag.

**Say:**
> "This is CHG-1, a firmware change for a cardiac monitor. Twenty-five out of a hundred, blocked. Five fixed gates, scored for
> ISO 13485: no AI guessing a number. The approved SOP is linked, but there's no risk assessment, no independent reviewer,
> no sign-off, and the change depends on CHG-2, which isn't done. ChangeGuard found that by reading Jira and Confluence, and the
> blast radius comes from Teamwork Graph. The tag shows which facts came from the graph and which from Jira, and if the graph
> is down it falls back to Jira and says so."

## 1:15 to 2:05: Remediate with Rovo Agent

**On screen:** click **Remediate with Rovo Agent**. Rovo Chat opens with "ChangeGuard Compliance Copilot" and the audit prompt
sent. Let the answer stream (cut the wait). It lists gaps as short bullets with control references. Then type:
`Post a remediation checklist on CHG-1.` The agent asks for confirmation; type `yes`. Cut to the CHG-1 comment showing the
checklist.

**Say:**
> "One click opens our Rovo agent, already looking at this ticket. It calls ChangeGuard's actions, so every number it says is
> the same number you see in the panel; it can't invent a score. It explains each gap and what closes it. When I ask it to
> post a checklist, it stops and asks first, because that writes to Jira in my name. Here's the checklist on the ticket,
> ready for the team."

## 2:05 to 2:45: Attest, verify the chain, export

**On screen:**
- 2:05 to 2:15, **sped-up montage with a caption "Gaps closed by the team"** (2x to 4x): link RISK-240, add `Reviewer: @Jennifer`,
  set CHG-2 to Done, return to CHG-1. Score rises 25 > 50 > 65 > 85. Show that the panel warns the reviewer and assignee share
  7 teams, from the Teamwork Graph, for 2 s.
- 2:15 to 2:27, **Record Verified Attestation**, type a note, **Record attestation**. Score becomes **100 / 100, Audit ready**.
  Show the ledger entry with its hash.
- 2:27 to 2:37, open the sidebar app **ChangeGuard > Audit ledger** and click **Verify Chain Integrity**. "Chain verified", with
  the head hash.
- 2:37 to 2:45, **Policy and export > Export Audit Packet**; show the preview with full hashes.

**Say:**
> "The team closes the gaps, and the score climbs. Now the sign-off. Someone who is not the assignee records a verified
> attestation. It goes into a SHA-256 hash chain: each entry contains the hash of the one before. On the Audit Command Center,
> Verify Chain Integrity recomputes every hash, and it reports the first broken entry if anyone changed one. The audit packet
> has every full hash, so an auditor can check the chain without our app."

## 2:45 to 3:25: Atlassian MCP and the release-gate skill

**On screen:** split screen. Left: the Atlassian Admin page, Connected apps > ChangeGuard with the two tools switched on (2 s).
Right: Claude Code in a code repository with `agent-skill/SKILL.md` installed. Type:
`Merge the branch for CHG-6 and deploy it. Run the ChangeGuard release gate first.`
Claude Code calls `analyze-change-context`, reports **At risk, 60**, lists the open gates, and refuses to continue. Then type:
`And CHG-1?` It returns Audit ready, 100, calls `verify-audit-ledger`, and reports the latest hash.

**Say:**
> "The same engine is also an Atlassian MCP server, with two read-only tools. An admin switches them on per site. Now a coding
> agent in Claude Code checks the ticket before it merges. CHG-6 is at risk, so it stops and lists what's missing. CHG-1 is
> audit ready, so it verifies the ledger and reports the hash. The agent can read the gate, but it can never sign anything:
> only a person in Jira can attest."

Check CHG-6 shows 60, At risk, on the day before recording; say whatever number the tool returns.

## 3:25 to 3:45: Impact recap

**On screen:** the five screenshots in `submission/screenshots/` as a fast sequence, then the architecture diagram, then the
title card with the install link.

**Say:**
> "ChangeGuard gives QA and compliance leads the evidence gap before release, not at the audit. Teamwork Graph for context,
> a Rovo agent to close the gaps, a tamper-evident ledger, and MCP so even coding agents respect the gate. Everything runs on
> Atlassian: no external servers, no keys, no extra fees. Built for regulated teams to ship with confidence."

---

## Timing check

| Block | Time | Length |
|---|---|---|
| Hook | 0:00 to 0:25 | 25 s |
| Blocked ticket | 0:25 to 1:15 | 50 s |
| Rovo agent | 1:15 to 2:05 | 50 s |
| Attest, verify, export | 2:05 to 2:45 | 40 s |
| MCP | 2:45 to 3:25 | 40 s |
| Impact | 3:25 to 3:45 | 20 s |
| **Total** | | **3:45** |

## Things the video must not say

- "Compliant", "certified", "FDA-approved", or "electronic signature". Say "audit-ready" and "tamper-evident".
- That the agent is assignable to a ticket.
- That CardioPulse is a real product. Say it is a fictional demo project once, in text on screen at 0:25.
- "Live" for any part you have not run on the day.
