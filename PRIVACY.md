# ChangeGuard privacy policy

Last updated: 2026-12-22

ChangeGuard is an Atlassian Forge app. It runs entirely on Atlassian's Forge platform ("Runs on Atlassian").

## Short version

- ChangeGuard sends **no data to any server outside Atlassian**. Its manifest declares no external network access, and it has
  no backend of ours, no analytics, no tracking and no third-party services.
- It does not call any large language model of its own. The Rovo agent runs inside Atlassian's Rovo.
- We, the developers, **cannot see** the data of any site where the app is installed.

## What the app reads

When a user opens a ChangeGuard screen, runs the Rovo agent or uses its MCP tools, the app reads, with that user's permissions:

- Jira issues: key, summary, status, assignee, description, links, remote links and the reviewer fields.
- Confluence pages linked to those issues: status, labels and text (to find an approved SOP and a risk assessment heading).
- Teamwork Graph relationships between issues, pages, users and teams.
- The user's permission to view and edit the issue, and whether they are a Jira administrator.

## What the app stores

Stored in Forge storage, inside Atlassian's infrastructure and separated by installation:

- The compliance policy (framework, required gates, minimum score).
- The latest readiness result for each evaluated issue. It can include personal data: the display names of the reviewers found
  on the issue, and the Atlassian account ID of the person who ran the check.
- The approval ledger: for each attestation, the issue key, the Atlassian account ID of the person who recorded it, the time,
  the score, the framework, an optional free-text note, and hash values.

Ledger entries are **permanent by design**, because their purpose is to prove that records were not altered. They cannot be
edited or deleted from inside the app. Do not put personal data in the attestation note.

The app writes to Jira only when a user asks it to: a remediation checklist comment, posted in that user's name.

## Who can see the data

Only people who have access to the Jira site where the app is installed, and only what their own Jira and Confluence
permissions allow. The global page and the exported audit packet include only changes the viewing user can see. Atlassian
processes the data as the platform provider, under its own terms and privacy policy.

## Sharing

We do not sell, share or transfer the data to anyone. There is no data to transfer, because it never leaves Atlassian.

## Retention and deletion

Data stays in Forge storage while the app is installed. Uninstalling the app removes its stored data under Atlassian's Forge
data handling rules. Comments the app posted in Jira remain, because they belong to the issue.

## Security

Access to every action is checked on the server with the signed-in user's permissions. The assignee of a change cannot attest
to it, and a user needs edit permission on the issue to attest.

## Not a compliance guarantee

ChangeGuard supports a team's own change control. It does not make a team or product compliant with any standard, and its hash
chain is not an electronic signature under 21 CFR Part 11.

## Contact

Questions or requests: open an issue at <https://github.com/TanChao12/changeguard-codegeist-2026/issues>.
Please do not include personal data or customer data in an issue.
