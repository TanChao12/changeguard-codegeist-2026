import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Icon,
  Inline,
  Label,
  Link,
  LoadingButton,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  ProgressBar,
  SectionMessage,
  Stack,
  Text,
  TextArea,
  User,
  useProductContext,
  xcss,
} from '@forge/react';
import { rovo, showFlag } from '@forge/bridge';
import { FRAMEWORKS } from '../core/frameworks';
import type { ChangeEvaluation, GateResult, LedgerEntry, RelatedWorkItem, StatusCategory } from '../types';
import { callBackend, messageOf, unwrap } from './backend';
import {
  cardStyle,
  entryLabel,
  formatTime,
  FrameworkTag,
  LoadError,
  ProvenanceTag,
  Skeleton,
  StatusLozenge,
} from './components';

const AGENT = { agentKey: 'changeguard-agent', agentName: 'ChangeGuard Compliance Copilot' };

const GATE_ICONS = {
  PASS: { glyph: 'status-success', color: 'color.icon.success', label: 'Passed' },
  FAIL: { glyph: 'status-error', color: 'color.icon.danger', label: 'Not passed' },
  UNKNOWN: { glyph: 'question-circle', color: 'color.icon.warning', label: 'Could not be read' },
} as const;

const STATUS_CATEGORY_APPEARANCE: Record<StatusCategory, 'default' | 'inprogress' | 'success'> = {
  new: 'default',
  indeterminate: 'inprogress',
  done: 'success',
  unknown: 'default',
};

const gateStyle = xcss({
  paddingBlock: 'space.150',
  borderBottomColor: 'color.border',
  borderBottomStyle: 'solid',
  borderBottomWidth: 'border.width',
});

const fixStyle = xcss({
  backgroundColor: 'color.background.neutral',
  borderRadius: 'radius.medium',
  paddingBlock: 'space.075',
  paddingInline: 'space.100',
});

const growStyle = xcss({ flexGrow: 1, width: '100%' });
const columnStyle = xcss({ flexGrow: 1, minWidth: '220px' });

const GateRow = ({ gate }: { gate: GateResult }) => {
  const icon = GATE_ICONS[gate.status];
  return (
    <Box xcss={gateStyle}>
      <Inline space="space.150" alignBlock="start">
        <Icon glyph={icon.glyph} color={icon.color} label={icon.label} />
        <Box xcss={growStyle}>
          <Stack space="space.050">
            <Inline spread="space-between" space="space.100">
              <Text>
                <Text as="strong" weight="bold">{gate.title}</Text>
                {gate.isRequired ? '' : ' (optional)'}
              </Text>
              <Box>
                <Text weight="semibold" color={gate.status === 'PASS' ? 'color.text.success' : 'color.text.subtle'}>
                  {`${gate.points}/${gate.maxPoints}`}
                </Text>
              </Box>
            </Inline>
            <Box>
              <Text size="small" color="color.text.subtlest">
                {gate.controlReference}
              </Text>
            </Box>
            <Box>
              <Text>{gate.summary}</Text>
            </Box>
            {gate.evidence.length > 0 && (
              <Inline space="space.100" shouldWrap separator="•">
                {gate.evidence.map((item) =>
                  item.url ? (
                    <Link key={item.label} href={item.url} openNewTab>
                      {item.label}
                    </Link>
                  ) : (
                    <Text key={item.label}>{item.label}</Text>
                  ),
                )}
              </Inline>
            )}
            {gate.warning && (
              <Inline space="space.075" alignBlock="start">
                <Icon glyph="status-warning" color="color.icon.warning" label="Warning" size="small" />
                <Text color="color.text.warning">{gate.warning}</Text>
              </Inline>
            )}
            {gate.remediation && (
              <Box xcss={fixStyle}>
                <Text>
                  <Text as="strong" weight="bold">To fix:</Text> {gate.remediation}
                </Text>
              </Box>
            )}
          </Stack>
        </Box>
      </Inline>
    </Box>
  );
};

const WorkItemGroup = ({ title, items, emptyText }: { title: string; items: RelatedWorkItem[]; emptyText: string }) => (
  <Box xcss={columnStyle}>
    <Stack space="space.100">
      <Heading as="h4" size="xxsmall">
        {`${title} (${items.length})`}
      </Heading>
      {items.length === 0 && <Text color="color.text.subtlest">{emptyText}</Text>}
      {items.map((item) => (
        <Inline key={`${item.key}-${item.kind}`} space="space.100" alignBlock="center" shouldWrap>
          <Link href={`/browse/${item.key}`} openNewTab>
            {item.key}
          </Link>
          <Lozenge appearance={STATUS_CATEGORY_APPEARANCE[item.statusCategory]}>{item.statusName}</Lozenge>
          <Text maxLines={1}>{item.summary}</Text>
        </Inline>
      ))}
    </Stack>
  </Box>
);

