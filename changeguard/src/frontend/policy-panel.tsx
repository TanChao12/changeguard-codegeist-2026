import React, { useState } from 'react';
import {
  Box,
  Button,
  CodeBlock,
  DynamicTable,
  Heading,
  Inline,
  Label,
  LoadingButton,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  SectionMessage,
  Select,
  Stack,
  Text,
  xcss,
} from '@forge/react';
import { showFlag } from '@forge/bridge';
import { FRAMEWORKS, GATE_ORDER, MIN_SCORE_OPTIONS } from '../core/frameworks';
import type { AuditPacket, Framework, Portfolio } from '../types';
import { callBackend, messageOf, unwrap } from './backend';
import { cardStyle, tabBodyStyle } from './components';

const FRAMEWORK_OPTIONS = (Object.keys(FRAMEWORKS) as Framework[]).map((value) => ({
  value,
  label: `${FRAMEWORKS[value].label} (${FRAMEWORKS[value].industry})`,
}));
const SCORE_OPTIONS = MIN_SCORE_OPTIONS.map((value) => ({ value, label: `${value} points` }));

const GATE_HEAD = {
  cells: [
    { key: 'gate', content: 'Gate', width: 28 },
    { key: 'control', content: 'Control', width: 40 },
    { key: 'points', content: 'Points', width: 12 },
    { key: 'required', content: 'Required', width: 20 },
  ],
};

const fieldStyle = xcss({ flexGrow: 1, minWidth: '240px' });

const gateRows = (framework: Framework) =>
  GATE_ORDER.map((id) => {
    const gate = FRAMEWORKS[framework].gates[id];
    const isRequired = FRAMEWORKS[framework].requiredGates.includes(id);
    return {
      key: id,
      cells: [
        { key: 'gate', content: gate.title },
        { key: 'control', content: gate.controlReference },
        { key: 'points', content: String(gate.weight) },
        {
          key: 'required',
          content: <Lozenge appearance={isRequired ? 'inprogress' : 'default'}>{isRequired ? 'Required' : 'Optional'}</Lozenge>,
        },
      ],
    };
  });

function download({ fileName, markdown }: AuditPacket) {
  try {
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    showFlag({
      id: 'changeguard-download',
      title: 'The browser blocked the download',
      description: 'Copy the text from the preview instead.',
      type: 'warning',
      isAutoDismiss: true,
    });
  }
}

async function copy({ markdown }: AuditPacket) {
  try {
    // The click lands in Jira's page, but only a focused document may write to the clipboard.
    window.focus();
    await navigator.clipboard.writeText(markdown);
    showFlag({ id: 'changeguard-copy', title: 'Audit packet copied', type: 'success', isAutoDismiss: true });
  } catch {
    showFlag({
      id: 'changeguard-copy',
      title: 'The browser blocked copying',
      description: 'Select the text in the preview and copy it, or download the file.',
      type: 'warning',
      isAutoDismiss: true,
    });
  }
}

const PacketDialog = ({ packet, onClose }: { packet: AuditPacket; onClose: () => void }) => (
  <Modal onClose={onClose} width="large">
    <ModalHeader>
      <ModalTitle>Audit packet</ModalTitle>
    </ModalHeader>
    <ModalBody>
      <Stack space="space.150">
        <Text>{packet.fileName}</Text>
        <CodeBlock text={packet.markdown} language="text" showLineNumbers={false} shouldWrapLongLines />
      </Stack>
    </ModalBody>
    <ModalFooter>
      <Button appearance="subtle" onClick={onClose}>
        Close
      </Button>
      <Button iconBefore="copy" onClick={() => copy(packet)}>
        Copy
      </Button>
      <Button appearance="primary" iconBefore="download" onClick={() => download(packet)}>
        Download
      </Button>
    </ModalFooter>
  </Modal>
);

