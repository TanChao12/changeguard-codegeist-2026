import { describe, expect, it } from 'vitest';
import { findNamedReviewers, hasRiskAssessment, type AdfNode } from '../src/core/adf';

const text = (value: string): AdfNode => ({ type: 'text', text: value });
const paragraph = (...content: AdfNode[]): AdfNode => ({ type: 'paragraph', content });
const heading = (value: string, level = 2): AdfNode => ({ type: 'heading', attrs: { level }, content: [text(value)] });
const doc = (...content: AdfNode[]): AdfNode => ({ type: 'doc', content });
const mention = (id: string, name: string): AdfNode => ({ type: 'mention', attrs: { id, text: `@${name}` } });

const BODY = 'Severity is serious, probability is remote, and the alarm mitigates it.';

describe('hasRiskAssessment', () => {
  it.each(['Risk Assessment', 'Impact analysis', '3. Risk analysis and mitigations'])(
    'accepts the heading "%s"',
    (title) => {
      expect(hasRiskAssessment(doc(heading(title), paragraph(text(BODY))))).toBe(true);
    },
  );

  it('accepts a paragraph that contains only the section name', () => {
    expect(hasRiskAssessment(doc(paragraph(text('Risk assessment:')), paragraph(text(BODY))))).toBe(true);
  });

  it('reads content below subheadings and inside panels', () => {
    const panel: AdfNode = { type: 'panel', content: [paragraph(text(BODY))] };
    expect(hasRiskAssessment(doc(heading('Risk Assessment'), heading('Hazards', 3), panel))).toBe(true);
  });

  it('rejects an empty or very short section', () => {
    expect(hasRiskAssessment(doc(heading('Risk Assessment'), paragraph(text('TBD'))))).toBe(false);
    expect(hasRiskAssessment(doc(heading('Risk Assessment'), heading('Rollout'), paragraph(text(BODY))))).toBe(false);
  });

  it('does not accept a passing mention or a missing document', () => {
    expect(hasRiskAssessment(doc(paragraph(text(`We will write the risk assessment later. ${BODY}`))))).toBe(false);
    expect(hasRiskAssessment(undefined)).toBe(false);
  });
});

describe('findNamedReviewers', () => {
  it('reads mentions on a reviewer line only', () => {
    const document = doc(
      paragraph(text('Thanks to '), mention('dev-1', 'Dana')),
      paragraph(text('QA Reviewer: '), mention('qa-1', 'Quinn')),
    );
    expect(findNamedReviewers(document)).toEqual([{ accountId: 'qa-1', displayName: 'Quinn' }]);
  });

  it('ignores a name without a mention', () => {
    expect(findNamedReviewers(doc(paragraph(text('Reviewer: Quinn'))))).toEqual([]);
  });
});
