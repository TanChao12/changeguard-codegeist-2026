/**
 * Seeds the demo workspace "CardioPulse Firmware v2.4": one Jira project, one Confluence space, 3 pages and 6 changes.
 *
 * Run it with Node 24 and an API token of a site administrator (https://id.atlassian.com/manage-profile/security/api-tokens):
 *
 *   $env:ATLASSIAN_SITE = 'https://your-site.atlassian.net'
 *   $env:ATLASSIAN_EMAIL = 'you@example.com'
 *   $env:ATLASSIAN_API_TOKEN = '<token>'
 *   node scripts/seed-demo-data.ts
 *
 * Running it again creates no duplicates. It puts the seeded issues back into the state described here: description,
 * assignee, status, linked pages and blocker. Use that to reset the demo after a rehearsal. It does not delete comments,
 * and it cannot touch the ChangeGuard ledger: attestations are recorded by a person in the app, never by this script.
 *
 * No score is written anywhere. ChangeGuard computes every score from the evidence created here.
 */

interface AdfNode {
  type: string;
  attrs?: Record<string, unknown>;
  text?: string;
  marks?: { type: string }[];
  content?: AdfNode[];
}

interface Response {
  status: number;
  body: any;
}

/** Sends one request to the site. The path starts with a slash. */
type Send = (method: string, path: string, body?: unknown) => Promise<Response>;

type PageId = 'SOP-104' | 'RISK-240' | 'REL-240';

interface ChangeSeed {
  summary: string;
  assignee: string;
  reviewer?: string;
  priority: string;
  status: string;
  pages: PageId[];
  description: AdfNode[];
}

const PROJECT = { key: 'CHG', name: 'CardioPulse Change Control' };
const SPACE = { key: 'CPQMS', name: 'CardioPulse QMS' };
const LABELS = ['cardiopulse', 'firmware-v2-4', 'change-control'];

const text = (value: string, isStrong = false): AdfNode => ({
  type: 'text',
  text: value,
  ...(isStrong ? { marks: [{ type: 'strong' }] } : {}),
});
const p = (...parts: (string | AdfNode)[]): AdfNode => ({
  type: 'paragraph',
  content: parts.map((part) => (typeof part === 'string' ? text(part) : part)),
});
const h = (level: number, value: string): AdfNode => ({ type: 'heading', attrs: { level }, content: [text(value)] });
const list = (type: 'bulletList' | 'orderedList', items: string[]): AdfNode => ({
  type,
  content: items.map((item) => ({ type: 'listItem', content: [p(item)] })),
});
const bullets = (...items: string[]) => list('bulletList', items);
const steps = (...items: string[]) => list('orderedList', items);
const panel = (panelType: 'info' | 'note' | 'success' | 'warning', value: string): AdfNode => ({
  type: 'panel',
  attrs: { panelType },
  content: [p(value)],
});
const table = (head: string[], ...rows: string[][]): AdfNode => ({
  type: 'table',
  content: [
    { type: 'tableRow', content: head.map((value) => ({ type: 'tableHeader', attrs: {}, content: [p(text(value, true))] })) },
    ...rows.map((row) => ({
      type: 'tableRow',
      content: row.map((value) => ({ type: 'tableCell', attrs: {}, content: [p(value)] })),
    })),
  ],
});

/**
 * Only SOP-104 has an approval label, because it is the approved procedure that the changes are made under.
 * Only RISK-240 has a "Risk Analysis" section. SOP-104 must not get one, or it would count as risk evidence for every
 * change that links to it.
 */
