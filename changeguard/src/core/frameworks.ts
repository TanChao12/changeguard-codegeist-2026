import type { Framework, GateId, PolicyConfig } from '../types';

export interface GateDefinition {
  title: string;
  requirement: string;
  controlReference: string;
  weight: number;
}

export interface FrameworkDefinition {
  label: string;
  industry: string;
  requiredGates: GateId[];
  gates: Record<GateId, GateDefinition>;
}

export const GATE_ORDER: GateId[] = [
  'APPROVED_SPEC',
  'RISK_ASSESSMENT',
  'NO_BLOCKERS',
  'INDEPENDENT_REVIEWER',
  'LEDGER_ATTESTATION',
];

/** The weights of each framework add up to 100. */
export const FRAMEWORKS: Record<Framework, FrameworkDefinition> = {
  ISO_13485: {
    label: 'ISO 13485',
    industry: 'Medical devices',
    requiredGates: GATE_ORDER,
    gates: {
      APPROVED_SPEC: {
        title: 'Approved design specification',
        requirement: 'A linked Confluence specification carries an approval label.',
        controlReference: 'ISO 13485:2016, 7.3.9 Design changes',
        weight: 25,
      },
      RISK_ASSESSMENT: {
        title: 'Risk assessment',
        requirement: 'The effect of the change on product risk is documented.',
        controlReference: 'ISO 13485:2016, 7.1 Risk management',
        weight: 25,
      },
      NO_BLOCKERS: {
        title: 'No open blockers',
        requirement: 'Every upstream work item that blocks the change is done.',
        controlReference: 'ISO 13485:2016, 7.3.9 Design changes',
        weight: 20,
      },
      INDEPENDENT_REVIEWER: {
        title: 'Independent reviewer',
        requirement: 'A named reviewer is not the person making the change.',
        controlReference: 'ISO 13485:2016, 7.3.5 Design review',
        weight: 15,
      },
      LEDGER_ATTESTATION: {
        title: 'Recorded attestation',
        requirement: 'A person other than the assignee has attested to the current evidence.',
        controlReference: 'ISO 13485:2016, 4.2.5 Control of records',
        weight: 15,
      },
    },
  },
  FDA_21CFR11: {
    label: 'FDA 21 CFR Part 11',
    industry: 'Pharmaceuticals',
    requiredGates: GATE_ORDER,
    gates: {
      APPROVED_SPEC: {
        title: 'Controlled documentation',
        requirement: 'A linked Confluence procedure or specification carries an approval label.',
        controlReference: '21 CFR 11.10(k) Documentation controls',
        weight: 20,
      },
      RISK_ASSESSMENT: {
        title: 'Validation impact assessment',
        requirement: 'The effect of the change on the validated state is documented.',
        controlReference: '21 CFR 11.10(a) System validation',
        weight: 20,
      },
      NO_BLOCKERS: {
        title: 'Steps completed in sequence',
        requirement: 'Every upstream work item that blocks the change is done.',
        controlReference: '21 CFR 11.10(f) Operational checks',
        weight: 15,
      },
      INDEPENDENT_REVIEWER: {
        title: 'Independent reviewer',
        requirement: 'A named reviewer is not the person making the change.',
        controlReference: '21 CFR 11.10(g) Authority checks',
        weight: 20,
      },
      LEDGER_ATTESTATION: {
        title: 'Attributable audit trail entry',
        requirement: 'A person other than the assignee has attested to the current evidence.',
        controlReference: '21 CFR 11.10(e) Audit trails',
        weight: 25,
      },
    },
  },
  SOX_ITGC: {
    label: 'SOX ITGC',
    industry: 'Financial reporting',
    requiredGates: ['NO_BLOCKERS', 'INDEPENDENT_REVIEWER', 'LEDGER_ATTESTATION'],
    gates: {
      APPROVED_SPEC: {
        title: 'Documented change request',
        requirement: 'A linked Confluence page that describes the change carries an approval label.',
        controlReference: 'ITGC change management: authorization',
        weight: 15,
      },
      RISK_ASSESSMENT: {
        title: 'Impact assessment',
        requirement: 'The effect of the change on financial systems is documented.',
        controlReference: 'ITGC change management: impact analysis',
        weight: 15,
      },
      NO_BLOCKERS: {
        title: 'No open dependencies',
        requirement: 'Every upstream work item that blocks the change is done.',
        controlReference: 'ITGC change management: testing and release',
        weight: 20,
      },
      INDEPENDENT_REVIEWER: {
        title: 'Segregation of duties',
        requirement: 'A named reviewer is not the person making the change.',
        controlReference: 'ITGC change management: segregation of duties',
        weight: 25,
      },
      LEDGER_ATTESTATION: {
        title: 'Recorded approval',
        requirement: 'A person other than the assignee has attested to the current evidence.',
        controlReference: 'ITGC change management: approval evidence',
        weight: 25,
      },
    },
  },
};

export const MIN_SCORE_OPTIONS = [85, 90, 95, 100];

export const DEFAULT_POLICY: PolicyConfig = {
  framework: 'ISO_13485',
  requiredGates: FRAMEWORKS.ISO_13485.requiredGates,
  minScore: 85,
  updatedAt: '',
  updatedBy: '',
};

export function isFramework(value: unknown): value is Framework {
  return typeof value === 'string' && Object.hasOwn(FRAMEWORKS, value);
}
