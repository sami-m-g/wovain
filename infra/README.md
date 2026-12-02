# infra

Pulumi (TypeScript) for wovain's Google Cloud project, its DNS, its GitHub repository (github.com/sami-m-g/wovain) and its PostHog project. `index.ts` is the `prod` stack: wovain.com and docs.wovain.com. `bootstrap/` holds CI's own identities and the GitHub Actions workload identity pool, `policy/` is the CrossGuard policy pack, and `posthog/` is the PostHog project (part of the `prod` stack).

State lives in `gs://wovain-pulumi-state`; stack secrets are encrypted with the `stack-secrets` Cloud KMS key. Both were made with gcloud before any stack existed; `bootstrap/state.ts` adopts them (`import`), protected.

## How infra changes ship

1. **Pull request.** CI's `infra` job type-checks and runs both programs against mocks with no credentials (`*.test.ts`). This catches missing config, code that throws, duplicate URNs and dynamic providers that don't serialize.
2. **Preview** locally with real credentials before merging: `pnpm run infra:preview` (with the policy pack, on a copy of the state). Review the plan; `node infra/policy/guard.ts < preview.json` fails on a delete or replace of a stateful resource.
3. **Apply**: `.github/workflows/infra.yml` runs `pulumi up` of `prod` only when started by hand on main and only while `wovain:freezeProduction` is false (a dispatch skips it while production is frozen), in the `infrastructure` environment, after the owner approves the run, as `gitlab-infra`, after the same preview and guard. Then it runs `pnpm polar:seed` (`packages/billing/src/seed.ts`), which keeps Polar's catalog, promo codes and webhook endpoint as code. On a pull request, the same workflow previews every stack read-only as `infra-preview` (`bootstrap/preview.ts`, a pool of its own that trusts only this repository's `pull_request` events) and writes the plan to the job summary. `pnpm run infra:up` does the same from a laptop.

The policy pack (`policy/index.ts`) is mandatory in every preview and `up`:

- **`stateful-resources-protected`:** databases, buckets, secrets, keys, repositories, service accounts and workload identity pools must be `protect: true`. The engine then refuses to delete or replace them, and a preview that would do so fails. To release one, run `pulumi state unprotect <urn>` and then remove its declaration while it still has `retainOnDelete`.

## GitHub

`github.ts` declares the repository in two stacks. The `github` stack (`github/`, below) owns the repository itself (adopted, protected and retained), its merge settings (auto-merge on, branch deleted on merge), Dependabot alerts and security updates, the `dependencies` label, the `GITGUARDIAN_API_KEY` secret, and a ruleset on the default branch: no deletion, no force-push, changes only through a pull request with one approval (dismissed by a new push) whose `verify` and `infra` checks from `.github/workflows/ci.yml`, `codeql` from `codeql.yml`, `dependency-review` from `supply-chain.yml` and `osv / osv-scan` from `osv.yml` passed. The approval comes from CodeRabbit (`.coderabbit.yaml`), since the maintainer can't approve their own pull requests; no one may bypass the ruleset. The CodeRabbit GitHub App must be installed on the repository before the ruleset is applied, or no pull request can merge. It also owns a `release` ruleset for its `releaseBranch` (still `release/transcend`, to be dropped: "Retiring dev, next, nebius and App Hosting"). Production's stack owns every GitHub environment a workflow or Google's trust uses, and the Actions variables `.github/workflows/deploy.yml` reads, since they name its Google resources:

| Environment | Deployment branches | Approval | Google trusts in it |
| --- | --- | --- | --- |
| `Production` | `main` | a required reviewer | `gitlab-deploy` |
| `infrastructure` | `main` | the owner, a required reviewer | `gitlab-infra` (`bootstrap/`) |

