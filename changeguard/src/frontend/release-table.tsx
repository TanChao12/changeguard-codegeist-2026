import React, { useState } from 'react';
import {
  Badge,
  Box,
  Button,
  ButtonGroup,
  DynamicTable,
  EmptyState,
  Inline,
  Link,
  Lozenge,
  ProgressBar,
  Stack,
  Text,
  Tooltip,
  xcss,
} from '@forge/react';
import { FRAMEWORKS } from '../core/frameworks';
import type { PortfolioRow, ReadinessStatus } from '../types';
import { formatTime, ProvenanceText, StatusLozenge, tabBodyStyle } from './components';

type Filter = 'ALL' | ReadinessStatus;

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'BLOCKED', label: 'Blocked' },
  { id: 'AT_RISK', label: 'At Risk' },
  { id: 'AUDIT_READY', label: 'Audit Ready' },
];

const HEAD = {
  cells: [
    { key: 'issue', content: 'Issue', isSortable: true, width: 9 },
    { key: 'summary', content: 'Summary', isSortable: true, width: 33 },
    { key: 'status', content: 'Status', isSortable: true, width: 11 },
    { key: 'score', content: 'Score', isSortable: true, width: 13 },
    { key: 'gaps', content: 'Missing', isSortable: true, width: 8 },
    { key: 'framework', content: 'Framework', width: 10 },
    { key: 'source', content: 'Context source', width: 16 },
  ],
};

const barStyle = xcss({ width: '72px' });
const matches = (row: PortfolioRow, filter: Filter) => filter === 'ALL' || row.status === filter;

const toTableRow = (row: PortfolioRow) => ({
  key: row.issueKey,
  cells: [
    {
      key: row.issueKey,
      content: (
        <Link href={`/browse/${row.issueKey}`} openNewTab>
          {row.issueKey}
        </Link>
      ),
    },
    {
      key: row.summary,
      content: (
        <Tooltip content={`Evaluated ${formatTime(row.evaluatedAt)}`}>
          <Text maxLines={2}>{row.summary}</Text>
        </Tooltip>
      ),
    },
    { key: row.status, content: <StatusLozenge status={row.status} /> },
    {
      key: row.score,
      content: (
        <Inline space="space.100" alignBlock="center">
          <Text weight="semibold">{String(row.score)}</Text>
          <Box xcss={barStyle}>
            <ProgressBar
              value={row.score / 100}
              appearance={row.status === 'AUDIT_READY' ? 'success' : 'default'}
              ariaLabel={`${row.issueKey} scores ${row.score} of 100`}
            />
          </Box>
        </Inline>
      ),
    },
    {
      key: row.missingGates.length,
      content: (
        <Tooltip content={row.missingGates.join(', ') || 'All gates pass'}>
          <Badge appearance={row.missingGates.length > 0 ? 'important' : 'added'}>{row.missingGates.length}</Badge>
        </Tooltip>
      ),
    },
    {
      key: row.framework,
      content: row.isOutdated ? (
        <Tooltip content="The policy changed after this evaluation. Evaluate the change again.">
          <Lozenge appearance="moved">Outdated</Lozenge>
        </Tooltip>
      ) : (
        <Text>{FRAMEWORKS[row.framework].label}</Text>
      ),
    },
    { key: row.provenance.source, content: <ProvenanceText provenance={row.provenance} /> },
  ],
});

export const ReleaseTable = ({ rows, onEvaluate }: { rows: PortfolioRow[]; onEvaluate: () => void }) => {
  const [filter, setFilter] = useState<Filter>('ALL');

  if (rows.length === 0) {
    return (
      <EmptyState
        header="No changes evaluated yet"
        description="Evaluate a set of Jira issues to see which ones are ready for an audit."
        primaryAction={
          <Button appearance="primary" onClick={onEvaluate}>
            Evaluate changes
          </Button>
        }
      />
    );
  }

  return (
    <Box xcss={tabBodyStyle}>
      <Stack space="space.200">
        <ButtonGroup label="Filter by status">
          {FILTERS.map(({ id, label }) => (
            <Button key={id} isSelected={filter === id} onClick={() => setFilter(id)}>
              {`${label} (${rows.filter((row) => matches(row, id)).length})`}
            </Button>
          ))}
        </ButtonGroup>
        <DynamicTable
          label="Release readiness"
          head={HEAD}
          rows={rows.filter((row) => matches(row, filter)).map(toTableRow)}
          rowsPerPage={10}
          emptyView={<Text>No changes have this status.</Text>}
        />
      </Stack>
    </Box>
  );
};
