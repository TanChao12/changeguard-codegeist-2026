/** Reads evidence out of Atlassian Document Format (ADF), used by both Jira and Confluence. */
export interface AdfNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: AdfNode[];
}

interface Block {
  node: AdfNode;
  text: string;
  /** 1 to 6 for headings, undefined for other text. */
  headingLevel?: number;
}

const TEXT_BLOCKS = new Set(['paragraph', 'codeBlock', 'taskItem', 'decisionItem']);
const MIN_ASSESSMENT_LENGTH = 40;
const ASSESSMENT_HEADING = /\b(risk|impact)\s+(assessment|analysis)\b/i;
const ASSESSMENT_LINE = /^(risk|impact)\s+(assessment|analysis)\s*:?$/i;
const REVIEWER_LINE = /^((qa|independent|technical)\s+)?(reviewer|approver)s?\s*:/i;

function textOf(node: AdfNode): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'mention') return String(node.attrs?.text ?? '');
  return (node.content ?? []).map(textOf).join('');
}

function toBlocks(node: AdfNode): Block[] {
  if (node.type === 'heading') {
    return [{ node, text: textOf(node).trim(), headingLevel: Number(node.attrs?.level ?? 1) }];
  }
  if (TEXT_BLOCKS.has(node.type)) {
    return [{ node, text: textOf(node).trim() }];
  }
  return (node.content ?? []).flatMap(toBlocks);
}

/**
 * True when the document has a risk or impact section with real content below its heading.
 * A paragraph that contains only the section name also counts as a heading.
 */
export function hasRiskAssessment(document: AdfNode | undefined): boolean {
  if (!document) return false;
  const blocks = toBlocks(document);

  return blocks.some((block, index) => {
    const isHeading = block.headingLevel !== undefined;
    if (!(isHeading ? ASSESSMENT_HEADING : ASSESSMENT_LINE).test(block.text)) return false;

    const sectionLevel = block.headingLevel ?? 6;
    let body = '';
    for (const next of blocks.slice(index + 1)) {
      if (next.headingLevel !== undefined) {
        if (next.headingLevel <= sectionLevel) break;
        continue;
      }
      body += `${next.text} `;
    }
    return body.trim().length >= MIN_ASSESSMENT_LENGTH;
  });
}

function mentionsIn(node: AdfNode): { accountId: string; displayName: string }[] {
  if (node.type === 'mention' && typeof node.attrs?.id === 'string') {
    const displayName = String(node.attrs.text ?? '').replace(/^@/, '');
    return [{ accountId: node.attrs.id, displayName: displayName || 'Named reviewer' }];
  }
  return (node.content ?? []).flatMap(mentionsIn);
}

/** People mentioned on a line that starts with "Reviewer:" or "Approver:". */
export function findNamedReviewers(document: AdfNode | undefined) {
  if (!document) return [];
  return toBlocks(document)
    .filter((block) => REVIEWER_LINE.test(block.text))
    .flatMap((block) => mentionsIn(block.node));
}
