import api, { route } from '@forge/api';
import { hasRiskAssessment, type AdfNode } from '../core/adf';
import type { PageEvidence } from '../core/complianceEngine';
import type { PageLink } from './jira';

const MAX_PAGES = 10;

interface PageResponse {
  id: string;
  title: string;
  status: string;
  ownerId?: string;
  body?: { atlas_doc_format?: { value: string } };
  labels?: { results?: { name: string }[] };
  _links?: { base?: string; webui?: string };
}

function parseDocument(value: string | undefined): AdfNode | undefined {
  if (!value) return undefined;
  try {
    return JSON.parse(value) as AdfNode;
  } catch {
    return undefined;
  }
}

async function readPage(link: PageLink): Promise<PageEvidence> {
  const response = await api
    .asUser()
    .requestConfluence(route`/wiki/api/v2/pages/${link.pageId}?body-format=atlas_doc_format&include-labels=true`);
  if (!response.ok) throw new Error(`Confluence returned HTTP ${response.status} for page ${link.pageId}`);
  const page = (await response.json()) as PageResponse;
  const { base, webui } = page._links ?? {};
  // Page IDs are only unique within a site, so a link to another site could match an unrelated page here.
  if (link.host && base && new URL(base).host !== link.host) {
    throw new Error(`Page ${link.pageId} is on another site`);
  }
  return {
    id: page.id,
    title: page.title,
    // Taken from Confluence, because anyone who can edit the issue can put any address in the link itself.
    url: base && webui ? `${base}${webui}` : `/wiki/pages/viewpage.action?pageId=${page.id}`,
    isCurrent: page.status === 'current',
    labels: (page.labels?.results ?? []).map((label) => label.name),
    hasRiskAssessment: hasRiskAssessment(parseDocument(page.body?.atlas_doc_format?.value)),
    ownerIds: page.ownerId ? [page.ownerId] : [],
  };
}

export async function readLinkedPages(
  links: PageLink[],
): Promise<{ pages: PageEvidence[]; unreadableReason?: string }> {
  const uniqueLinks = [...new Map(links.map((link) => [link.pageId, link])).values()];
  const checked = uniqueLinks.slice(0, MAX_PAGES);
  const results = await Promise.allSettled(checked.map(readPage));
  const pages = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));

  for (const result of results) {
    if (result.status === 'rejected') console.warn('Linked page not read:', result.reason);
  }
  const unreadCount = uniqueLinks.length - pages.length;
  return {
    pages,
    unreadableReason:
      unreadCount > 0
        ? `${unreadCount} of ${uniqueLinks.length} linked pages could not be read.`
        : undefined,
  };
}
