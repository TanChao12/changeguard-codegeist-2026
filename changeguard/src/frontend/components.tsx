import React from 'react';
import { Box, Button, Inline, Lozenge, SectionMessage, Stack, Tag, Text, Tooltip, xcss } from '@forge/react';
import { FRAMEWORKS } from '../core/frameworks';
import type { ContextProvenance, Framework, ReadinessStatus } from '../types';

const STATUS_DISPLAY = {
  BLOCKED: { label: 'Blocked', appearance: 'danger' },
  AT_RISK: { label: 'At risk', appearance: 'warning' },
  AUDIT_READY: { label: 'Audit ready', appearance: 'success' },
} as const;

/** A tab panel is a flex container, so its content must ask for the full width. */
export const tabBodyStyle = xcss({ width: '100%', paddingBlockStart: 'space.200' });

export const cardStyle = xcss({
  backgroundColor: 'elevation.surface',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.large',
  padding: 'space.200',
});

export const StatusLozenge = ({ status }: { status: ReadinessStatus }) => (
  <Lozenge appearance={STATUS_DISPLAY[status].appearance} isBold>
    {STATUS_DISPLAY[status].label}
  </Lozenge>
);

export const FrameworkTag = ({ framework }: { framework: Framework }) => (
  <Tag text={FRAMEWORKS[framework].label} color="purple" />
);

function describeSource({ source, twgEdgesFound, restLinksFound }: ContextProvenance) {
  const links = (count: number) => `${count} ${count === 1 ? 'link' : 'links'}`;
  switch (source) {
    case 'TEAMWORK_GRAPH':
      return { text: `Teamwork Graph: ${links(twgEdgesFound)}`, color: 'teal' as const };
    case 'HYBRID':
      return { text: 'Hybrid TWG + REST', color: 'blue' as const };
    case 'REST_FALLBACK':
      return { text: `Jira REST: ${links(restLinksFound)}`, color: 'grey' as const };
  }
}

/** Shows where the context came from. The tooltip gives the details. */
export const ProvenanceTag = ({ provenance }: { provenance: ContextProvenance }) => {
  const { text, color } = describeSource(provenance);
  return (
    <Tooltip content={provenance.note}>
      <Tag text={text} color={color} />
    </Tooltip>
  );
};

/** The same information as the tag, as text that wraps in a narrow table column. */
export const ProvenanceText = ({ provenance }: { provenance: ContextProvenance }) => (
  <Tooltip content={provenance.note}>
    <Text>{describeSource(provenance).text}</Text>
  </Tooltip>
);

export const shortHash = (hash: string) => `${hash.slice(0, 4)}...${hash.slice(-4)}`;
export const entryLabel = (seq: number, hash: string) => `#${String(seq).padStart(3, '0')} • ${shortHash(hash)}`;

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const SkeletonBar = ({ width, height }: { width: string; height: string }) => (
  <Box xcss={xcss({ width, height, backgroundColor: 'color.background.neutral', borderRadius: 'radius.small' })} />
);

export const Skeleton = ({ label, rows }: { label: string; rows: number }) => (
  <Box xcss={cardStyle}>
    <Stack space="space.200">
      <Inline space="space.200" alignBlock="center">
        <SkeletonBar width="72px" height="40px" />
        <SkeletonBar width="96px" height="20px" />
        <SkeletonBar width="140px" height="20px" />
      </Inline>
      {Array.from({ length: rows }, (_, index) => (
        <SkeletonBar key={index} width={index % 2 === 0 ? '100%' : '80%'} height="20px" />
      ))}
      <Text size="small" color="color.text.subtlest">
        {label}
      </Text>
    </Stack>
  </Box>
);

export const LoadError = ({ title, message, onRetry }: { title: string; message: string; onRetry: () => void }) => (
  <Stack space="space.150" alignInline="start">
    <SectionMessage appearance="error" title={title}>
      <Text>{message}</Text>
    </SectionMessage>
    <Button onClick={onRetry}>Try again</Button>
  </Stack>
);
