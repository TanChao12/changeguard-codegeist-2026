import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChangeIssue } from '../src/services/jira';
import { approvedPage, ASSIGNEE, REVIEWER, workItem } from './fixtures';

const { requestTeamworkGraph, requestJira } = vi.hoisted(() => ({
  requestTeamworkGraph: vi.fn(),
  requestJira: vi.fn(),
}));

vi.mock('@forge/api', () => ({
  default: { asUser: () => ({ requestTeamworkGraph, requestJira }) },
  route: (parts: TemplateStringsArray, ...values: string[]) => String.raw({ raw: parts }, ...values),
}));

const { describeProvenance, getPeopleContext, getRelationshipContext, queryGraph } = await import(
  '../src/services/teamworkGraph'
);

const respond = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
const items = (...keys: string[]) =>
  respond({
    data: { items: { edges: keys.map((key) => ({ node: { key, issueId: key.slice(4), summary: `Graph ${key}` } })) } },
  });
/** What the live service returns for some values of `kinds`. */
const unsupported = respond({
  errors: [
    { message: 'An operation is not implemented', extensions: { classification: 'OperationNotSupported', statusCode: 400 } },
    { message: 'Null value', extensions: { classification: 'NullValueInNonNullableField', statusCode: 500 } },
  ],
});

/** Answers the unfiltered query and, optionally, each query for one kind. */
function mockGraph(all: unknown, byKind: Record<string, unknown> = {}) {
  requestTeamworkGraph.mockImplementation(async (query: string) => {
    const kind = query.match(/kinds: \[(\w+)\]/)?.[1];
    return kind ? (byKind[kind] ?? unsupported) : all;
  });
}

function mockJira({ children = [], visible = [] }: { children?: unknown[]; visible?: unknown[] } = {}) {
  requestJira.mockImplementation(async (url: string) =>
    respond({ issues: url.includes('bulkfetch') ? visible : children }),
  );
}

const issue: ChangeIssue = {
  id: '1',
  key: 'QMS-1',
  summary: 'Raise the alarm threshold',
  assignee: ASSIGNEE,
  reviewers: [REVIEWER],
  relationships: [workItem()],
};
const jiraIssue = (key: string, category: string) => ({
  id: key.slice(4),
  key,
  fields: { summary: `Jira ${key}`, status: { name: 'Status', statusCategory: { key: category } } },
});
const NO_PEOPLE = { sharedTeams: [], pageOwners: new Map<string, string[]>() };

async function settle<T>(work: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync();
  return work;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  mockJira();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  requestTeamworkGraph.mockReset();
  requestJira.mockReset();
});

describe('queryGraph', () => {
  it.each([429, 500, 503])('retries HTTP %i and then succeeds', async (status) => {
    requestTeamworkGraph.mockResolvedValueOnce(respond({}, status)).mockResolvedValueOnce(respond({ data: { a: 1 } }));
    expect(await settle(queryGraph('query', {}))).toEqual({ ok: true, value: { a: 1 } });
    expect(requestTeamworkGraph).toHaveBeenCalledTimes(2);
  });

  it('waits longer before each retry and stops after three attempts', async () => {
    requestTeamworkGraph.mockRejectedValue(new Error('Network down'));
    const work = queryGraph('query', {});
    await vi.advanceTimersByTimeAsync(199);
    expect(requestTeamworkGraph).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(requestTeamworkGraph).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(599);
    expect(requestTeamworkGraph).toHaveBeenCalledTimes(2);
    expect(await settle(work)).toMatchObject({ ok: false, reason: 'Network down' });
    expect(requestTeamworkGraph).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['a permission error', respond({}, 403)],
    ['an unsupported operation', unsupported],
  ])('does not retry %s', async (_name, response) => {
    requestTeamworkGraph.mockResolvedValue(response);
    expect((await settle(queryGraph('query', {}))).ok).toBe(false);
    expect(requestTeamworkGraph).toHaveBeenCalledTimes(1);
  });

  it('gives up on a request that never answers, without asking again', async () => {
    requestTeamworkGraph.mockReturnValue(new Promise(() => undefined));
    expect(await settle(queryGraph('query', {}))).toEqual({
      ok: false,
      reason: 'Teamwork Graph did not answer in time',
      isTransient: false,
    });
    expect(requestTeamworkGraph).toHaveBeenCalledTimes(1);
  });
});

