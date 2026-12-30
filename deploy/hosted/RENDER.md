# Deploy the Cloud Agent API and runner to Render

This guide uses your existing GitHub monorepo and the frontend configuration in apps/client/vercel.json. Keep Vercel's root directory set to apps/client. Render uses the repository root for both services. If you see “Connect Render and redeploy” on Vercel, the frontend is ready for these steps. Copy its stable production URL from the Domains section, including https://.

## 1. Push the Render configuration

Run the following from the root of your existing repo. The -n flag skips files you already have. Check the new files against any previous deployment configuration before you push.

```bash
unzip -n ~/Downloads/cloud-agent-render.zip
git add render.yaml deploy/hosted/render-build.sh deploy/hosted/render-start.sh deploy/hosted/wait-for-schema.ts
```

For a private demo I recommend restricting project access before publishing. Use the following two commands once, skipping them if you already applied this patch. It leaves login and session inspection available. Only approved user IDs can access the protected backend routes on Render. Without this patch, people who sign up can consume your E2B and OpenRouter credits. If you have changed the middleware and the patch conflicts, review the diff before publishing.

```bash
git apply --check deploy/hosted/private-demo.patch && git apply deploy/hosted/private-demo.patch
git add apps/backend/src/middleware/require-user.ts
```

Check the staged files before committing. Your GitHub deployment branch should include the Bun lockfile, applications, shared packages, Prisma schema and migrations. Keep .env files and private keys out of Git.

```bash
git diff --cached --stat
git commit -m "Configure Cloud Agent API and runner on Render"
git push
```

The Blueprint selects two free Web Services in Singapore. If your database is elsewhere, you can change both region entries before creating the services. For reliable background work, use always-on instances. Free instances can sleep after 15 minutes without inbound traffic. The free monthly 750 hours are shared across the workspace. An item entering Redis does not wake the runner.

## 2. Configure Google and GitHub

Replace the example domain everywhere below with your Vercel production domain.

| Setting | Value |
| --- | --- |
| Google OAuth authorized JavaScript origin | https://my-cloud-agent.vercel.app |
| Google OAuth authorized redirect URI | https://my-cloud-agent.vercel.app/api/auth/callback/google |
| GitHub App homepage | https://my-cloud-agent.vercel.app |
| GitHub callback for Better Auth | https://my-cloud-agent.vercel.app/api/auth/callback/github |
| GitHub callback for repository authorization | https://my-cloud-agent.vercel.app/api/github/authorize/callback |
| GitHub Setup URL | https://my-cloud-agent.vercel.app/api/github/setup |
| GitHub webhook | https://my-cloud-agent.vercel.app/api/github/webhook |

Register both GitHub callback URLs. Leave “Request user authorization during installation” off for this app's setup flow. Choose application/json, match the webhook secret exactly and enable the installation and installation_repositories events. After the final Vercel deployment, redeliver any failed test webhook. Preserve your existing GitHub App permissions for verified email access, repo contents and pull requests.

## 3. Create both Render services

**Database safety** — The API start script applies pending migrations, including on its first start. Use an isolated Neon branch and a separate Redis database for the demo, or back up existing data first. If an existing database still lacks migration 20261223194310_add_preparation_id_to_sandbox and SandboxSession is populated, test on a copy first. That migration adds a required column before the next migration makes it nullable. Never reset a live database to fix a migration error. Stop local workers when sharing a queue. The queue name is fixed to agent-execution.

