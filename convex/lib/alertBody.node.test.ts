import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import {
  GITHUB_BODY_MAX,
  GITHUB_TITLE_MAX,
  SLACK_TEXT_MAX,
  fenceFor,
  githubBody,
  githubTitle,
  redactTokens,
  safeUrl,
  slackChannel,
  slackText,
  splitRepo,
  stripControl,
  type AlertContext,
} from "./alertBody";

const ctx = (
  over: Partial<AlertContext> = {},
  change: Partial<AlertContext["change"]> = {},
): AlertContext => ({
  attempt: 1,
  change: {
    _id: "chg123" as Id<"changes">,
    siteName: "Example Docs",
    pageUrl: "https://docs.example.com/changelog",
    severity: "high",
    title: "Removed v1 endpoint",
    summary: "The v1 endpoint is gone.",
    detectedAt: Date.UTC(2026, 11, 15, 10, 0, 0),
    ...change,
  },
  items: [
    {
      kind: "breaking",
      severity: "high",
      title: "Removed v1 endpoint",
      evidenceQuote: "v1 is removed",
      suggestedFix: "Use v2",
    },
  ],
  diffPreview: "-old line\n+new line",
  migrationLinks: [{ url: "https://docs.example.com/migrate", title: "Migrate" }],
  channel: {
    type: "github",
    target: "me/repo",
    composioUserId: "dw_x",
    connectedAccountId: "ca_1",
  },
  changeUrl: "https://app.example.com/changes/chg123",
  ...over,
});

describe("stripControl", () => {
  it("keeps newline and tab, drops other control characters", () => {
    expect(stripControl("a\u0000b\u0007c\td\ne\u007ff\u0085")).toBe("abc\td\nef");
  });
});

describe("githubTitle", () => {
  it("formats the title and caps it at 120 characters", () => {
    expect(githubTitle(ctx())).toBe("[Driftwatch] Example Docs: Removed v1 endpoint");
    const long = githubTitle(ctx({}, { title: "x".repeat(300) }));
    expect(long).toHaveLength(GITHUB_TITLE_MAX);
    expect(long.endsWith("\u2026")).toBe(true);
  });
  it("collapses newlines and control characters", () => {
    expect(githubTitle(ctx({}, { title: "a\n\u0000b" }))).toBe("[Driftwatch] Example Docs: a b");
  });
});

describe("githubBody", () => {
  it("includes the required sections and the dedupe marker", () => {
    const body = githubBody(ctx());
    expect(body).toContain("**Severity:** High");
    expect(body).toContain("https://docs.example.com/changelog");
    expect(body).toContain("2026-12-15T10:00:00.000Z");
    expect(body).toContain("The v1 endpoint is gone.");
    expect(body).toContain("```diff\n-old line\n+new line\n```");
    expect(body).toContain("> v1 is removed");
    expect(body).toContain("Use v2");
    expect(body).toContain("[Migrate](https://docs.example.com/migrate)");
    expect(body).toContain("<!-- driftwatch:chg123 -->");
  });
  it("uses a longer fence when the diff contains backticks", () => {
    const body = githubBody(ctx({ diffPreview: "+```js\n+x\n+```" }));
    expect(body).toContain("````diff");
    expect(fenceFor("`````")).toBe("``````");
  });
  it("keeps only 40 diff lines and stays within the cap, marker included", () => {
    const diff = Array.from({ length: 200 }, (_, i) => `+line ${i} ${"y".repeat(80)}`).join("\n");
    const body = githubBody(ctx({ diffPreview: diff }));
    expect(body.length).toBeLessThanOrEqual(GITHUB_BODY_MAX);
    expect(body).not.toContain("+line 40 ");
    expect(body).toContain("+line 0 ");
    expect(body).toContain("<!-- driftwatch:chg123 -->");
  });
  it("neutralizes html, mentions, control characters and bad links in scraped text", () => {
    const body = githubBody(
      ctx(
        {
          migrationLinks: [
            { url: "javascript:alert(1)", title: "bad" },
            { url: "data:text/html,x", title: "bad2" },
            { url: "https://ok.dev/a)b", title: "[x](y)" },
          ],
        },
        { summary: "<script>alert(1)</script> @octocat <!here> @channel\u0000" },
      ),
    );
    expect(body).not.toContain("<script>");
    expect(body).toContain("&lt;script&gt;");
    expect(body).not.toMatch(/@octocat/);
    expect(body).not.toContain("<!here>");
    expect(body).not.toContain("@channel");
    expect(body).not.toContain("\u0000");
    expect(body).not.toContain("javascript:");
    expect(body).not.toContain("data:text");
    expect(body).toContain("https://ok.dev/a%29b");
  });
  it("omits the diff when nothing fits, never the footer", () => {
    const body = githubBody(
      ctx({
        items: [
          {
            kind: "breaking",
            severity: "high",
            title: "t",
            evidenceQuote: "q".repeat(9000),
            suggestedFix: "f".repeat(9000),
          },
        ],
        diffPreview: "+x",
      }),
    );
    expect(body.length).toBeLessThanOrEqual(GITHUB_BODY_MAX);
    expect(body).toContain("<!-- driftwatch:chg123 -->");
  });
});

