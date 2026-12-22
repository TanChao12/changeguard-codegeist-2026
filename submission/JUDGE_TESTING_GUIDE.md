# ChangeGuard: judge testing guide (about 3 minutes)

ChangeGuard checks a regulated Jira change for missing audit evidence, records a tamper-evident approval, and exposes the same
check to Rovo and to external agents.

**You need:** a Jira Cloud site you administer (Step 4 needs one with Rovo, see below). **You do not need:** any external account, API
key, server, or paid Forge LLM. The app makes no external network calls.

Install link: https://developer.atlassian.com/console/install/56479287-d02e-4a07-b4f4-54aaee52c39a?signature=AYABeFTIENIzQdWg3tgdIQK1cDsAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBJzke4ebCMwiaqY2dnT3boAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDJFzOQpJ9qS116Ks2QIBEIA738xx7KirbMtVflt0ujrTJVOFUINEL%2BXolatc8GupxH4S%2FNO15w%2BJrta8U3BkHat1JrGVNWEaNveMCu8AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEWwuqi6vQRtCuQqAqqtOZzAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMjOZ4rxJfPfV7U0owAgEQgDsrzl8WHLn3cGHAMtW0wPQqnIypOAbjtwDL1glWvQH4VrUXTQ%2BjI%2FaxCZtLM462%2BdEbMgwsdlG1pv4TNAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEASqMCXEG7Pg%2FDfThEb0IM04AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwxl9xp23yMX5XzQ4cCARCAO4dQ3qREKF7TVTTZmmNVoBjON35Ds1J5KrLECNVJolV30TPt4pZI0Y7IEbCgV7QWvYfm%2BU%2FblFOsEslCAgAAAAAMAAAQAAAAAAAAAAAAAAAAAAPc02dhHuhZv%2FeleAuiZ2D%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKV%2FndPKFfpnxQa3HgKvXQDoTIFZAWmT9G%2BpUtpB4LyMBk7TcbTTNFbnZlkC7zcfrUiSxvVVkvY0gV6nMdbJnig2V8%3D&product=jira&product=confluence

Source code: https://github.com/TanChao12/changeguard-codegeist-2026

---

## Step 0: Install (1 minute)

1. Open the install link while signed in as an admin of your Atlassian **organization**. The app reads Teamwork Graph, and
   those scopes need an **organization admin** to approve.
2. Choose your site and install on **Jira**. If asked, also connect **Confluence**. Jira is required. Without Confluence,
   gates 1 and 2 (approved SOP, risk assessment) show `UNKNOWN`.
3. The Rovo features (Step 4) need a Rovo-enabled site: a Standard, Premium or Enterprise plan, or a Forge demo site. If Rovo is
   off, the panel shows "Rovo is not turned on for this site"; Steps 1 to 3 still work.

Create a test issue (any project, any type), for example **"Release firmware 2.4"**. Leave the assignee empty. A different user
may be the assignee, but you cannot attest to a change assigned to yourself.

## Step 1: Add the panel to the issue (30 seconds)

1. Open the issue.
2. Under the title, click the **apps** button (the app icon next to "Add"/"Link") and choose **ChangeGuard**. This is done once
   per issue.
3. If your site shows two entries named ChangeGuard, use the one without a "Dev" mark.

## Step 2: Issue panel and attestation

**Look for:**
- The **Change Readiness Card**: a score out of 100, a status (`Blocked`, `At risk` or `Audit ready`), the framework in force
  (ISO 13485 by default) and a tag showing where the data came from (Teamwork Graph, Hybrid, or Jira/Confluence REST).
- Five gates. Each failed gate shows its control reference, what is missing and how to fix it.
- Relationships: upstream blockers and downstream impact. To see them, link a second issue to this one with
  **"is blocked by"**, then click **Refresh Context**. (Teamwork Graph indexes new links in about a minute.)

**Make the score move:** write `Risk Assessment` as a heading in the issue description with at least 40 characters under it,
then click **Refresh Context**. Gate 2 should pass.

**Log a SHA-256 attestation:**
1. Click **Record Verified Attestation**. It is available to any user with edit rights who is not the assignee.
2. Type a note (no personal data) and click **Record attestation**.
3. The panel shows a ledger entry with its sequence number and the start of its hash.

Notes:
- Attesting is allowed at any score and the score is stored in the entry. A fully green `Audit ready` result needs all five
  gates, including a named reviewer who is not the assignee. That needs a second user on the site, so a single-user trial site
  will stop below 100.
- An attestation **lapses** if the evidence score changes afterwards. That is intended: attest last.
- Attestations are permanent. Use a test issue.

## Step 3: Audit Command Center and chain integrity (global page)