Open [Render](https://dashboard.render.com/) → **New** → **Blueprint**. Connect the same repo and deployment branch. Use render.yaml at the repo root. Verify the resource types, plans and regions before deploying. Enter the following when prompted. Do not add shell quotes around dashboard values.

| Variable | Where to get it |
| --- | --- |
| SITE_URL | Your Vercel production origin, including https:// and no path. |
| DATABASE_URL | Direct PostgreSQL URL for your chosen Neon branch, including TLS settings. To use a pooler later, set MIGRATION_DATABASE_URL on the API to the direct URL for that same database before switching DATABASE_URL. |
| REDIS_URL | The TCP/TLS Redis URL used by BullMQ, typically rediss:// for Upstash. |
| UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN | The separate HTTPS REST credentials used by GitHub integration. |
| AWS_REGION, AWS_S3_BUCKET | The S3 bucket's own region and its name, without the s3:// prefix. |
| AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY | Dedicated credentials limited to the private project's bucket prefix. Replace the bucket placeholder in s3-policy.json for a minimal policy. Render has no EC2 instance role. Never use AWS root credentials. |
| GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET | Your Google OAuth web application. |
| GITHUB_APP_ID, GITHUB_APP_SLUG | Numeric app ID and the slug from the GitHub App URL. |
| GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET | GitHub App OAuth credentials. |
| GITHUB_PRIVATE_KEY | Paste the GitHub App PEM including the BEGIN and END lines. The code also accepts literal backslash-n line breaks. |
| GITHUB_WEBHOOK_SECRET | Exactly the same secret as in GitHub. |
| E2B_API_KEY | Your E2B API key, used by both services. |
| OPENROUTER_API_KEY, OPENROUTER_MODEL | On the runner only, use your working API key and a model ID that supports tool calls. |

The Blueprint generates BETTER_AUTH_SECRET and AGENT_SECRET and references them from the runner. The API and runner share the same database, Redis, E2B key and public site URL. The runner's BACKEND_URL is the HTTPS Render API origin. This is how it calls /api/v1/internal/sandbox with its bearer secret. The internal API is reachable directly on the Render API domain and still requires AGENT_SECRET. Vercel does not route it.

Render sets PORT for each service. Leave it alone. Both services run the workspace install and Prisma client generation. The API runs migrate-deploy on startup. The runner waits up to two minutes for the current AgentRun schema before starting its worker and stream server. If the first build takes much longer, check the API migration logs and restart the runner when the API is ready.

Wait for both services to be live. Open /health on each assigned onrender.com domain. Look for **Agent worker is ready** in the runner logs. Copy the two actual service origins from Render, including any suffix.

## 4. Connect Vercel to Render

In Vercel → Project → Settings → Environment Variables, add only these two values to **Production**. Use the actual Render origins and omit paths and /health.

| Key | Example only |
| --- | --- |
| RENDER_API_URL | https://cloud-agent-api-xxxx.onrender.com |
| RENDER_AGENT_URL | https://cloud-agent-runner-yyyy.onrender.com |

Redeploy the production branch from Vercel's Deployments tab. Keep provider secrets and database credentials in Render. The app automatically compiles BUN_PUBLIC_AGENT_ORIGIN to the production Vercel origin. Vercel forwards only the stream path to the runner, then routes regular conversation requests, login, GitHub, projects and other public API calls to the backend. This lets the browser use the same secure session cookie for both.

### Allow your account if you applied the private demo patch

1. Sign in or sign up with a password of at least 12 characters. Until approved, your project requests should return 403.
2. In the same browser open `https://YOUR-VERCEL-DOMAIN/api/auth/get-session`. Copy **user.id** only. Keep session data and tokens private.
3. In Render → cloud-agent-api → Environment, add CLOUD_AGENT_USER_IDS with your user ID. Save and redeploy the API. Multiple authorized IDs can be separated by commas. Refresh the site.
4. If you skipped the patch, this setting has no effect. Anyone who can sign up can use the agent in the original code.

## 5. Check one real run

- Create an empty project. This tests PostgreSQL, Git and the S3 upload.
- Send “Create a README.md containing one heading.” This consumes sandbox and model credits. Watch the Network tab for /stream returning 200 and text/event-stream. Refresh and verify the saved response and diff.
- Test GitHub installation and repository import. Test preview with a small project. E2B still hosts the sandbox and preview URL.
- Keep a single runner instance. The live progress map uses in-process memory and scaling the runner requires a shared event channel.

| Symptom | Check |
| --- | --- |
| Setup screen remains | Set both Render URLs in the Vercel production environment and redeploy the production branch. |
| Agent stays queued | Check the runner logs, Redis TCP URL and /health. A sleeping free runner needs an incoming request. |
| Login works but the stream gets 401 or 403 | Use the production domain consistently. Check SITE_URL and the shared Better Auth secret. The browser's stream URL should use Vercel. |
| Vercel responds 504 on import or preview | External rewrites can time out after 120 seconds without data. Check the operation's state before retrying. For large repos, move long operations into jobs. The live stream already sends periodic keep-alives. |
| First project fails | Verify Git is available, S3 region and bucket match, and the credentials have permission for projects/* objects. |
| Callbacks or secrets change | Update the Render API, sync the Blueprint so the runner references refresh, and redeploy affected services. For a domain change also update OAuth and GitHub URLs and rebuild on Vercel. |

## Reference

[Vercel JSON configuration](https://vercel.com/docs/project-configuration/vercel-json) · [Rewrites](https://vercel.com/docs/rewrites) · [Proxy timeout](https://vercel.com/changelog/cdn-origin-timeout-increased-to-two-minutes) · [Render Blueprints](https://render.com/docs/blueprint-spec) · [Free service limits](https://render.com/docs/free) · [Render private networking](https://render.com/docs/private-network) · [GitHub App setup](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app)