describe("slackText", () => {
  it("is short and has no broadcast mentions or raw html", () => {
    const text = slackText(
      ctx({}, { summary: "@channel <!everyone> <b>hi</b> & <@U123> @here " + "z".repeat(5000) }),
    );
    expect(text.length).toBeLessThanOrEqual(SLACK_TEXT_MAX);
    expect(text).not.toMatch(/@channel|@here|<!/);
    expect(text).not.toContain("<b>");
    expect(text).not.toContain("<@U123>");
    expect(text).toContain("&lt;b&gt;");
    expect(text).toContain("&amp;");
    expect(text).toContain("[View in Driftwatch](https://app.example.com/changes/chg123)");
    expect(text).toContain("Severity: High");
  });
  it("formats site, page, severity, summary, diff excerpt and link", () => {
    const text = slackText(ctx());
    expect(text).toContain("**Removed v1 endpoint**");
    expect(text).toContain("Example Docs \u00b7 Severity: High");
    expect(text).toContain("Page: https://docs.example.com/changelog");
    expect(text).toContain("The v1 endpoint is gone.");
    expect(text).toContain("```diff\n-old line\n+new line\n```");
  });
  it("drops the diff rather than overflow the limit", () => {
    const text = slackText(ctx({ diffPreview: "+x".repeat(600) }, { summary: "s".repeat(990) }));
    expect(text.length).toBeLessThanOrEqual(SLACK_TEXT_MAX);
    expect(text).toContain("View in Driftwatch");
  });
});

describe("helpers", () => {
  it("splits repos and strips the Slack # prefix", () => {
    expect(splitRepo("me/my.repo")).toEqual({ owner: "me", repo: "my.repo" });
    expect(slackChannel("#general")).toBe("general");
    expect(slackChannel("C0ABC12345")).toBe("C0ABC12345");
    const map = "driftwatch-alerts=C0CSU2XHY4F, other=C9";
    expect(slackChannel("#driftwatch-alerts", map)).toBe("C0CSU2XHY4F");
    expect(slackChannel("driftwatch-alerts", map)).toBe("C0CSU2XHY4F");
    expect(slackChannel("C0CSU2XHY4F", map)).toBe("C0CSU2XHY4F");
    expect(slackChannel("#unmapped", map)).toBe("unmapped");
  });
  it("redacts token shapes", () => {
    expect(redactTokens("x ghp_abcdef1234 y xoxb-123-abc Bearer abc.def")).toBe(
      "x [redacted] y [redacted] [redacted]",
    );
  });
  it("accepts only http and https urls", () => {
    expect(safeUrl("ftp://x.dev")).toBeUndefined();
    expect(safeUrl("not a url")).toBeUndefined();
    expect(safeUrl("https://x.dev/a")).toBe("https://x.dev/a");
  });
});
