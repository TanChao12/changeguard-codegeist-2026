# ChangeGuard: build specification

Context-aware change control and audit readiness for regulated teams on Jira and Confluence.

| | |
|---|---|
| Category | Apps for Specialized Industries |
| Audience | QA, regulatory and compliance leads at teams under ISO 13485, FDA 21 CFR Part 11, SOX ITGC or SOC 2 |
| Problem | Evidence for a change is spread over Jira, Confluence and people's heads, so gaps are found at the audit instead of before release |
| Bonus targets | Agents, Atlassian MCP, Teamwork Graph (only one can be won) |
| Runtime | Forge `nodejs24.x`, Forge KVS. No external egress, no Forge LLM, no license key |

ChangeGuard supports a team's own control process. It does not make a team compliant, and its hash chain is not an
electronic signature under 21 CFR Part 11. The UI, listing and video must not claim otherwise.

## 1. Architecture

```
/                                   competition root
├── SPEC.md  PRIVACY.md
├── agent-skill/SKILL.md            companion skill for external MCP clients
└── changeguard/                    Forge app; run every forge command here
    ├── manifest.yml  package.json  tsconfig.json
    ├── skills/change-audit/SKILL.md    agent procedure, LF line endings
    ├── static/icons/changeguard.svg
    ├── tests/                      Vitest, no site needed
    └── src/
        ├── index.ts                handler exports: resolver and one per action
        ├── types.ts                shared by frontend and backend
        ├── core/                   pure functions, no Forge imports
        │   ├── frameworks.ts       presets, weights, control references
        │   ├── complianceEngine.ts five gates, score, status, portfolio metrics
        │   ├── hashChain.ts        canonical form, hashing, verification
        │   ├── adf.ts              reads Atlassian Document Format
        │   └── reports.ts          checklist comment and audit packet
        ├── services/               every call to Forge, Jira, Confluence and the graph
        │   ├── teamworkGraph.ts  jira.ts  confluence.ts
        │   ├── storageService.ts   every KVS key is built here
        │   └── readinessService.ts use cases shared by the UI and Rovo
        ├── handlers/resolver.ts    UI entry point
        ├── rovo/actionRouter.ts    entry point for all Rovo and MCP actions
        └── frontend/               issue-panel.tsx, global-page.tsx and their parts
```

`core/` decides, `services/` fetches, the two entry points connect them. Do not import `hashChain.ts` or `reports.ts` from
the frontend: they need `node:crypto`.

## 2. Storage schema (`@forge/kvs`, scope `storage:app`)

Limits that matter: value 240 KiB, key 500 characters, key pattern `/^(?!\s+$)[a-zA-Z0-9:._\s-#]+$/`.
Data is isolated per installation by the platform, so keys carry no tenant ID.

### `config:policy`

```ts
interface PolicyConfig {
  framework: 'ISO_13485' | 'FDA_21CFR11' | 'SOX_ITGC';
  requiredGates: GateId[];   // a failed required gate prevents AUDIT_READY
  minScore: number;          // default 85, allowed range 85..100
  updatedAt: string;         // ISO 8601 UTC
  updatedBy: string;         // accountId
}
```

If absent, the app uses the ISO_13485 preset and says so in the UI. Only Jira administrators may write it; the backend
checks `ADMINISTER` through `/rest/api/3/mypermissions` as the user.

### `snapshot:<issueKey>`

Latest evaluation only; overwritten each time.

```ts
interface ReadinessSnapshot {
  issueKey: string;
  issueId: string;
  framework: Framework;
  score: number;             // 0..100
  status: 'AUDIT_READY' | 'AT_RISK' | 'BLOCKED';
  gates: GateResult[];       // always five, in the order of section 3
  provenance: ContextProvenance; // TEAMWORK_GRAPH, HYBRID or REST_FALLBACK, link counts and a note
  evaluatedAt: string;
  evaluatedBy: string;       // accountId whose permissions the evidence was read with
}

interface GateResult {
  id: GateId;
  status: 'PASS' | 'FAIL' | 'UNKNOWN';
  points: number;            // full weight or 0
  maxPoints: number;
  summary: string;
  evidence: { label: string; url?: string }[];
  provenance: ('TEAMWORK_GRAPH' | 'JIRA_REST' | 'CONFLUENCE_REST' | 'LEDGER')[];
  warning?: string;
  remediation?: string;
}
```

Snapshots contain evidence read with one user's permissions. A snapshot is returned only after the current user has been
shown to have access to the issue, by reading it with `asUser()`.

### `ledger:index`

```ts
interface LedgerIndex {
  headSeq: number;                       // 0 when empty
  headHash: string;                      // 64 zeros when empty
  latestByIssue: Record<string, number>; // issueKey -> seq of its latest entry
  updatedAt: string;
}
```

