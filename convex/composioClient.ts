import { Composio } from "@composio/core";
import { COMPOSIO_TIMEOUT_MS } from "./lib/constants";
import { withSpan } from "./lib/spans";
import type { ComposioResult } from "./lib/composioResult";

export type Toolkit = "github" | "slack";
export type ConnectionStatus =
  "ACTIVE" | "INITIATED" | "EXPIRED" | "FAILED" | "INACTIVE" | "REVOKED";

const VERSION_ENV = {
  github: "COMPOSIO_GITHUB_TOOL_VERSION",
  slack: "COMPOSIO_SLACK_TOOL_VERSION",
} as const;
const AUTH_CONFIG_ENV = {
  github: "COMPOSIO_GITHUB_AUTH_CONFIG_ID",
  slack: "COMPOSIO_SLACK_AUTH_CONFIG_ID",
} as const;

const envOrUndefined = (name: string): string | undefined => {
  const v = process.env[name];
  return v === undefined || v === "" ? undefined : v;
};

/** The only module that imports @composio/core, so tests mock the package here. */
export function createComposio(): Composio {
  const apiKey = envOrUndefined("COMPOSIO_API_KEY");
  if (!apiKey) throw new Error("COMPOSIO_API_KEY is not set");
  const toolkitVersions: Record<string, string> = {};
  for (const t of ["github", "slack"] as const) {
    const version = envOrUndefined(VERSION_ENV[t]);
    if (version) toolkitVersions[t] = version;
  }
  return new Composio({ apiKey, allowTracking: false, toolkitVersions });
}

async function execute(
  toolkit: Toolkit,
  slug: string,
  userId: string,
  connectedAccountId: string | undefined,
  args: Record<string, unknown>,
): Promise<ComposioResult> {
  const composio = createComposio();
  const version = envOrUndefined(VERSION_ENV[toolkit]);
  const res = await withSpan(`composio.${slug}`, "http.client", () =>
    composio.tools.execute(
      slug,
      {
        userId,
        ...(connectedAccountId ? { connectedAccountId } : {}),
        ...(version ? { version } : {}),
        arguments: args,
      },
      { signal: AbortSignal.timeout(COMPOSIO_TIMEOUT_MS) },
    ),
  );
  return { data: res.data, error: res.error, successful: res.successful };
}

export type Principal = { userId: string; connectedAccountId?: string };

export function createGithubIssue(
  who: Principal,
  issue: { owner: string; repo: string; title: string; body: string; labels?: string[] },
): Promise<ComposioResult> {
  const { labels, ...rest } = issue;
  return execute("github", "GITHUB_CREATE_AN_ISSUE", who.userId, who.connectedAccountId, {
    ...rest,
    ...(labels && labels.length > 0 ? { labels } : {}),
  });
}

export function listGithubIssues(
  who: Principal,
  q: { owner: string; repo: string; labels: string[] },
): Promise<ComposioResult> {
  return execute("github", "GITHUB_LIST_REPOSITORY_ISSUES", who.userId, who.connectedAccountId, {
    owner: q.owner,
    repo: q.repo,
    labels: q.labels.join(","),
    state: "all",
    per_page: 30,
  });
}

export function sendSlackMessage(
  who: Principal,
  message: { channel: string; text: string },
): Promise<ComposioResult> {
  return execute("slack", "SLACK_SEND_MESSAGE", who.userId, who.connectedAccountId, {
    channel: message.channel,
    markdown_text: message.text,
    unfurl_links: false,
  });
}

export function authConfigId(toolkit: Toolkit): string | undefined {
  return envOrUndefined(AUTH_CONFIG_ENV[toolkit]);
}

export async function createConnectLink(
  toolkit: Toolkit,
  userId: string,
  callbackUrl: string | undefined,
): Promise<{ id: string; redirectUrl: string }> {
  const configId = authConfigId(toolkit);
  if (!configId) throw new Error(`${AUTH_CONFIG_ENV[toolkit]} is not set`);
  const req = await createComposio().connectedAccounts.link(
    userId,
    configId,
    callbackUrl ? { callbackUrl } : {},
    { signal: AbortSignal.timeout(COMPOSIO_TIMEOUT_MS) },
  );
  if (!req.redirectUrl) throw new Error("Composio returned no redirect URL");
  return { id: req.id, redirectUrl: req.redirectUrl };
}

export type ConnectionSummary = { id: string; status: ConnectionStatus; reason?: string };

/** Newest first, as returned by Composio. An empty list means the user never started. */
export async function listConnections(
  toolkit: Toolkit,
  userId: string,
): Promise<ConnectionSummary[]> {
  const configId = authConfigId(toolkit);
  const res = await createComposio().connectedAccounts.list(
    { userIds: [userId], ...(configId ? { authConfigIds: [configId] } : {}) },
    { signal: AbortSignal.timeout(COMPOSIO_TIMEOUT_MS) },
  );
  return res.items.map((i) => ({
    id: i.id,
    status: i.status as ConnectionStatus,
    ...(typeof i.statusReason === "string" ? { reason: i.statusReason } : {}),
  }));
}