1. In the left Jira sidebar open **Apps > ChangeGuard** (the global page, "Audit Command Center").
2. **Releases** tab: the changes that have been evaluated, with summary tiles and a status filter. If it says "No changes
   evaluated yet", click **Evaluate changes**, keep the default JQL (open issues updated in the last 14 days) and confirm.
3. **Audit ledger** tab: click **Verify Chain Integrity**. Expect "Chain integrity verified", with the number of entries checked and the
   head hash.
4. **Policy and export** tab: click **Export Audit Packet** to see the report auditors get, with every full hash. Only a Jira
   administrator can change the framework. (The Copy button depends on browser clipboard rights; **Download** is the sure way.)

## Step 4: Rovo agent (two prompts)

Open the panel on your issue and click **Remediate with Rovo Agent**. It opens Rovo Chat with the agent "ChangeGuard Compliance
Copilot" and an audit prompt already sent. Or open Rovo Chat yourself, choose that agent, and paste:

**Prompt 1 (read only):**
```
Audit <ISSUE-KEY> for ISO 13485 readiness. What is blocking it, and what depends on it?
```

**Prompt 2 (writes to Jira, so it asks first):**
```
Post a remediation checklist on <ISSUE-KEY> for the open gaps.
```
Rovo shows a **Please review** card that names the action and the issue. Click **Confirm selected** to post the checklist as a
comment on the issue, or **Cancel** to stop. If the agent asks in text first, answer "yes". Recording an attestation goes through
the same card.

Replace `<ISSUE-KEY>` with your test issue key, for example `KAN-1`.

## Step 5: Atlassian MCP (`rovo:mcp`), optional, 2 minutes

External MCP access is **off by default for every installation**. An admin has to turn the tools on first.

**Switch the tools on:**
1. Go to **admin.atlassian.com** and choose your organization.
2. **Apps > Sites >** your site **> Connected apps**.
3. Find **changeguard**, click **View app details** and stay on the **Details** tab.
4. Scroll to **Tools > Expose tools to MCP-compatible apps**, click **Enable tools**, then **Enable**. The label changes to
   *Enabled*. This one switch covers both tools, `analyze-change-context` and `verify-audit-ledger`.

**Connect a client.** Endpoint: `https://mcp.atlassian.com/forge/56479287-d02e-4a07-b4f4-54aaee52c39a`

Claude Code (PowerShell or any shell):
```
claude mcp add --transport http changeguard https://mcp.atlassian.com/forge/56479287-d02e-4a07-b4f4-54aaee52c39a
```
Then run `/mcp` in Claude Code, choose **changeguard**, sign in, and select your site on the consent screen.

MCP Inspector instead:
```
npx @modelcontextprotocol/inspector
```
Choose transport **Streamable HTTP**, paste the endpoint, connect, sign in, and call `analyze-change-context` with
`{"issueKey": "<ISSUE-KEY>"}`.

**Use the release-gate skill.** Copy [`agent-skill/SKILL.md`](https://github.com/TanChao12/changeguard-codegeist-2026/blob/main/agent-skill/SKILL.md) to
`.claude/skills/changeguard-release-gate/SKILL.md` in any project, then ask Claude Code:
```
I'm about to merge the branch for <ISSUE-KEY> and deploy it. Run the ChangeGuard release gate first.
```
Expected: the agent calls `analyze-change-context`, and on `Blocked` or `At risk` it stops and lists the gaps. On `Audit ready`
it calls `verify-audit-ledger` and reports the status, the score and the latest hash. Tool names may carry a client prefix.

Both MCP tools are read-only. The write actions are not exposed over MCP.

---

## Optional: the full demo dataset

The video uses a seeded project, "CardioPulse Firmware v2.4" (project `CHG`, Confluence space `CPQMS`), with six changes scoring
25 to 100 (the video also shows CHG-7, added by hand). It is not installed automatically. To create it on your site, run `scripts/seed-demo-data.ts` from the repository
with Node 24 and an Atlassian API token of a site admin (the instructions are at the top of the script). This is the only
part of testing that needs a token, and it is not needed for Steps 0 to 5.

## Known limits

- The hash chain is tamper-evident, not tamper-proof, and it is not an electronic signature under 21 CFR Part 11.
- Reading Teamwork Graph needs an organization admin at install time. If the graph is unavailable the app falls back to
  Jira/Confluence REST and says so on the card.
- Pages can take 3 to 13 seconds to load, because the app reads Jira, Confluence and the graph.
- The MCP endpoint was tested from Claude Code only. A second-site install and non-admin users were not tested by the author.

## If something looks wrong

- Panel missing: use the apps button under the issue title (Step 1).
- Gates 1 and 2 `UNKNOWN`: Confluence is not connected to the app.
- Score did not change after an edit: click **Refresh Context**, or wait a minute for Teamwork Graph to index new links.
- Blank screen after an install: wait a minute and reload.