const PAGES: Record<PageId, { title: string; labels: string[]; content: AdfNode[] }> = {
  'SOP-104': {
    title: 'SOP-104: Firmware Change Control & Validation Procedure (Approved v3.2)',
    labels: ['approved', 'sop', 'iso-13485'],
    content: [
      panel('success', 'Approved, version 3.2. Effective 1 October 2026. Next periodic review: October 2027.'),
      table(
        ['Document', 'Owner', 'Applies to'],
        ['SOP-104, version 3.2', 'Quality Assurance', 'All CardioPulse firmware from v2.0'],
      ),
      h(2, 'Purpose'),
      p(
        'This procedure defines how changes to CardioPulse firmware are requested, evaluated, verified, reviewed and released. It covers design changes under ISO 13485:2016 clause 7.3.9 and software maintenance under IEC 62304 clause 6.',
      ),
      h(2, 'Scope'),
      p(
        'The procedure applies to every change that alters firmware behaviour, alarm limits, communication security, stored clinical data or labelling. Changes to development tools that do not affect the released binary are out of scope.',
      ),
      h(2, 'Roles'),
      table(
        ['Role', 'Responsibility'],
        ['Change owner', 'Makes the change and collects its evidence. Is the assignee of the Jira change.'],
        ['Independent reviewer', 'Checks the evidence. Must not be the change owner.'],
        ['Quality Assurance', 'Confirms that the record is complete and attests to it before release.'],
        ['Regulatory Affairs', 'Decides whether the change needs a notification to an authority.'],
      ),
      h(2, 'Procedure'),
      steps(
        'Open a change in the CHG project. State what changes, why, and which firmware modules are affected.',
        'Link this procedure and the entry in the risk management file that covers the change.',
        'Link every work item that has to be finished first as a blocker.',
        'Verify the change against its acceptance criteria and attach the results.',
        'Name an independent reviewer. The reviewer confirms that the evidence supports the change.',
        'After every gap is closed, a person other than the change owner attests to the evidence.',
      ),
      h(2, 'Acceptance criteria for release'),
      bullets(
        'All verification tests pass on the release candidate build.',
        'No blocking work item is open.',
        'The risk management file covers the change, and the residual risk is accepted.',
        'The review and the attestation were made by people other than the change owner.',
      ),
      h(2, 'Revision history'),
      table(
        ['Version', 'Date', 'Change'],
        ['3.2', '1 October 2026', 'Added the attestation step and the rule for open blockers'],
        ['3.1', '12 March 2026', 'Added cybersecurity changes to the scope'],
        ['3.0', '4 September 2025', 'Rewritten for the v2 firmware platform'],
      ),
    ],
  },
  'RISK-240': {
    title: 'RISK-240: CardioPulse v2.4 Failure Mode & Effects Analysis (FMEA)',
    labels: ['risk-management-file', 'fmea', 'iso-14971'],
    content: [
      panel('info', 'Risk management file for CardioPulse firmware v2.4, prepared according to ISO 14971:2019.'),
      h(2, 'Scope'),
      p(
        'This analysis covers the failure modes introduced or changed by firmware v2.4: telemetry encryption, optical heart-rate calibration, battery alerts, and clinical warning labels.',
      ),
      h(2, 'Risk Analysis'),
      p(
        'Severity (S), occurrence (O) and detection (D) are rated from 1 to 10. The risk priority number (RPN) is their product. An RPN above 100 requires a further control before release.',
      ),
      table(
        ['ID', 'Failure mode', 'Effect on patient or clinician', 'S', 'O', 'D', 'RPN'],
        ['FM-01', 'Telemetry session fails to negotiate AES-256-GCM', 'Remote monitoring data is delayed', '7', '3', '4', '84'],
        ['FM-02', 'Nonce is reused after a device restart', 'Telemetry could be read or altered', '9', '2', '5', '90'],
        ['FM-03', 'Heart-rate threshold is calibrated too low', 'False bradycardia alerts, alarm fatigue', '6', '4', '3', '72'],
        ['FM-04', 'Battery alert is raised too late', 'Therapy could stop before replacement', '9', '2', '3', '54'],
        ['FM-05', 'Warning label is translated incorrectly', 'Clinician misreads a contraindication', '8', '2', '4', '64'],
      ),
      h(2, 'Risk controls'),
      bullets(
        'FM-01: The device retries with a fresh session and stores up to 72 hours of readings locally.',
        'FM-02: The nonce counter is kept in non-volatile memory and checked at start-up.',
        'FM-03: The new threshold is verified against the reference ECG data set.',
        'FM-04: The alert threshold rises from 15% to 20%, which adds about 9 days of warning.',
        'FM-05: Each translation is checked by a second clinical translator.',
      ),
      h(2, 'Residual risk'),
      p('Every RPN is below the action limit of 100 with the controls in place. FM-01 and FM-02 depend on the penetration test of the telemetry module.'),
    ],
  },
  'REL-240': {
    title: 'REL-240: Q4 Clinical Release Readiness Sign-off Log',
    labels: ['release-readiness', 'firmware-v2-4'],
    content: [
      panel('note', 'Working log for the release board. ChangeGuard in Jira shows the current readiness of each change.'),
      h(2, 'Release'),
      table(
        ['Item', 'Value'],
        ['Product', 'CardioPulse firmware v2.4'],
        ['Release type', 'Clinical release, Q4 2026'],
        ['Procedure', 'SOP-104, version 3.2'],
        ['Risk file', 'RISK-240'],
      ),
      h(2, 'Changes in this release'),
      table(
        ['Change', 'Scope', 'Function that signs'],
        ['CHG-1', 'Telemetry encryption cipher', 'Cybersecurity and QA'],
        ['CHG-2', 'Penetration test report', 'Cybersecurity'],
        ['CHG-3', 'Heart-rate sensor calibration', 'Clinical Engineering and QA'],
        ['CHG-4', 'Battery depletion alert', 'QA'],
        ['CHG-5', 'Clinical warning labels', 'Regulatory Affairs and QA'],
        ['CHG-6', 'Audit log archive', 'IT Quality'],
      ),
      h(2, 'Go or no-go criteria'),
      bullets(
        'Every change in the list is audit ready in ChangeGuard.',
        'The ledger chain verifies, and its head hash is written in the board minutes.',
        'Regulatory Affairs has confirmed the EU MDR label set.',
      ),
      h(2, 'Board meetings'),
      table(
        ['Date', 'Outcome'],
        ['8 December 2026', 'Scope frozen at six changes'],
        ['15 December 2026', 'Release held until the penetration test report is complete'],
      ),
    ],
  },
};