This is a cache. The entries are the source of truth, and the index can be rebuilt from them.

### `ledger:entry:<seq>`

`<seq>` starts at 1 and is zero-padded to 8 digits (`ledger:entry:00000001`), so prefix queries return entries in order.

```ts
interface LedgerEntry {
  seq: number;
  timestamp: string;         // ISO 8601 UTC, set by the server
  issueKey: string;
  actorAccountId: string;    // from the invocation context, never from input
  actionType: 'ATTEST' | 'POLICY_CHANGE';
  framework: Framework;      // framework in force at the time
  scoreAtApproval: number;   // points of gates 1 to 4 at the time of signing
  note: string;
  prevHash: string;
  entryHash: string;
}
```

`POLICY_CHANGE` entries use issue key `-` and score 0. If the ledger write fails, the policy change is rolled back.

**Hash.** `entryHash` is the hex SHA-256 of the entry without `entryHash`, as JSON with its keys sorted. The first entry has 64
zeros as `prevHash`. The audit packet prints this JSON, so an auditor can recompute every hash without the app.

**Append**
1. Read `ledger:index`, then read `ledger:entry:<headSeq + 1>` onward until a key is missing. This repairs a stale index.
2. Write the new entry with `keyPolicy: 'FAIL_IF_EXISTS'`. On conflict return to step 1, at most five times.
3. Write `ledger:index`. A failure here is harmless because of step 1.

`FAIL_IF_EXISTS` is what makes concurrent appends safe. KVS transactions do not support conditions on plain keys.

**Verify.** Walk entries from 1, recompute every hash and compare every `prevHash`. Report the first broken `seq`.
The head recorded in `ledger:index` also reveals entries removed from the end.

**Limit of the guarantee.** The chain is tamper-evident, not tamper-proof: someone who can deploy the app could rewrite all
entries. The UI shows the head hash so that it can be recorded outside the app.

## 3. Compliance gates (100 points)

Gates are deterministic: full points or none, with no AI involved. `UNKNOWN` means the evidence could not be read. It scores
0 and is displayed differently from `FAIL`.

| # | GateId | ISO | FDA | SOX | Passes when | Source |
|---|---|---|---|---|---|---|
| 1 | `APPROVED_SPEC` | 25 | 20 | 15 | A linked Confluence page has status `current` and an approval label: `approved`, `sop-approved` or `design-approved` | Jira remote links and Confluence REST; the graph adds page owners |
| 2 | `RISK_ASSESSMENT` | 25 | 20 | 15 | The issue description or a linked page has a heading matching "Risk Assessment", "Impact Assessment", "Risk Analysis" or "Impact Analysis", followed by at least 40 characters of text | Jira REST and Confluence REST |
| 3 | `NO_BLOCKERS` | 20 | 15 | 20 | No blocking issue is outside the `done` status category | Union of graph `jiraWorkItemHierarchy` and Jira issue links |
| 4 | `INDEPENDENT_REVIEWER` | 15 | 20 | 25 | A named reviewer exists and is not the assignee | Jira REST; the graph adds shared teams |
| 5 | `LEDGER_ATTESTATION` | 15 | 25 | 25 | The latest attestation was made under the same framework, by someone who is not the assignee now, and gates 1 to 4 still score exactly its `scoreAtApproval` | Ledger |

- **Gate 1.** No curated query goes from a Jira issue to its Confluence pages, so REST is the primary source.
- **Gate 3.** The graph supplies connected issues but not the direction of a link. Jira REST supplies direction and status. If
  the graph fails, the gate runs on Jira issue links alone and the UI says so.
- **Gate 4.** Reviewer means a person in a user field named Reviewer(s) or Approver(s), optionally prefixed with QA,
  Independent or Technical, or a line `Reviewer: @mention` in the description. No assignee means the gate fails. A shared team,
  or a reviewer who owns a linked page, is a warning and does not fail the gate.
- **Gate 5.** An attestation lapses when the evidence score changes in either direction, when the framework changes, or when the
  attester becomes the assignee. The assignee cannot attest. So attest last, after every other gap is closed.

### Status bands

Evaluated in this order:

1. `BLOCKED` if the score is below 60, or any upstream blocker is unresolved.
2. `AUDIT_READY` if the score is at least `minScore` (85, 90, 95 or 100) and there are no critical blockers.
3. `AT_RISK` otherwise.

A critical blocker is an unresolved upstream blocker, or a failed or unknown gate listed in `requiredGates`.

This second part matters. Under ISO 13485, gates 1 to 4 alone total 85, so without it a change would be `AUDIT_READY` before anyone had
attested to it, or with an attestation but no independent reviewer. The presets close that gap:

| Preset | `requiredGates` |
|---|---|
| `ISO_13485` | all five |
| `FDA_21CFR11` | all five |
| `SOX_ITGC` | `NO_BLOCKERS`, `INDEPENDENT_REVIEWER`, `LEDGER_ATTESTATION` |