`deploy.yml` uses `Production`, and `infra.yml`'s production `up` uses `infrastructure`. The `github` stack declares `infrastructure` (`github/index.ts`), so its approval gate is applied on every push to main, not with frozen production: a job that names an environment GitHub doesn't have creates it with no protection, which is how a dispatch on 2026-10-30 ran production's `up` unapproved. Each is declared so Google's trust in it can't be claimed by an environment made by hand. Neither existed on GitHub except `Production` (made by Vercel's integration; GitHub creates or updates an environment by name, so Pulumi adopts it as is). If one already exists when you apply, adopt it instead of recreating it, for example `pulumi import --cwd infra --stack prod github:index/repositoryEnvironment:RepositoryEnvironment infrastructure wovain:infrastructure` (the id is `<repository>:<environment>`). The repository-level `Preview` environment (Vercel's) is not used and not managed.

### GitGuardian

The GitGuardian GitHub App scans every push and pull request for secrets (the `GitGuardian Security Checks` check); there is no ggshield job, so the scan needs no key in the repository. Installing the App on sami-m-g/wovain is the one step outside Pulumi: neither the GitHub nor a GitGuardian Pulumi provider can install a GitHub App. It is already installed; if it is ever removed, reinstall it from the GitGuardian dashboard (Integrations, GitHub) for this repository only.

False positives (a placeholder CI key, a test fixture) are ignored with `.github/workflows/gitguardian-ignore.yml`: run it on main with the incident id, a reason and a justification, and the run is the audit record. Never ignore a real secret: revoke it, then resolve the incident. `.gitguardian.yaml` holds the ignored paths for ggshield run locally (`ggshield secret scan`).

The workflow reads the repository's one secret, `GITGUARDIAN_API_KEY`. Set it as a stack secret of the `github` stack and Pulumi writes it as the Actions secret (`github.ts` declares it only when the stack secret is set). Create a service account token in the GitGuardian dashboard (API, Service accounts) with only the `incidents:write` scope, then run `pulumi config set --secret --cwd infra/github --stack github gitguardian-api-key`, which prompts for the token so it never lands in your shell history. Don't set it by hand in the repository's settings.

The `RELEASE_PLEASE_TOKEN` secret (`.github/workflows/release.yml`) is declared the same way, from the `release-please-token` stack secret, and only when it is set. The Workflows permission lets the backfill create releases on commits that add workflow files. The stack's own token cannot be reused: it has no Contents or Pull requests permission. Make a second fine-grained token (`wovain-release-please`, only `sami-m-g/wovain`, Contents read and write, Pull requests read and write, Workflows read and write, Metadata read) and run `pulumi config set --secret --cwd infra/github --stack github release-please-token`. Until it is set, release-please runs on the default token and its pull request starts no checks.

The `CLAUDE_CODE_OAUTH_TOKEN` secret (`.github/workflows/claude-review.yml`) is declared the same way, from the `claude-code-oauth-token` stack secret, and only when it is set. It is the founder's Claude subscription, not an API key: run `claude setup-token` (Pro or Max; it opens the browser and prints a token), then `pulumi config set --secret --cwd infra/github --stack github claude-code-oauth-token`, which prompts for it. Claude reviews as `github-actions[bot]`, so no GitHub App is installed; the stack keeps "Allow GitHub Actions to create and approve pull requests" on (`WorkflowRepositoryPermissions`), and that bot's approval counts toward the main ruleset's one required approval beside CodeRabbit's. It never reviews its own work: pull requests are authored by the maintainer or the release-please token, not by `github-actions[bot]`.

The repository's variables are `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_PROJECT_ID`, `GCP_REGION` and `DOCS_SITE_URL`. Each deploy environment has `GCP_DEPLOY_SERVICE_ACCOUNT`, `GCP_IMAGE_REPOSITORY`, `GCP_SQL_INSTANCE`, `DATABASE_URL_SECRET`, `NEXT_PUBLIC_POSTHOG_KEY`, `SITE_URL` and `WEB_SERVICE`, and `Production` also has `DOCS_SERVICE`. See "Releases" below.

Production's provider authenticates with its `github:token` stack secret: a fine-grained token for sami-m-g/wovain with read and write on Administration, Environments and Variables (run `pulumi config set --secret --cwd infra --stack prod github:token`, which prompts for the token).

### CodeRabbit and auto-merge

CodeRabbit's approval is the one review the `main` ruleset requires (`.coderabbit.yaml`), and the repository allows auto-merge: a pull request opened with `gh pr merge --squash --auto` merges once CodeRabbit approves and `verify`, `infra`, `codeql`, `dependency-review` and `osv / osv-scan` pass. Each of those runs on every pull request; `preview` is path-filtered and not required.

Installing the CodeRabbit GitHub App is the one manual step, and its repository access stays outside Pulumi. GitHub has no API to install an app, since the owner must consent to its permissions. The provider's `AppInstallationRepository` reads an installation's repositories with `GET /user/installations/{id}/repositories`, which GitHub doesn't offer to fine-grained tokens (it isn't in "Endpoints available for fine-grained personal access tokens"; with the token it answers 403), so managing it would take a classic token with `repo` on every repository. Install it from github.com/apps/coderabbitai with "Only select repositories", and select sami-m-g/wovain only.

