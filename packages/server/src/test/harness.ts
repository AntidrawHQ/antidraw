import { fileURLToPath } from "node:url";
import { generateRandomString, makeSignature } from "better-auth/crypto";
import { createTestHarness } from "wrangler";
import type { Bindings } from "../lib/env";

// Runs this package's real Worker (test/wrangler.jsonc) in workerd with local D1 and
// R2, through Wrangler's integration-test harness, for tests that need storage.
// Only Artifacts, Flagship and Browser Run are stubbed (artifacts-stub/,
// flags-stub/, browser-stub/): requests go through better-auth, drizzle, R2
// and the preview queue.

const SECRET = "test-secret-with-enough-entropy-0123456789abcdef";

/** The Artifacts stand-in (artifacts-stub/index.ts), driven from Node. */
export type ArtifactsStub = {
  create(name: string): Promise<unknown>;
  pushed(name: string, commit: string): Promise<void>;
  tokens(name: string): Promise<Record<string, string>>;
  setCreating(name: string, times: number): Promise<void>;
  takeCalls(): Promise<string[]>;
  setFailing(value: boolean): Promise<void>;
};

/** The Flagship stand-in (flags-stub/index.ts), driven from Node. */
export type FlagsStub = {
  set(key: string, value: boolean | { users: string[] }): Promise<void>;
  clear(key: string): Promise<void>;
  setFailing(value: boolean): Promise<void>;
};

/** The Browser Run stand-in (browser-stub/index.ts), driven from Node. */
export type BrowserStub = {
  takeShots(): Promise<{ url?: string; viewport?: unknown; waitForSelector?: unknown; screenshotOptions?: unknown }[]>;
  setFailing(times: number): Promise<void>;
};

export type TestServer = {
  url: URL;
  /** The Worker's bindings, driven from Node: seed and inspect D1 and R2. */
  env: Bindings;
  artifacts: ArtifactsStub;
  /** Starts with `publish` on; a test that changes a flag puts it back. */
  flags: FlagsStub;
  browser: BrowserStub;
  fetch(path: string, init?: RequestInit): Promise<Response>;
  /** A new user with a session; returns its Authorization header value. */
  signIn(name?: string): Promise<{ userId: string; authorization: string }>;
  close(): Promise<void>;
};

export async function startServer(): Promise<TestServer> {
  const harness = createTestHarness({
    root: fileURLToPath(new URL("../..", import.meta.url)),
    workers: [
      {
        // The package's wrangler.jsonc with ARTIFACTS, FLAGS and BROWSER bound to the stubs below.
        configPath: "./src/test/wrangler.jsonc",
        secrets: {
          BETTER_AUTH_SECRET: SECRET,
          BETTER_AUTH_URL: "http://localhost:8799",
          GOOGLE_CLIENT_ID: "test-google-client-id",
          GOOGLE_CLIENT_SECRET: "test-google-client-secret",
        },
        vars: { SHARE_URL_PATTERN: "https://share.test/s/*", SITE_URL_PATTERN: "https://*.sites.test" },
      },
      { configPath: "./src/test/artifacts-stub/wrangler.jsonc" },
      { configPath: "./src/test/flags-stub/wrangler.jsonc" },
      { configPath: "./src/test/browser-stub/wrangler.jsonc" },
    ],
  });
  const { url } = await harness.listen();
  const worker = harness.getWorker<Bindings>();
  await worker.applyD1Migrations("DB");
  const env = await worker.getEnv();
  const artifacts = (await harness.getWorker("artifacts-stub").getExport()) as unknown as ArtifactsStub;
  const flags = (await harness.getWorker("flags-stub").getExport()) as unknown as FlagsStub;
  const browser = (await harness.getWorker("browser-stub").getExport()) as unknown as BrowserStub;
  // A test default, so the tests of what publishing does (here and in the
  // shell) run with it on. In production the flag starts off, and so does an
  // unset flag here (features.ts falls back to off).
  await flags.set("publish", true);

  let users = 0;
  return {
    url,
    env,
    artifacts,
    flags,
    browser,
    fetch: (path, init) => fetch(new URL(path, url), init),
    async signIn(name = `user${++users}`) {
      // What better-auth writes when Google sign-in succeeds, and the signed
      // token /api/auth/desktop/token hands the app.
      const userId = generateRandomString(24, "a-z", "0-9");
      const token = generateRandomString(32, "a-z", "A-Z", "0-9");
      const now = Date.now();
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)",
        ).bind(userId, name, `${userId}@example.com`, now, now),
        env.DB.prepare(
          "INSERT INTO session (id, token, user_id, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        ).bind(`s-${userId}`, token, userId, now + 24 * 60 * 60 * 1000, now, now),
      ]);
      const signature = await makeSignature(token, SECRET);
      return { userId, authorization: `Bearer ${token}.${signature}` };
    },
    close: () => harness.close(),
  };
}