SOC 2 teams use the `SOX_ITGC` preset, as both test change-management controls.

## 4. Manifest modules

| Module | Key | Notes |
|---|---|---|
| `jira:issuePanel` | `changeguard-issue-panel` | UI Kit; `icon` is required |
| `jira:globalPage` | `changeguard-global-page` | UI Kit; one per app |
| `rovo:agent` | `changeguard-agent` | Name up to 30 characters; short prompt, procedure lives in the skill |
| `rovo:skill` | `change-audit` | `source.dir: skills/change-audit`; directory name must equal the skill name |
| `rovo:mcp` | `changeguard-mcp` | Exposes the two `GET` actions only |
| `action` | `analyze-change-context` | `GET`, input `issueKey` |
| `action` | `verify-audit-ledger` | `GET`, optional input `issueKey` |
| `action` | `post-remediation-checklist` | `CREATE`, input `issueKey`; not exposed over MCP |
| `action` | `log-compliance-attestation` | `CREATE`, inputs `issueKey` and optional `note`; not exposed over MCP |
| `function` | `resolver`, `analyze-fn`, `verify-ledger-fn`, `post-checklist-fn`, `attest-fn` | One function per action, so the payload cannot select another action |

The manifest key is `action`. There is no `rovo:action` module.

**App settings**
- `compatibility`: Jira required, Confluence optional. Gates 1 and 2 need the app connected to Confluence.
- `app.rovo`: `tag`, `description` and `keywords`. Deploys without it are blocked from 2027-01-05, when judging starts.

**Scopes**

| Scope | Used for |
|---|---|
| `storage:app` | Policy, snapshots, ledger |
| `read:jira-work` | Issue, links, remote links, permission checks |
| `write:jira-work` | Remediation checklist comment |
| `read:page:confluence` | Page status, labels and body |
| `read:graph:issue:jira` | `jiraWorkItemHierarchy` |
| `read:graph:page:confluence` | `confluencePageOwners` |
| `read:graph:user:atlassian` | `confluencePageOwners`, `atlassianUserInTeams` |
| `read:graph:team:atlassian` | `atlassianUserInTeams` |

Graph scopes make installation require an **organization** admin.

**Assignable agents.** The documentation lists chat, the editor toolbar and Automation as the places a `rovo:agent` runs. Only
`rovo:agentConnector` is documented as assignable, and it requires an externally hosted A2A server, which our "Runs on
Atlassian" rule forbids. Do not claim assignability unless it has been seen working on the site.

## 5. Teamwork Graph rules

- Query `jiraWorkItemHierarchy` without `kinds`. With `kinds` it usually fails with `OperationNotSupported`.
- Curated queries only, through `api.asUser().requestTeamworkGraph(...)`. Never `cypherQuery`.
- Operations are named `changeguard_<operation>`. The part before the underscore needs at least 3 characters and the part
  after it at least 4, up to 100 in total.
- `first` is at most 25, and a larger value is an error. Follow `pageInfo` for more.
- ARIs: `ari:cloud:jira:<cloudId>:issue/<issueId>`, `ari:cloud:confluence:<cloudId>:page/<pageId>`,
  `ari:cloud:identity::user/<accountId>`.
- Every call returns data or a reason, never throws, and falls back to REST. The source and
  reason are stored in the snapshot's `provenance`.
- The API always runs as the user, so scheduled triggers cannot use it.
- Select `summary` and `key` on `JiraWorkItem`. Atlassian's examples use `title`, which the live schema does not have.
- `@forge/api` sends the required `X-Query-Context` header itself. A direct HTTP call must add
  `ari:cloud:platform::site/<cloudId>`.

## 6. Action rules

- Each action has its own Forge function. Nothing in the payload selects the action. The actor comes from the invocation context, never from input, because the model fills in
  the inputs.
- `issueKey` must match `^[A-Z][A-Z0-9_]+-\d+$`; otherwise the issue in the payload context is used.
- `log-compliance-attestation` checks on the server that the caller can read and edit the issue, is not its assignee, and that
  gates 1 to 4 have just been evaluated. The skill asks for explicit confirmation first, but that is not the control.
- Rovo shows its own review card before it runs a `CREATE` action, in addition to the question the skill asks.
- Automation does not run `CREATE` actions, so an automated agent cannot attest.

## 7. Stages

| Stage | Done when |
|---|---|
| 1 | App deployed and installed; echo check returns `ChangeGuard OK` on the site |
| 2 | Five gates, scoring, ledger, policy, UI, agent, skill, MCP and companion skill work on real issues; demo data seeded |
| 3 | Untested items closed; demo path fixed |
| 4 | Reviews, production deploy, sharing link tested on a second site, video, submission |