### The github stack (`github/`)

`github/` is its own project, `wovain-github`, with one stack, `github`, so a change to how pull requests merge never waits on production's frozen stack. Its only credential is its own `github:token` secret, encrypted with its own key (`github-stack-secrets`). CI previews it on pull requests and applies it on every push to main as `infra-github`, which Google trusts only from jobs in the `github-infrastructure` environment and which has no Google role except that stack's state and key (`bootstrap/github.ts`).

Production's stack held the repository, the GitLab mirror's disabled ruleset (`main is mirrored from GitLab`) and its write deploy key (`gitlab-ci-mirror`). They are `moved` in `policy/retired.ts`: `scripts/pulumi.ts` removes them from production's state with `pulumi state delete`, which calls nothing on GitHub, so production's `up` can't delete them. The github stack adopts them with `pulumi import`. It doesn't declare the mirror's ruleset or deploy key, so its first `up` deletes those two from GitHub.

Its token is a fine-grained personal access token (github.com/settings/personal-access-tokens/new):

- Name `wovain-pulumi-github`, resource owner `sami-m-g`, expiration 90 days.
- Repository access: only select repositories, `sami-m-g/wovain`.
- Repository permissions: Administration read and write (the repository's settings, rulesets, environments, Dependabot alerts and security fixes, deploy keys), Secrets read and write (`GITGUARDIAN_API_KEY`), Issues read and write (the `dependencies` label), and Metadata read (always on). Nothing else, and no account permissions.

Set it up once, as a project owner, after `bootstrap/` is applied (it creates the key and `infra-github`):

```sh
pnpm run infra:install
# The stack, with its own secrets key (the secretsprovider in Pulumi.github.yaml).
pulumi stack init github --cwd infra/github --secrets-provider gcpkms://projects/wovain/locations/us-central1/keyRings/pulumi/cryptoKeys/github-stack-secrets
pulumi config set --secret --cwd infra/github --stack github github:token
# Adopt what exists: the repository, and the GitLab mirror's ruleset and deploy key, which the first up deletes.
pulumi import --cwd infra/github --stack github --yes --protect=false --generate-code=false \
  github:index/repository:Repository wovain wovain
pulumi import --cwd infra/github --stack github --yes --protect=false --generate-code=false \
  github:index/repositoryRuleset:RepositoryRuleset main-from-gitlab wovain:25829056
pulumi import --cwd infra/github --stack github --yes --protect=false --generate-code=false \
  github:index/repositoryDeployKey:RepositoryDeployKey gitlab-ci-mirror wovain:167630121
node infra/scripts/pulumi.ts preview infra/github
node infra/scripts/pulumi.ts up infra/github
```

Commit `infra/github/Pulumi.github.yaml` (now with its encrypted key and token) in a pull request; from then on CI previews and applies the stack. The repository is imported unprotected only so the import matches; the program protects and retains it, and the first `up` writes both flags.

Google trusts GitHub Actions through the `github` workload identity pool (`bootstrap/index.ts`). Its provider accepts only tokens from sami-m-g/wovain (by name, repository id and owner id) on `refs/heads/main` (and on its `releaseBranch` in the `Production` environment, now main too). `gitlab-deploy` trusts only jobs in the `Production` environment, and `gitlab-infra` only jobs in `infrastructure`. The two accounts keep their old ids: renaming would replace protected accounts.

## Leaving GitLab and retiring leftovers

The GitLab project is archived and read-only, so Pulumi must never try to change or delete what it created there. `scripts/pulumi.ts`, which `pnpm run infra:preview` and `pnpm run infra:up` call, does the state changes no program can make before it runs Pulumi. Each checks the state first, so a second run does nothing:

- It drops every GitLab resource from the state (`pulumi state delete --target-dependents` on the `gitlab` and `graphql` providers). Nothing is called in GitLab.
- It runs `pulumi state unprotect` on what `policy/retired.ts` releases that way: GitLab's pools, providers and accounts, and the mirror's deploy key pair.

A preview runs on a copy of the state in a throwaway local backend, with those changes applied to the copy, so it never writes the real state and shows exactly what `up` will do. Only `up` changes the real state.

Everything else `policy/retired.ts` lists is released in code: `legacy.ts` declares it without `protect` or `retainOnDelete`, and adopts with `import` what Pulumi never managed (Firebase's Admin SDK account and its roles, the default compute account's Editor role, App Hosting's Cloud Run service and image repository, and Vercel's `Preview` GitHub environment). The policy pack lets those be unprotected, and the guard lets a plan delete them. The follow-up pull request removed the declarations (`retired.ts` marks them `deleted`), so the next `up` deletes them.

That `up` should have run between the two pull requests (#47 and #48), but production was frozen, so the state still protects and retains the App Hosting backend, its account and sources bucket, and the WorkOS, OTLP and OpenRouter secrets, and every preview failed on deleting a protected resource. `scripts/pulumi.ts` therefore also releases each `deleted` resource the state still protects or retains (`scripts/state.ts`): it clears both flags in an export of the state and imports it back, which `pulumi state unprotect` can't do for `retainOnDelete`. A preview does that on its copy; the first gated `up` after the freeze does it on the real state, then deletes them. The resources `legacy.ts` would have imported (Firebase's Admin SDK account and roles, the compute account's Editor role, App Hosting's Cloud Run service and image repository, Vercel's `Preview` environment) were never in the state, so Pulumi leaves them alone.

Apply `bootstrap` before `prod`:

```sh
pnpm run infra:install
pnpm run infra:bootstrap:preview
pnpm run infra:bootstrap:up
pulumi import --cwd infra --stack prod --file posthog/import.json --generate-code=false --protect=false --yes
pnpm run infra:preview
pnpm run infra:up
```

Deleted workload identity pools stay soft-deleted for 30 days, so the ids `gitlab` and `gitlab-mr` can't be reused until then.

### Production freeze

`wovain:freezeProduction` held wovain.com at the Transcend deadline build until that judging ended (#25 added it to `index.ts`, which then leaves the `wovain-web` and `wovain-docs` templates as they are live, and the guard fails any plan that changes either). It is off now (`Pulumi.prod.yaml`); set it to `"true"` again to hold production still. `legacy.ts` keeps `gitlab-feature-flags-instance-id` and wovain-web's access to it until production runs a build from main; retire both after that deploy.

## Bootstrap (one time, by a project owner)

CI's account, its roles and the workload identity pool live in `bootstrap/`, not in `prod`: an account that grants itself a role can't use it in the same run, because IAM takes minutes to propagate. Apply it before any `prod` change that refers to it (above). The repository's numeric ids in `bootstrap/Pulumi.prod.yaml` come from `gh api repos/sami-m-g/wovain --jq '.id, .owner.id'`.

## Releases: main on wovain.com

[ADR 0004](../docs/adr/0004-release-branch.md) froze wovain.com on `release/transcend` for the Transcend judging while main shipped to next.wovain.com, and nebius.wovain.com held a copy of main for the Nebius judges. That is over: main deploys to wovain.com, and next, nebius and dev are retired (below).

| Branch | GitHub environment | Approval | Deploys | As |
| --- | --- | --- | --- | --- |
| `main` | `Production` | a required reviewer | `wovain-web` (wovain.com), `wovain-docs` (docs.wovain.com) | `gitlab-deploy` |

- Every push to main starts `.github/workflows/deploy.yml`, which waits in `Production` for the owner's approval, migrates production's database and rolls out both services.
- `releaseBranch` is `main` in both `Pulumi.prod.yaml` (the `production-release` deployment policy) and `bootstrap/Pulumi.prod.yaml` (the pool's attribute condition), so Google trusts `gitlab-deploy` from main in `Production` only.
- Production's settings are what next ran with (`Pulumi.prod.yaml`): Graph v26.0 (`settings.ts`), video ads on, and next's credit costs and plans, without next's own promos.
- www.wovain.com and nebius.wovain.com are mapped to `wovain-web`, which redirects both to the apex with their path (`apps/web/src/lib/host-redirect.ts`).

## Retiring dev, next, nebius and App Hosting (one time, by a project owner)

In this order. Each step deletes data: export anything you want to keep first (next has 7 accounts, nebius 2; dev has none).

1. **Destroy the `nebius` and `next` stacks, from a checkout of main before this change** (their programs and stack files are gone after it, and next's secrets need the `next-stack-secrets` key that step 2 retires). Everything in them is protected, so unprotect it first. This deletes each Cloud SQL instance, service, bucket, image repository, secret, account, domain mapping and DNS record, PostHog project, Resend key and GitHub environment, and frees nebius.wovain.com for production's mapping:

   ```sh
   git switch --detach <main before this change>
   pnpm run infra:install
   for stack in nebius next; do
     pulumi state unprotect --all --yes --cwd "infra/$stack" --stack "$stack"
     pulumi destroy --yes --cwd "infra/$stack" --stack "$stack"
     pulumi stack rm --yes --cwd "infra/$stack" --stack "$stack"
   done
   git switch main
   ```

2. **Merge this change, then apply `bootstrap`** (`pnpm run infra:bootstrap:up`). `scripts/pulumi.ts` unprotects `infra-next` and `next-stack-secrets` (`policy/retired.ts`), and the `up` deletes them (Google destroys the key's versions; the key name stays).
3. **Apply `prod`**: run the `infra` workflow by hand on main and approve it (or `pnpm run infra:up`). It unprotects dev's database, bucket, secrets and account and deletes them with `wovain-web-dev` and dev.wovain.com; deletes the App Hosting backend, its account and bucket, and status.wovain.com's mapping; maps nebius.wovain.com to `wovain-web`; points `Production` at main; and rolls `wovain-web` and `wovain-docs` out with main's settings on their current image. Then `polar-seed` seeds production's Polar catalog.
4. **Deploy main**: the merge in step 2 starts a `deploy` run that waits in `Production`; approve it only after step 3, so main's build starts with main's settings (or run it by hand on main then). nebius.wovain.com redirects only once this build is live.
5. **By hand**, since no stack holds them: delete App Hosting's image repository (`gcloud artifacts repositories delete firebaseapphosting-images --location us-central1`); delete the `release/transcend` branch and its `release` ruleset (the `github` stack's `releaseBranch`); and close next's and nebius's own provider accounts: their Inngest environments, Polar sandbox organizations, Google OAuth clients, Meta apps and Telegram bots.

## PostHog (`posthog/`)

`posthog/program.ts` manages the PostHog project with PostHog's official Terraform provider, bridged into Pulumi (`packages:` in `Pulumi.yaml`; PostHog publishes no Pulumi package). `pulumi install` generates its SDK in `sdks/posthog` (gitignored). It declares:

- an insight and an alert per KPI in `kpis.yml`;
- the "wovain health" dashboard and the Growth, Retention, Agent quality and cost, and Web vitals dashboards, with the insights in `dashboards.ts`;
- the project settings (cookieless hashing, no stored IPs, the default test account filters, the authorized domains, session replay, heatmaps, exceptions and web vitals) and the run-rating survey (created as a draft);
- the app's feature flags, from `flags.json`. `packages/core/src/flag-posthog.test.ts` writes that file from the typed registry, and fails while they differ. A flag's Status (`active`) is set once at creation and then ignored (`ignoreChanges`): it is the kill switch, flipped in PostHog without drift.

Stack config:

- `posthog:apiKey` (secret): a personal API key with write access to the project's insights, dashboards, alerts, surveys, feature flags and settings.
- `posthog:projectId`: `687269`.
- `wovain:posthogInternalUserIds` (optional): the team's Better Auth user ids, which every `internal` and `percent` rollout includes, e.g. `pulumi config set --path 'wovain:posthogInternalUserIds[0]'`, which prompts for the user id.
- `wovain:posthogAlertSubscribers` (optional): the PostHog user ids that get KPI alert emails; the founder by default.

The web app evaluates flags with the `posthog-secret-key` secret, mounted as `POSTHOG_SECRET_KEY` once its stack secret is set (run `pulumi config set --secret --cwd infra posthog-secret-key`, which prompts for the key).

### Adopting what exists (one time)

The four product dashboards, their 19 insights, the three alert insights and their alerts were created through PostHog's API, and the project settings exist with the project. `posthog/import.json` lists them with their PostHog ids; `pulumi import` adds them to the state without changing PostHog, so `pulumi up` updates them in place instead of creating duplicates. Run it once, before the first preview that includes `posthog/` (step 3 of "Leaving GitLab"):

```sh
pulumi import --cwd infra --stack prod --file posthog/import.json --generate-code=false --protect=false --yes
```

The preview after it should show only updates for the imported objects, and creates for the rest: the health dashboard and its 6 insights, the other KPI insights and alerts, `insight-weekly_visitors`, `insight-top_referrers`, the survey and the feature flags. Delete `import.json` (and its test in `program.test.ts`) in the pull request after that `up`.