describe('getRelationshipContext', () => {
  it('marks links that both sources report', async () => {
    mockGraph(items('QMS-20'));
    const context = await settle(getRelationshipContext('cloud', issue));
    expect(context).toMatchObject({ graphLinkCount: 1, restLinkCount: 1, restOnlyCount: 0 });
    expect(context.relationships).toEqual([workItem({ sources: ['TEAMWORK_GRAPH', 'JIRA_REST'] })]);
    expect(describeProvenance(context, NO_PEOPLE, 0).source).toBe('TEAMWORK_GRAPH');
  });

  it('adds a blocker that only the graph knows, with its status from Jira', async () => {
    mockGraph(items('QMS-20', 'QMS-30'), { BLOCKED_BY: items('QMS-30') });
    mockJira({ visible: [jiraIssue('QMS-30', 'new')] });
    const { relationships } = await settle(getRelationshipContext('cloud', issue));
    expect(relationships).toContainEqual(
      expect.objectContaining({
        key: 'QMS-30',
        kind: 'BLOCKED_BY',
        statusCategory: 'new',
        sources: ['TEAMWORK_GRAPH'],
      }),
    );
  });

  it('is hybrid when Jira adds links that the graph does not have', async () => {
    mockGraph(items('QMS-20'));
    mockJira({ children: [jiraIssue('QMS-40', 'new')] });
    const context = await settle(getRelationshipContext('cloud', issue));
    expect(context.relationships.map((item) => [item.key, item.kind])).toEqual([
      ['QMS-20', 'BLOCKED_BY'],
      ['QMS-40', 'CHILD'],
    ]);
    expect(describeProvenance(context, NO_PEOPLE, 0)).toMatchObject({
      source: 'HYBRID',
      twgEdgesFound: 1,
      restLinksFound: 2,
    });
  });

  it('falls back to REST when the graph returns nothing', async () => {
    mockGraph(items());
    const context = await settle(getRelationshipContext('cloud', issue));
    expect(context.relationships).toEqual([workItem()]);
    expect(describeProvenance(context, NO_PEOPLE, 1)).toMatchObject({
      source: 'REST_FALLBACK',
      twgEdgesFound: 0,
      restLinksFound: 2,
      note: expect.stringContaining('returned no links'),
    });
  });

  it.each([
    ['fails', () => requestTeamworkGraph.mockRejectedValue(new Error('Graph is down')), 'Graph is down'],
    ['lacks a scope', () => requestTeamworkGraph.mockResolvedValue(respond({}, 403)), 'HTTP 403'],
  ])('falls back to REST and says why when the graph %s', async (_name, mock, reason) => {
    mock();
    const context = await settle(getRelationshipContext('cloud', issue));
    expect(context.relationships).toEqual([workItem()]);
    expect(describeProvenance(context, NO_PEOPLE, 0)).toMatchObject({
      source: 'REST_FALLBACK',
      note: expect.stringContaining(reason),
    });
  });

  it('still answers when the graph and the child search both fail', async () => {
    requestTeamworkGraph.mockRejectedValue(new Error('Graph is down'));
    requestJira.mockResolvedValue(respond({}, 500));
    expect((await settle(getRelationshipContext('cloud', issue))).relationships).toEqual([workItem()]);
  });
});

describe('getPeopleContext', () => {
  const teams = (...names: string[]) => ({ edges: names.map((name) => ({ node: { id: name, displayName: name } })) });

  it('finds shared teams and page owners in one request', async () => {
    requestTeamworkGraph.mockResolvedValue(
      respond({
        data: {
          user0: teams('Firmware', 'Alarms'),
          user1: teams('Quality', 'Alarms'),
          page0: { edges: [{ node: { accountId: REVIEWER.accountId } }] },
        },
      }),
    );
    const people = await settle(getPeopleContext('cloud', issue, [approvedPage()]));
    expect(people.sharedTeams).toEqual(['Alarms']);
    expect(people.pageOwners.get('100')).toEqual([REVIEWER.accountId]);
    expect(requestTeamworkGraph).toHaveBeenCalledTimes(1);
  });

  it('returns nothing instead of failing', async () => {
    requestTeamworkGraph.mockResolvedValue(respond({}, 403));
    expect(await settle(getPeopleContext('cloud', issue, [approvedPage()]))).toEqual(NO_PEOPLE);
  });
});
