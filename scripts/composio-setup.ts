/* Creates or reuses Composio-managed auth configs for GitHub and Slack, then prints
 * their ids and latest toolkit versions. Reads COMPOSIO_API_KEY from the environment.
 * With --apply it also sets the Convex env vars (needs CONVEX_DEPLOY_KEY) and, when
 * COMPOSIO_LINK_USER_ID is set, prints one-time OAuth connect links. Prints no secrets. */
import { execFileSync } from "node:child_process";
import { Composio } from "@composio/core";

const apiKey = process.env.COMPOSIO_API_KEY;
if (!apiKey) throw new Error("COMPOSIO_API_KEY is not set");
const composio = new Composio({ apiKey, allowTracking: false });
const apply = process.argv.includes("--apply");
const linkUser = process.env.COMPOSIO_LINK_USER_ID;

const setEnv = (name: string, value: string) => {
  execFileSync("npx", ["convex", "env", "set", name, "--", value], { stdio: "ignore" });
};

for (const toolkit of ["github", "slack"] as const) {
  const upper = toolkit.toUpperCase();
  const existing = await composio.authConfigs.list({ toolkit });
  let id = existing.items.find((c) => c.isComposioManaged && c.status !== "DISABLED")?.id;
  if (!id) {
    const created = await composio.authConfigs.create(toolkit, {
      type: "use_composio_managed_auth",
      name: `driftwatch-${toolkit}`,
    });
    id = created.id;
  }
  const tk = await composio.toolkits.get(toolkit);
  const version = tk.meta?.availableVersions?.[0];
  console.log(`${toolkit}: authConfigId=${id} version=${version ?? "unknown"}`);
  if (apply) {
    setEnv(`COMPOSIO_${upper}_AUTH_CONFIG_ID`, id);
    if (version) setEnv(`COMPOSIO_${upper}_TOOL_VERSION`, version);
  }
  if (linkUser) {
    const req = await composio.connectedAccounts.link(linkUser, id, {});
    console.log(`${toolkit}: link=${req.redirectUrl}`);
  }
}
