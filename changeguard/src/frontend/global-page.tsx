import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Icon,
  Inline,
  ProgressBar,
  SectionMessage,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  xcss,
} from '@forge/react';
import type { Portfolio } from '../types';
import { callBackend, messageOf, unwrap } from './backend';
import { cardStyle, FrameworkTag, LoadError, Skeleton } from './components';
import { EvaluateDialog } from './evaluate-dialog';
import { LedgerPanel } from './ledger-panel';
import { PolicyPanel } from './policy-panel';
import { ReleaseTable } from './release-table';

const PARALLEL_EVALUATIONS = 3;

const metricStyle = xcss({ flexGrow: 1, width: '160px' });

const MetricCard = ({ label, value, detail, icon }: {
  label: string;
  value: string;
  detail: string;
  icon: React.ReactNode;
}) => (
  <Box xcss={metricStyle}>
    <Box xcss={cardStyle}>
      <Stack space="space.100">
        <Inline space="space.075" alignBlock="center">
          {icon}
          <Text color="color.text.subtle">{label}</Text>
        </Inline>
        <Heading as="h2" size="xlarge">
          {value}
        </Heading>
        <Text size="small" color="color.text.subtlest">
          {detail}
        </Text>
      </Stack>
    </Box>
  </Box>
);

const Metrics = ({ portfolio: { metrics, verification } }: { portfolio: Portfolio }) => (
  <Inline space="space.200" rowSpace="space.200" shouldWrap>
    <MetricCard
      label="Average score"
      value={metrics.total === 0 ? 'No data' : `${metrics.averageScore} / 100`}
      detail={`${metrics.total} evaluated ${metrics.total === 1 ? 'change' : 'changes'}`}
      icon={<Icon glyph="dashboard" label="" color="color.icon.information" />}
    />
    <MetricCard
      label="Blocked"
      value={String(metrics.blocked)}
      detail="Low score or blocker"
      icon={<Icon glyph="status-error" label="" color="color.icon.danger" />}
    />
    <MetricCard
      label="At risk"
      value={String(metrics.atRisk)}
      detail="Evidence is missing"
      icon={<Icon glyph="status-warning" label="" color="color.icon.warning" />}
    />
    <MetricCard
      label="Verified entries"
      value={String(verification.checkedCount)}
      detail={verification.valid ? 'Hash chain intact' : `Chain broken at entry ${verification.brokenAtSeq}`}
      icon={
        <Icon
          glyph="shield"
          label=""
          color={verification.valid ? 'color.icon.success' : 'color.icon.danger'}
        />
      }
    />
  </Inline>
);

interface Progress {
  done: number;
  total: number;
}

const GlobalPage = () => {
  const [portfolio, setPortfolio] = useState<Portfolio>();
  const [error, setError] = useState<string>();
  const [progress, setProgress] = useState<Progress>();
  const [failures, setFailures] = useState<string[]>([]);
  const [isChoosing, setIsChoosing] = useState(false);

  const load = useCallback(async () => {
    setError(undefined);
    try {
      setPortfolio(await unwrap(callBackend('getPortfolio')));
    } catch (cause) {
      setError(messageOf(cause));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** Each change is its own backend call, so a long list cannot run into the function time limit. */
  const evaluateAll = useCallback(
    async (issueKeys: string[]) => {
      const queue = [...issueKeys];
      const failed: string[] = [];
      setFailures([]);
      setProgress({ done: 0, total: issueKeys.length });

      const work = async () => {
        for (let issueKey = queue.shift(); issueKey; issueKey = queue.shift()) {
          try {
            await unwrap(callBackend('evaluateChange', { issueKey }));
          } catch (cause) {
            failed.push(`${issueKey}: ${messageOf(cause)}`);
          }
          setProgress((current) => current && { ...current, done: current.done + 1 });
        }
      };
      await Promise.all(Array.from({ length: PARALLEL_EVALUATIONS }, work));
      await load();
      setFailures(failed);
      setProgress(undefined);
    },
    [load],
  );

  if (error) {
    return <LoadError title="The command center could not load" message={error} onRetry={load} />;
  }
  if (!portfolio) {
    return <Skeleton label="Loading changes and verifying the ledger" rows={8} />;
  }

  const isBusy = progress !== undefined;
  const reevaluate = () => evaluateAll(portfolio.rows.map((row) => row.issueKey));

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="center" space="space.200" rowSpace="space.100" shouldWrap>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Heading as="h1" size="large">
            Audit Command Center
          </Heading>
          <FrameworkTag framework={portfolio.policy.framework} />
        </Inline>
        <Inline space="space.100">
          <Button onClick={reevaluate} isDisabled={isBusy || portfolio.rows.length === 0} iconBefore="refresh">
            Re-evaluate all
          </Button>
          <Button appearance="primary" onClick={() => setIsChoosing(true)} isDisabled={isBusy}>
            Evaluate changes
          </Button>
        </Inline>
      </Inline>

      {progress && (
        <Stack space="space.100">
          <Text>{`Evaluating ${progress.done} of ${progress.total} changes`}</Text>
          <ProgressBar value={progress.total === 0 ? 1 : progress.done / progress.total} ariaLabel="Evaluation progress" />
        </Stack>
      )}
      {failures.length > 0 && (
        <SectionMessage appearance="warning" title="Some changes could not be evaluated">
          {failures.map((failure) => (
            <Text key={failure}>{failure}</Text>
          ))}
        </SectionMessage>
      )}

      <Metrics portfolio={portfolio} />

      <Tabs id="command-center">
        <TabList>
          <Tab>Releases</Tab>
          <Tab>Audit ledger</Tab>
          <Tab>Policy and export</Tab>
        </TabList>
        <TabPanel>
          <ReleaseTable rows={portfolio.rows} onEvaluate={() => setIsChoosing(true)} />
        </TabPanel>
        <TabPanel>
          <LedgerPanel entries={portfolio.ledger} />
        </TabPanel>
        <TabPanel>
          <PolicyPanel portfolio={portfolio} onSaved={reevaluate} />
        </TabPanel>
      </Tabs>

      <EvaluateDialog
        isOpen={isChoosing}
        onClose={() => setIsChoosing(false)}
        onChosen={(issueKeys) => {
          setIsChoosing(false);
          void evaluateAll(issueKeys);
        }}
      />
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <GlobalPage />
  </React.StrictMode>,
);