const CHANGES: ChangeSeed[] = [
  {
    // Demo ticket. It misses the risk file, a reviewer and an attestation, and CHG-2 blocks it.
    summary: 'Update pacemaker telemetry encryption cipher to AES-256-GCM',
    assignee: 'Mitch Davis',
    priority: 'Highest',
    status: 'In Progress',
    pages: ['SOP-104'],
    description: [
      p('Replace AES-128-CBC with AES-256-GCM for telemetry between the implant, the bedside monitor and the clinician portal.'),
      h(2, 'Reason'),
      p('The current cipher does not authenticate messages. GCM protects telemetry against tampering as well as against reading.'),
      h(2, 'Affected modules'),
      bullets('Telemetry radio driver', 'Session key exchange', 'Bedside monitor gateway'),
      h(2, 'Acceptance criteria'),
      bullets(
        'All sessions negotiate AES-256-GCM. Older ciphers are refused.',
        'Pairing takes no longer than 3 seconds.',
        'Battery use rises by less than 1% per year.',
      ),
    ],
  },
  {
    summary: 'Complete IEC 62304 penetration test report for telemetry module',
    assignee: 'Kevin Campbell',
    priority: 'High',
    status: 'In Progress',
    pages: ['SOP-104'],
    description: [
      p('Finish the penetration test of the telemetry module and publish the report. The cipher change cannot be released without it.'),
      h(2, 'Open work'),
      bullets('Replay attack against the pairing handshake', 'Nonce handling after a power loss', 'Report review by Cybersecurity'),
    ],
  },
  {
    summary: 'Calibration threshold adjustment for optical heart-rate sensor',
    assignee: 'Ada Isadora',
    priority: 'High',
    status: 'In Progress',
    pages: ['SOP-104', 'RISK-240'],
    description: [
      p('Raise the signal quality threshold of the optical heart-rate sensor from 0.62 to 0.70 to reduce false bradycardia alerts.'),
      h(2, 'Verification'),
      p('False alerts fell from 4.1 to 1.3 per patient-month on the reference ECG data set. No true event was missed.'),
    ],
  },
  {
    summary: 'Update battery depletion alert threshold from 15% to 20%',
    assignee: 'Ryan Lee',
    reviewer: 'Jennifer Evans',
    priority: 'Medium',
    status: 'In Progress',
    pages: ['SOP-104', 'RISK-240'],
    description: [
      p('Raise the first battery depletion alert from 15% to 20% remaining capacity, so that clinics have more time to plan a replacement.'),
      h(2, 'Verification'),
      p('The alert fired at 20% (plus or minus 0.4%) on all 12 bench units. The 10% and 5% alerts did not change.'),
    ],
  },
  {
    summary: 'Localize clinical warning labels for EU MDR compliance',
    assignee: 'Emma Paris',
    reviewer: 'Cassi Owens',
    priority: 'Medium',
    status: 'In Progress',
    pages: ['SOP-104', 'RISK-240'],
    description: [
      p('Provide the clinical warning labels in German, French, Italian, Spanish and Polish, as Regulation (EU) 2017/745 requires for the markets of this release.'),
      h(2, 'Verification'),
      p('A second clinical translator checked each language. The label layout was confirmed on the 7-inch and 10-inch monitors.'),
    ],
  },
  {
    // The risk evidence is in the description and no page is linked, so only the procedure and the attestation are missing.
    summary: 'Migrate audit log archival storage to encrypted partition',
    assignee: 'Max Taylor',
    reviewer: 'Alana Grant',
    priority: 'Medium',
    status: 'Selected for Development',
    pages: [],
    description: [
      p('Move archived audit logs of the bedside monitor to an encrypted partition with a separate key.'),
      h(2, 'Risk Assessment'),
      p('A failed migration could make archived logs unreadable. Severity is moderate and probability is low. The old partition stays read-only for 30 days, and a checksum comparison confirms every file before it is removed.'),
    ],
  },
];