const ExportCard = () => {
  const [packet, setPacket] = useState<AuditPacket>();
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string>();

  const exportPacket = async () => {
    setIsExporting(true);
    setError(undefined);
    try {
      setPacket(await unwrap(callBackend('exportAuditPacket')));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <Box xcss={cardStyle}>
      <Stack space="space.150" alignInline="start">
        <Heading as="h2" size="small">
          Audit packet
        </Heading>
        <Text>
          A report for external auditors with the policy, every gate result, and the ledger with its full hashes. It
          contains only changes that you can see.
        </Text>
        <LoadingButton onClick={exportPacket} isLoading={isExporting}>
          Export Audit Packet
        </LoadingButton>
        {error && (
          <SectionMessage appearance="error" title="Export failed">
            <Text>{error}</Text>
          </SectionMessage>
        )}
      </Stack>
      <ModalTransition>
        {packet && <PacketDialog packet={packet} onClose={() => setPacket(undefined)} />}
      </ModalTransition>
    </Box>
  );
};

export const PolicyPanel = ({ portfolio, onSaved }: { portfolio: Portfolio; onSaved: () => Promise<void> }) => {
  const { policy, canEditPolicy, isDefaultPolicy } = portfolio;
  const [framework, setFramework] = useState(policy.framework);
  const [minScore, setMinScore] = useState(policy.minScore);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string>();
  const isChanged = framework !== policy.framework || minScore !== policy.minScore;

  const save = async () => {
    setIsSaving(true);
    setError(undefined);
    try {
      await unwrap(callBackend('savePolicy', { framework, minScore }));
      showFlag({
        id: 'changeguard-policy',
        title: 'Policy saved',
        description: 'The change is in the ledger. All changes are being evaluated again.',
        type: 'success',
        isAutoDismiss: true,
      });
      await onSaved();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Box xcss={tabBodyStyle}>
      <Stack space="space.200">
        <Box xcss={cardStyle}>
          <Stack space="space.200">
            <Stack space="space.050">
              <Heading as="h2" size="small">
                Compliance policy
              </Heading>
              <Text color="color.text.subtle">
                {isDefaultPolicy
                  ? 'The default policy is in use. It applies to every change on this site.'
                  : 'Applies to every change on this site.'}
              </Text>
            </Stack>
            {!canEditPolicy && (
              <SectionMessage>
                <Text>Only a Jira administrator can change the policy.</Text>
              </SectionMessage>
            )}
            <Inline space="space.200" rowSpace="space.200" shouldWrap>
              <Box xcss={fieldStyle}>
                <Label labelFor="framework">Framework</Label>
                <Select
                  inputId="framework"
                  name="framework"
                  options={FRAMEWORK_OPTIONS}
                  value={FRAMEWORK_OPTIONS.find((option) => option.value === framework)}
                  onChange={(option: { value: Framework }) => setFramework(option.value)}
                  isDisabled={!canEditPolicy || isSaving}
                />
              </Box>
              <Box xcss={fieldStyle}>
                <Label labelFor="min-score">Minimum score for audit ready</Label>
                <Select
                  inputId="min-score"
                  name="minScore"
                  options={SCORE_OPTIONS}
                  value={SCORE_OPTIONS.find((option) => option.value === minScore)}
                  onChange={(option: { value: number }) => setMinScore(option.value)}
                  isDisabled={!canEditPolicy || isSaving}
                />
              </Box>
            </Inline>
            <DynamicTable label="Gates of the selected framework" head={GATE_HEAD} rows={gateRows(framework)} />
            {framework !== policy.framework && (
              <SectionMessage appearance="warning">
                <Text>Changing the framework makes earlier attestations lapse. They stay in the ledger.</Text>
              </SectionMessage>
            )}
            {error && (
              <SectionMessage appearance="error" title="Not saved">
                <Text>{error}</Text>
              </SectionMessage>
            )}
            <Inline>
              <LoadingButton
                appearance="primary"
                onClick={save}
                isLoading={isSaving}
                isDisabled={!canEditPolicy || !isChanged}
              >
                Save policy
              </LoadingButton>
            </Inline>
          </Stack>
        </Box>
        <ExportCard />
      </Stack>
    </Box>
  );
};
