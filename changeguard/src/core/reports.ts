import type { LedgerEntry, LedgerVerification, PolicyConfig, PortfolioMetrics, ReadinessSnapshot, ReadinessStatus } from '../types';
import type { AdfNode } from './adf';
import { FRAMEWORKS } from './frameworks';
import { canonicalize } from './hashChain';

export const STATUS_LABELS: Record<ReadinessStatus, string> = {
  AUDIT_READY: 'Audit ready',
  AT_RISK: 'At risk',
  BLOCKED: 'Blocked',
};

const GATE_STATUS_LABELS = { PASS: 'Pass', FAIL: 'Gap', UNKNOWN: 'Not readable' };

const text = (value: string, isStrong = false): AdfNode & { marks?: { type: string }[] } => ({
  type: 'text',
  text: value,
  ...(isStrong ? { marks: [{ type: 'strong' }] } : {}),
});
const formatUtc = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
const paragraph = (...content: AdfNode[]): AdfNode => ({ type: 'paragraph', content });

/**
 * The comment is visible to everyone who can see the issue, but the evidence was read by one person.
 * Linked pages are therefore added as smart links, which show a title only to readers who may open the page.
 */
export function buildChecklistComment(snapshot: ReadinessSnapshot): AdfNode & { version: number } {
  const gaps = snapshot.gates.filter((gate) => gate.status !== 'PASS');
  const listId = `changeguard-${snapshot.issueKey}-${Date.parse(snapshot.evaluatedAt)}`;

  const checklist: AdfNode = {
    type: 'taskList',
    attrs: { localId: listId },
    content: gaps.map((gate) => ({
      type: 'taskItem',
      attrs: { localId: `${listId}-${gate.id}`, state: 'TODO' },
      content: [
        text(gate.title, true),
        text(` (${gate.maxPoints} points, ${gate.controlReference}). ${gate.summary} ${gate.remediation ?? ''} `),
        ...gate.evidence
          .filter((item) => item.url?.startsWith('https://'))
          .map((item) => ({ type: 'inlineCard', attrs: { url: item.url } })),
      ],
    })),
  };

  return {
    type: 'doc',
    version: 1,
    content: [
      { type: 'heading', attrs: { level: 3 }, content: [text('Compliance gaps and remediation checklist')] },
      paragraph(
        text(`${snapshot.score} / 100, ${STATUS_LABELS[snapshot.status].toLowerCase()}`, true),
        text(` under ${FRAMEWORKS[snapshot.framework].label}. Audit ready needs ${snapshot.minScore} points and every required gate.`),
      ),
      gaps.length > 0 ? checklist : paragraph(text('All five gates pass. No action is needed.')),
      paragraph(text(`Checked by ChangeGuard on ${formatUtc(snapshot.evaluatedAt)}. Check the change again after each fix.`)),
    ],
  };
}

export interface AuditPacketInput {
  generatedAt: string;
  policy: PolicyConfig;
  metrics: PortfolioMetrics;
  changes: { snapshot: ReadinessSnapshot; summary: string }[];
  entries: LedgerEntry[];
  hiddenEntryCount: number;
  verification: LedgerVerification;
}

const cell = (value: string | number) => String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');
const row = (...cells: (string | number)[]) => `| ${cells.map(cell).join(' | ')} |`;

export function buildAuditPacket(input: AuditPacketInput): string {
  const { policy, metrics, verification } = input;
  const framework = FRAMEWORKS[policy.framework];

  const changes = input.changes.flatMap(({ snapshot, summary }) => [
    `### ${snapshot.issueKey}: ${summary}`,
    '',
    `**${snapshot.score} / 100, ${STATUS_LABELS[snapshot.status]}** under ${FRAMEWORKS[snapshot.framework].label}. Evaluated ${snapshot.evaluatedAt}.`,
    '',
    row('Gate', 'Control', 'Result', 'Points', 'Finding'),
    row('---', '---', '---', '---', '---'),
    ...snapshot.gates.map((gate) =>
      row(
        gate.title,
        gate.controlReference,
        GATE_STATUS_LABELS[gate.status],
        `${gate.points} / ${gate.maxPoints}`,
        [gate.summary, gate.warning, ...gate.evidence.map((item) => item.url).filter((url) => url?.startsWith('https://'))]
          .filter(Boolean)
          .join(' '),
      ),
    ),
    '',
    `Context: ${snapshot.provenance.note}`,
    '',
  ]);

  return [
    '# ChangeGuard audit packet',
    '',
    `Generated ${input.generatedAt} with the permissions of the person who exported it.`,
    '',
    '## Policy',
    '',
    `- Framework: ${framework.label} (${framework.industry})`,
    `- Minimum score for audit ready: ${policy.minScore}`,
    `- Required gates: ${policy.requiredGates.map((id) => framework.gates[id].title).join(', ')}`,
    '',
    '## Portfolio',
    '',
    `- Changes: ${metrics.total}, average score ${metrics.averageScore}`,
    `- Audit ready: ${metrics.auditReady}. At risk: ${metrics.atRisk}. Blocked: ${metrics.blocked}.`,
    '',
    '## Changes',
    '',
    ...(changes.length > 0 ? changes : ['No changes have been evaluated.', '']),
    '## Approval ledger',
    '',
    verification.valid
      ? `The chain is intact: ${verification.checkedCount} entries checked.`
      : `**The chain is broken at entry ${verification.brokenAtSeq}.** ${verification.checkedCount} entries before it are intact.`,
    '',
    `Head hash: \`${verification.latestHash}\``,
    '',
    ...(input.hiddenEntryCount > 0
      ? [`${input.hiddenEntryCount} entries are left out because the exporter cannot see their issues.`, '']
      : []),
    row('Entry', 'Time (UTC)', 'Issue', 'Action', 'Account ID', 'Note'),
    row('---', '---', '---', '---', '---', '---'),
    ...input.entries.map((entry) =>
      row(entry.seq, entry.timestamp, entry.issueKey, entry.actionType, entry.actorAccountId, entry.note),
    ),
    '',
    '### How to check a hash yourself',
    '',
    'The hash of an entry is the SHA-256 of its line below, encoded as UTF-8. Each line contains the hash of the entry before it as `prevHash`.',
    '',
    ...input.entries.flatMap((entry) => [
      `Entry ${entry.seq}: \`${entry.entryHash}\``,
      '',
      '```json',
      canonicalize(entry),
      '```',
      '',
    ]),
    'ChangeGuard supports a control process. This packet is not a statement of legal compliance, and an attestation is not an electronic signature.',
    '',
  ].join('\n');
}
