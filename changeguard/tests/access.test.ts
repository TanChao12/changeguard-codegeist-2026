import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Runs the real action functions and services against a small fake of Jira, Confluence and storage. */
const site = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  assigneeId: 'dev-1',
  canEdit: true,
  comments: 0,
  linkUrl: '',
}));

const respond = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });

vi.mock('@forge/api', () => {
  const requestJira = async (url: string, options?: { method?: string }) => {
    if (url.includes('/mypermissions')) return respond({ permissions: { EDIT_ISSUES: { havePermission: site.canEdit } } });
    if (url.includes('/remotelink')) return respond([{ object: { url: site.linkUrl } }]);
    if (url.includes('/search/jql')) return respond({ issues: [] });
    if (url.includes('/comment') && options?.method === 'POST') {
      site.comments += 1;
      return respond({ id: '900' });
    }
    if (url.includes('/issue/QMS-1?')) {
      return respond({
        id: '1',
        key: 'QMS-1',
        names: {},
        fields: { summary: 'Raise the threshold', assignee: { accountId: site.assigneeId, displayName: 'Dana' } },
      });
    }
    return respond({}, 404);
  };
  const requestConfluence = async () =>
    respond({
      id: '100',
      title: 'Alarm procedure',
      status: 'current',
      labels: { results: [{ name: 'approved' }] },
      _links: { base: 'https://acme.atlassian.net/wiki', webui: '/spaces/QMS/pages/100' },
    });
  const requestTeamworkGraph = async () => respond({ data: {} });
  return {
    default: { asUser: () => ({ requestJira, requestConfluence, requestTeamworkGraph }) },
    route: (parts: TemplateStringsArray, ...values: string[]) => String.raw({ raw: parts }, ...values),
  };
});

vi.mock('@forge/kvs', () => ({
  WhereConditions: { beginsWith: (prefix: string) => prefix },
  kvs: {
    get: async (key: string) => site.store.get(key),
    set: async (key: string, value: unknown) => void site.store.set(key, value),
    query: () => {
      let prefix = '';
      const query = {
        where: (_field: string, value: string) => ((prefix = value), query),
        limit: () => query,
        cursor: () => query,
        getMany: async () => ({
          results: [...site.store].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => ({ key, value })),
        }),
      };
      return query;
    },
  },
}));

const actions = await import('../src/index');
const REVIEWER = { principal: { accountId: 'qa-1' }, installContext: 'ari:cloud:jira::site/cloud-1' };
const ledgerSize = () => [...site.store.keys()].filter((key) => key.startsWith('ledger:entry:')).length;

beforeEach(() => {
  site.store.clear();
  site.assigneeId = 'dev-1';
  site.canEdit = true;
  site.comments = 0;
  site.linkUrl = 'https://acme.atlassian.net/wiki/spaces/QMS/pages/100';
});

describe('attesting', () => {
  it('records the user of the invocation, not one named in the payload', async () => {
    const payload = { issueKey: 'QMS-1', accountId: 'someone-else', note: 'Reviewed' };
    expect(await actions.logComplianceAttestation(payload, REVIEWER)).toMatchObject({ ok: true, sequence: 1 });
    expect(site.store.get('ledger:entry:00000001')).toMatchObject({ actorAccountId: 'qa-1', note: 'Reviewed' });
  });

  it('is refused for the assignee', async () => {
    site.assigneeId = 'qa-1';
    const result = await actions.logComplianceAttestation({ issueKey: 'QMS-1' }, REVIEWER);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('You are the assignee') });
    expect(ledgerSize()).toBe(0);
  });

  it('is refused for someone who can only view the issue', async () => {
    site.canEdit = false;
    const result = await actions.logComplianceAttestation({ issueKey: 'QMS-1' }, REVIEWER);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('permission to edit') });
    expect(ledgerSize()).toBe(0);
  });

  it('is refused without a signed-in user', async () => {
    const result = await actions.logComplianceAttestation({ issueKey: 'QMS-1' }, { installContext: REVIEWER.installContext });
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('Sign in') });
    expect(ledgerSize()).toBe(0);
  });
});

describe('read actions', () => {
  it('cannot be turned into a write by the payload', async () => {
    for (const moduleKey of ['log-compliance-attestation', 'post-remediation-checklist']) {
      const payload = { issueKey: 'QMS-1', context: { cloudId: 'cloud-1', moduleKey } };
      expect(await actions.analyzeChangeContext(payload, REVIEWER)).toMatchObject({ ok: true, issueKey: 'QMS-1' });
      expect(await actions.verifyAuditLedger(payload, REVIEWER)).toMatchObject({ ok: true });
    }
    expect(ledgerSize()).toBe(0);
    expect(site.comments).toBe(0);
  });

  it('do not say more than "no access" about an issue the user cannot see', async () => {
    const result = await actions.analyzeChangeContext({ issueKey: 'SECRET-1' }, REVIEWER);
    expect(result).toEqual({ ok: false, message: 'SECRET-1 does not exist, or you do not have access to it.' });
  });
});

describe('linked pages', () => {
  const specGate = async () => {
    const result = (await actions.analyzeChangeContext({ issueKey: 'QMS-1' }, REVIEWER)) as unknown as {
      gates: { result: string }[];
    };
    return result.gates[0]?.result;
  };

  it('count when they are on this site', async () => {
    expect(await specGate()).toBe('PASS');
  });

  it('do not count when another site has a page with the same ID', async () => {
    site.linkUrl = 'https://other.atlassian.net/wiki/spaces/QMS/pages/100';
    expect(await specGate()).toBe('UNKNOWN');
  });
});