/** The first change is blocked by the second. */
const BLOCKER = { blocked: 0, blocker: 1 };

export async function seed(send: Send, site: string, log: (line: string) => void) {
  async function call(method: string, path: string, body?: unknown, accepted: number[] = []): Promise<Response> {
    const response = await send(method, path, body);
    const isOk = response.status >= 200 && response.status < 300;
    if (!isOk && !accepted.includes(response.status)) {
      throw new Error(`${method} ${path} returned HTTP ${response.status}: ${JSON.stringify(response.body).slice(0, 500)}`);
    }
    return response;
  }

  async function findAccount(name: string): Promise<string> {
    const { body } = await call('GET', `/rest/api/3/user/search?query=${encodeURIComponent(name)}`);
    const user = body.find((candidate: any) => candidate.displayName === name && candidate.active);
    if (!user) throw new Error(`No active user is named "${name}". Change the names in CHANGES to people of this site.`);
    return user.accountId;
  }

  async function ensureProject(): Promise<void> {
    const { status, body } = await call('GET', `/rest/api/3/project/${PROJECT.key}`, undefined, [404]);
    if (status !== 404) {
      if (body.name !== PROJECT.name) {
        throw new Error(`Project ${PROJECT.key} already exists as "${body.name}". Nothing was changed.`);
      }
      return log(`Project ${PROJECT.key}: exists`);
    }
    const me = await call('GET', '/rest/api/3/myself');
    await call('POST', '/rest/api/3/project', {
      ...PROJECT,
      description: 'Change control for CardioPulse firmware under ISO 13485. Fictional demo data for ChangeGuard.',
      projectTypeKey: 'software',
      projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic',
      leadAccountId: me.body.accountId,
      assigneeType: 'UNASSIGNED',
    });
    log(`Project ${PROJECT.key}: created`);
  }

  /** Reads by key instead of searching, because the search index lags behind a recent run. */
  async function findIssues(): Promise<Map<string, string>> {
    const keys = Array.from({ length: 50 }, (_, index) => `${PROJECT.key}-${index + 1}`);
    const { body } = await call('POST', '/rest/api/3/issue/bulkfetch', { issueIdsOrKeys: keys, fields: ['summary'] });
    return new Map((body.issues ?? []).map((issue: any) => [issue.fields.summary, issue.key]));
  }

  async function setStatus(key: string, target: string): Promise<void> {
    const { body } = await call('GET', `/rest/api/3/issue/${key}?fields=status`);
    if (body.fields.status.name === target) return;
    const { body: options } = await call('GET', `/rest/api/3/issue/${key}/transitions`);
    const transition = options.transitions.find((candidate: any) => candidate.to.name === target);
    if (!transition) throw new Error(`${key} cannot move to "${target}".`);
    await call('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: transition.id } });
  }

  async function ensureIssue(change: ChangeSeed, existing: Map<string, string>): Promise<string> {
    const fields = {
      summary: change.summary,
      description: { type: 'doc', version: 1, content: [...change.description] },
      labels: LABELS,
      priority: { name: change.priority },
      assignee: { accountId: await findAccount(change.assignee) },
    };
    if (change.reviewer) {
      const mention = { type: 'mention', attrs: { id: await findAccount(change.reviewer), text: `@${change.reviewer}` } };
      fields.description.content.push(p('Reviewer: ', mention));
    }

    let key = existing.get(change.summary);
    const action = key ? 'reset' : 'created';
    if (key) {
      await call('PUT', `/rest/api/3/issue/${key}?notifyUsers=false`, { fields });
    } else {
      const { body } = await call('POST', '/rest/api/3/issue', {
        fields: { ...fields, project: { key: PROJECT.key }, issuetype: { name: 'Task' } },
      });
      key = body.key as string;
    }
    await setStatus(key, change.status);
    log(`${key}: ${action}`);
    return key;
  }

  async function ensureBlocker(blocked: string, blocker: string): Promise<void> {
    const { body } = await call('GET', `/rest/api/3/issue/${blocked}?fields=issuelinks`);
    const isLinked = body.fields.issuelinks.some(
      (link: any) => link.type.name === 'Blocks' && link.inwardIssue?.key === blocker,
    );
    if (isLinked) return log(`${blocker} blocks ${blocked}: exists`);
    await call('POST', '/rest/api/3/issueLink', {
      type: { name: 'Blocks' },
      inwardIssue: { key: blocker },
      outwardIssue: { key: blocked },
    });
    log(`${blocker} blocks ${blocked}: created`);
  }

  async function ensureSpace(): Promise<string> {
    const find = async () => (await call('GET', `/wiki/api/v2/spaces?keys=${SPACE.key}`)).body.results[0];
    const space = await find();
    if (space) {
      if (space.name !== SPACE.name) throw new Error(`Space ${SPACE.key} already exists as "${space.name}".`);
      log(`Space ${SPACE.key}: exists`);
      return space.id;
    }
    const { body } = await call('POST', '/wiki/rest/api/space', {
      ...SPACE,
      description: {
        plain: { value: 'Quality documents for CardioPulse. Fictional demo data for ChangeGuard.', representation: 'plain' },
      },
    });
    log(`Space ${SPACE.key}: created`);
    return String(body.id);
  }

  async function ensurePage(id: PageId, spaceId: string): Promise<{ pageId: string; url: string }> {
    const { title, labels, content } = PAGES[id];
    const value = JSON.stringify({ type: 'doc', version: 1, content });
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(title + value));
    const revision = [...new Uint8Array(digest)].slice(0, 6).map((byte) => byte.toString(16).padStart(2, '0')).join('');
    // Confluence rewrites the stored content, so the version message records which revision was written.
    const message = `Demo content ${revision}`;
    const page = { spaceId, status: 'current', title, body: { representation: 'atlas_doc_format', value } };

    const found = await call('GET', `/wiki/api/v2/pages?space-id=${spaceId}&title=${encodeURIComponent(title)}`);
    let current = found.body.results[0];
    let action = 'exists';
    if (!current) {
      current = (await call('POST', '/wiki/api/v2/pages', page)).body;
      action = 'created';
    }
    if (current.version.message !== message) {
      await call('PUT', `/wiki/api/v2/pages/${current.id}`, {
        ...page,
        id: current.id,
        version: { number: current.version.number + 1, message },
      });
      if (action === 'exists') action = 'updated';
    }
    await call(
      'POST',
      `/wiki/rest/api/content/${current.id}/label`,
      labels.map((name) => ({ prefix: 'global', name })),
    );
    const url = `${site}/wiki/spaces/${SPACE.key}/pages/${current.id}`;
    log(`${id}: ${action} ${url}`);
    return { pageId: current.id, url };
  }

  /** The ID that Jira uses for its link to Confluence. With it, Jira shows the link as a Confluence page. */
  async function findConfluenceLinkId(): Promise<string | undefined> {
    const { status, body } = await call('GET', '/rest/applinks/latest/listApplicationlinks', undefined, [401, 403, 404]);
    return status === 200
      ? body.list.find((entry: any) => entry.application.typeId === 'confluence')?.application.id
      : undefined;
  }

  async function setLinkedPages(key: string, wanted: { pageId: string; title: string }[], appId?: string): Promise<void> {
    const { body: links } = await call('GET', `/rest/api/3/issue/${key}/remotelink`);
    const pageIdOf = (link: any) => link.object.url.match(/\/wiki\/.*(?:pageId=|\/pages\/)(\d+)/)?.[1];
    for (const link of links) {
      const pageId = pageIdOf(link);
      if (pageId && !wanted.some((page) => page.pageId === pageId)) {
        await call('DELETE', `/rest/api/3/issue/${key}/remotelink/${link.id}`);
      }
    }
    for (const { pageId, title } of wanted) {
      if (links.some((link: any) => pageIdOf(link) === pageId)) continue;
      const url = `${site}/wiki/pages/viewpage.action?pageId=${pageId}`;
      await call('POST', `/rest/api/3/issue/${key}/remotelink`, {
        globalId: appId ? `appId=${appId}&pageId=${pageId}` : url,
        ...(appId ? { application: { type: 'com.atlassian.confluence', name: 'Confluence' } } : {}),
        relationship: 'Wiki Page',
        object: { url, title },
      });
    }
    log(`${key}: ${wanted.length} linked pages`);
  }

  await ensureProject();
  const existing = await findIssues();
  const keys: string[] = [];
  for (const change of CHANGES) keys.push(await ensureIssue(change, existing));
  await ensureBlocker(keys[BLOCKER.blocked]!, keys[BLOCKER.blocker]!);

  const spaceId = await ensureSpace();
  const pages = {} as Record<PageId, { pageId: string; url: string }>;
  for (const id of Object.keys(PAGES) as PageId[]) pages[id] = await ensurePage(id, spaceId);

  const appId = await findConfluenceLinkId();
  for (const [index, change] of CHANGES.entries()) {
    const wanted = change.pages.map((id) => ({ pageId: pages[id].pageId, title: PAGES[id].title }));
    await setLinkedPages(keys[index]!, wanted, appId);
  }

  return {
    issues: CHANGES.map((change, index) => ({ key: keys[index]!, summary: change.summary, url: `${site}/browse/${keys[index]}` })),
    pages: Object.entries(pages).map(([id, page]) => ({ id, url: page.url })),
  };
}

function sendWithToken(site: string, email: string, token: string): Send {
  const authorization = `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;
  return async (method, path, body) => {
    const response = await fetch(`${site}${path}`, {
      method,
      headers: { Authorization: authorization, Accept: 'application/json', 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const answer = await response.text();
    try {
      return { status: response.status, body: answer ? JSON.parse(answer) : undefined };
    } catch {
      return { status: response.status, body: answer };
    }
  };
}

if (typeof process !== 'undefined' && process.argv[1]?.endsWith('seed-demo-data.ts')) {
  const { ATLASSIAN_SITE, ATLASSIAN_EMAIL, ATLASSIAN_API_TOKEN } = process.env;
  if (!ATLASSIAN_SITE || !ATLASSIAN_EMAIL || !ATLASSIAN_API_TOKEN) {
    console.error('Set ATLASSIAN_SITE, ATLASSIAN_EMAIL and ATLASSIAN_API_TOKEN first. See the top of this file.');
    process.exit(1);
  }
  const site = new URL(ATLASSIAN_SITE).origin;
  const result = await seed(sendWithToken(site, ATLASSIAN_EMAIL, ATLASSIAN_API_TOKEN), site, console.log);
  console.log(JSON.stringify(result, null, 2));
}
