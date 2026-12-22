import React, { useState } from 'react';
import {
  Box,
  Code,
  DynamicTable,
  EmptyState,
  Heading,
  Inline,
  Link,
  LoadingButton,
  Lozenge,
  SectionMessage,
  Stack,
  Text,
  Tooltip,
  User,
} from '@forge/react';
import type { LedgerRow, LedgerVerification } from '../types';
import { callBackend, messageOf, unwrap } from './backend';
import { formatTime, shortHash, tabBodyStyle } from './components';

const ACTIONS = {
  ATTEST: { label: 'Attestation', appearance: 'success' },
  POLICY_CHANGE: { label: 'Policy change', appearance: 'inprogress' },
} as const;

const HEAD = {
  cells: [
    { key: 'seq', content: 'Seq', width: 6 },
    { key: 'issue', content: 'Issue', width: 9 },
    { key: 'action', content: 'Action', width: 12 },
    { key: 'actor', content: 'Actor', width: 16 },
    { key: 'time', content: 'Timestamp', width: 16 },
    { key: 'note', content: 'Note', width: 29 },
    { key: 'hash', content: 'SHA-256 hash', width: 12 },
  ],
};

const IssueCell = ({ entry }: { entry: LedgerRow }) => {
  if (!entry.issueKey) return <Text color="color.text.subtlest">Restricted</Text>;
  if (entry.actionType === 'POLICY_CHANGE') return <Text color="color.text.subtle">All changes</Text>;
  return (
    <Link href={`/browse/${entry.issueKey}`} openNewTab>
      {entry.issueKey}
    </Link>
  );
};

const toTableRow = (entry: LedgerRow) => ({
  key: String(entry.seq),
  cells: [
    { key: 'seq', content: String(entry.seq).padStart(3, '0') },
    { key: 'issue', content: <IssueCell entry={entry} /> },
    {
      key: 'action',
      content: <Lozenge appearance={ACTIONS[entry.actionType].appearance}>{ACTIONS[entry.actionType].label}</Lozenge>,
    },
    { key: 'actor', content: <User accountId={entry.actorAccountId} /> },
    { key: 'time', content: formatTime(entry.timestamp) },
    {
      key: 'note',
      content: (
        <Tooltip content={entry.note || 'No note'}>
          <Text maxLines={2}>{entry.note || 'None'}</Text>
        </Tooltip>
      ),
    },
    {
      key: 'hash',
      content: (
        <Tooltip content={entry.entryHash}>
          <Code>{shortHash(entry.entryHash)}</Code>
        </Tooltip>
      ),
    },
  ],
});

const VerificationMessage = ({ result }: { result: LedgerVerification }) =>
  result.valid ? (
    <SectionMessage appearance="success" title="Chain integrity verified">
      <Text>{`Verified ${result.checkedCount} ${result.checkedCount === 1 ? 'entry' : 'entries'} • 0 tampered blocks • Head hash ${shortHash(result.latestHash)}`}</Text>
      <Text size="small">Record this head hash outside Jira to prove later that no entry was rewritten:</Text>
      <Text>
        <Code>{result.latestHash}</Code>
      </Text>
    </SectionMessage>
  ) : (
    <SectionMessage appearance="error" title={`Chain broken at entry ${result.brokenAtSeq}`}>
      <Text>
        {`This entry was changed, moved or removed after it was recorded. The ${result.checkedCount} entries before it are intact. Contact your compliance lead.`}
      </Text>
    </SectionMessage>
  );

export const LedgerPanel = ({ entries }: { entries: LedgerRow[] }) => {
  const [result, setResult] = useState<LedgerVerification>();
  const [error, setError] = useState<string>();
  const [isVerifying, setIsVerifying] = useState(false);

  const verify = async () => {
    setIsVerifying(true);
    setError(undefined);
    setResult(undefined);
    try {
      setResult(await unwrap(callBackend('verifyLedger')));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setIsVerifying(false);
    }
  };

  if (entries.length === 0) {
    return (
      <EmptyState
        header="The ledger is empty"
        description="Open the ChangeGuard panel on an issue and record an attestation to add the first entry."
      />
    );
  }

  return (
    <Box xcss={tabBodyStyle}>
      <Stack space="space.200">
        <Inline spread="space-between" alignBlock="center" space="space.200" shouldWrap>
          <Stack space="space.050">
            <Heading as="h2" size="small">
              Cryptographic audit ledger
            </Heading>
            <Text color="color.text.subtle">Each entry contains the hash of the one before it, so a later change shows.</Text>
          </Stack>
          <LoadingButton appearance="primary" onClick={verify} isLoading={isVerifying}>
            Verify Chain Integrity
          </LoadingButton>
        </Inline>
        {result && <VerificationMessage result={result} />}
        {error && (
          <SectionMessage appearance="error" title="The ledger could not be verified">
            <Text>{error}</Text>
          </SectionMessage>
        )}
        <DynamicTable label="Ledger entries, newest first" head={HEAD} rows={entries.map(toTableRow)} rowsPerPage={10} />
      </Stack>
    </Box>
  );
};