const BlastRadius = ({ relationships }: { relationships: RelatedWorkItem[] }) => {
  const ofKind = (...kinds: RelatedWorkItem['kind'][]) => relationships.filter((item) => kinds.includes(item.kind));
  const related = ofKind('PARENT', 'LINKED');
  return (
    <Stack space="space.150">
      <Heading as="h3" size="small">
        Connected blast radius
      </Heading>
      <Inline space="space.300" rowSpace="space.200" shouldWrap>
        <WorkItemGroup title="Blocks this change" items={ofKind('BLOCKED_BY')} emptyText="No upstream blockers." />
        <WorkItemGroup
          title="Affected by this change"
          items={ofKind('BLOCKS', 'CHILD')}
          emptyText="No downstream work items."
        />
        {related.length > 0 && <WorkItemGroup title="Related" items={related} emptyText="" />}
      </Inline>
    </Stack>
  );
};

const AttestationDialog = ({
  evaluation,
  onClose,
  onRecorded,
}: {
  evaluation: ChangeEvaluation;
  onClose: () => void;
  onRecorded: (entry: LedgerEntry, evaluation: ChangeEvaluation) => void;
}) => {
  const { snapshot } = evaluation;
  const [note, setNote] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string>();
  const openGaps = snapshot.gates.filter((gate) => gate.id !== 'LEDGER_ATTESTATION' && gate.status !== 'PASS');

  const record = async () => {
    setIsSaving(true);
    setError(undefined);
    try {
      const result = await unwrap(callBackend('attestChange', { issueKey: snapshot.issueKey, note }));
      onRecorded(result.entry, result.evaluation);
    } catch (cause) {
      setError(messageOf(cause));
      setIsSaving(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <ModalHeader>
        <ModalTitle>{`Attest to ${snapshot.issueKey}`}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <Stack space="space.200">
          <Text>
            You confirm that you reviewed the evidence for this change under {FRAMEWORKS[snapshot.framework].label}. The
            entry carries your name and cannot be edited or deleted.
          </Text>
          {openGaps.length > 0 && (
            <SectionMessage appearance="warning" title="This change still has open gaps">
              <Text>{`${openGaps.map((gate) => gate.title).join(', ')}. The current score is recorded with your entry.`}</Text>
            </SectionMessage>
          )}
          <Stack space="space.050">
            <Label labelFor="attestation-note">Note (optional)</Label>
            <TextArea
              id="attestation-note"
              name="note"
              maxLength={500}
              placeholder="What did you review?"
              onChange={(event) => setNote(event.target.value)}
            />
          </Stack>
          {error && (
            <SectionMessage appearance="error" title="Not recorded">
              <Text>{error}</Text>
            </SectionMessage>
          )}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose} isDisabled={isSaving}>
          Cancel
        </Button>
        <LoadingButton appearance="primary" onClick={record} isLoading={isSaving}>
          Record attestation
        </LoadingButton>
      </ModalFooter>
    </Modal>
  );
};

async function openAgent({ snapshot }: ChangeEvaluation) {
  const gaps = snapshot.gates.filter((gate) => gate.status !== 'PASS').map((gate) => gate.title);
  const request =
    gaps.length > 0
      ? `Explain how to close these gaps: ${gaps.join(', ')}. Then offer to post a remediation checklist.`
      : 'Summarize the evidence and confirm that the ledger is intact.';
  try {
    if (!(await rovo.isEnabled())) throw new Error('Rovo is not turned on for this site.');
    await rovo.open({
      type: 'forge',
      ...AGENT,
      prompt: `Audit ${snapshot.issueKey} for ${FRAMEWORKS[snapshot.framework].label} readiness. ${request}`,
    });
  } catch (error) {
    showFlag({
      id: 'changeguard-rovo',
      title: 'Rovo could not be opened',
      description: messageOf(error),
      type: 'warning',
      isAutoDismiss: true,
    });
  }
}

const ReadinessCard = ({
  evaluation,
  isRefreshing,
  onRefresh,
  onAttest,
}: {
  evaluation: ChangeEvaluation;
  isRefreshing: boolean;
  onRefresh: () => void;
  onAttest: () => void;
}) => {
  const { snapshot, relationships, attestation, attestationBlockedReason } = evaluation;
  const passed = snapshot.gates.filter((gate) => gate.status === 'PASS').length;

  return (
    <Stack space="space.250">
      <Box xcss={cardStyle}>
        <Stack space="space.150">
          <Inline spread="space-between" alignBlock="center" space="space.200" rowSpace="space.100" shouldWrap>
            <Inline space="space.200" alignBlock="center">
              <Heading as="h2" size="xxlarge">
                {`${snapshot.score} / 100`}
              </Heading>
              <StatusLozenge status={snapshot.status} />
            </Inline>
            <Inline space="space.050" alignBlock="center" shouldWrap>
              <FrameworkTag framework={snapshot.framework} />
              <ProvenanceTag provenance={snapshot.provenance} />
            </Inline>
          </Inline>
          <ProgressBar
            value={snapshot.score / 100}
            appearance={snapshot.status === 'AUDIT_READY' ? 'success' : 'default'}
            ariaLabel={`Readiness score ${snapshot.score} of 100`}
          />
          <Text size="small" color="color.text.subtle">
            {`${passed} of 5 gates passed. Audit ready needs ${snapshot.minScore} points and every required gate.`}
          </Text>
        </Stack>
      </Box>

      <Inline space="space.100" rowSpace="space.100" shouldWrap alignBlock="center">
        <Button appearance="primary" onClick={() => openAgent(evaluation)}>
          Remediate with Rovo Agent
        </Button>
        <Button iconBefore="lock" onClick={onAttest} isDisabled={Boolean(attestationBlockedReason)}>
          Record Verified Attestation
        </Button>
        <LoadingButton appearance="subtle" onClick={onRefresh} isLoading={isRefreshing}>
          Refresh Context
        </LoadingButton>
      </Inline>
      {attestationBlockedReason && (
        <Text size="small" color="color.text.subtle">
          {attestationBlockedReason}
        </Text>
      )}

      {attestation && (
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Icon glyph="shield" color="color.icon.success" label="Ledger entry" />
          <Box>
            <Text>
              <Text as="strong" weight="bold">{entryLabel(attestation.seq, attestation.entryHash)}</Text>
            </Text>
          </Box>
          <User accountId={attestation.actorAccountId} />
          <Box>
            <Text color="color.text.subtle">{formatTime(attestation.timestamp)}</Text>
          </Box>
        </Inline>
      )}

      <Stack>
        <Heading as="h3" size="small">
          Readiness checklist
        </Heading>
        {snapshot.gates.map((gate) => (
          <GateRow key={gate.id} gate={gate} />
        ))}
      </Stack>

      <BlastRadius relationships={relationships} />
    </Stack>
  );
};

const IssuePanel = () => {
  const context = useProductContext();
  const issueKey: string | undefined = context?.extension?.issue?.key;
  const [evaluation, setEvaluation] = useState<ChangeEvaluation>();
  const [error, setError] = useState<string>();
  const [isLoading, setIsLoading] = useState(false);
  const [isAttesting, setIsAttesting] = useState(false);

  const load = useCallback(async () => {
    if (!issueKey) return;
    setIsLoading(true);
    setError(undefined);
    try {
      setEvaluation(await unwrap(callBackend('evaluateChange', { issueKey })));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setIsLoading(false);
    }
  }, [issueKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRecorded = (entry: LedgerEntry, updated: ChangeEvaluation) => {
    setEvaluation(updated);
    setIsAttesting(false);
    showFlag({
      id: `changeguard-entry-${entry.seq}`,
      title: 'Attestation recorded',
      description: `Ledger entry ${entryLabel(entry.seq, entry.entryHash)}`,
      type: 'success',
      isAutoDismiss: true,
    });
  };

  if (error) {
    return <LoadError title="This change could not be evaluated" message={error} onRetry={load} />;
  }
  if (!evaluation) {
    return <Skeleton label="Reading evidence from Teamwork Graph, Jira and Confluence" rows={5} />;
  }
  return (
    <>
      <ReadinessCard
        evaluation={evaluation}
        isRefreshing={isLoading}
        onRefresh={load}
        onAttest={() => setIsAttesting(true)}
      />
      <ModalTransition>
        {isAttesting && (
          <AttestationDialog
            evaluation={evaluation}
            onClose={() => setIsAttesting(false)}
            onRecorded={handleRecorded}
          />
        )}
      </ModalTransition>
    </>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <IssuePanel />
  </React.StrictMode>,
);
