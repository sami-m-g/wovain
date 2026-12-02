// Resources being retired: leftovers of GitLab, the App Hosting backend and
// accounts Google or Firebase made, which nothing reads anymore. Each is
// in a Pulumi state, so a `pulumi up` deletes it once the program no longer
// declares it. The policy pack (index.ts) lets these be declared without
// protect, and the preview guard (guard.ts) lets a plan delete them.
//
// `release` says how a resource is let go:
//   - "unprotect": it is only protected in the state.
//     scripts/migrate-state.ts runs `pulumi state unprotect` on it, and the
//     next `up` deletes it.
//   - "code": the program declares it, without protect or retainOnDelete,
//     and imports it when it isn't in the state yet (legacy.ts). An `up`
//     writes those flags to the state; the
//     pull request that then deletes the declaration deletes the resource.
//   - "deleted": a "code" resource whose declaration is gone, so the next
//     `up` deletes it. If no `up` wrote the release's flags first, the
//     state still protects or retains it; scripts/pulumi.ts then clears
//     both flags in the state (scripts/state.ts, releaseDeleted).
//   - "moved": another stack owns it now. scripts/pulumi.ts runs
//     `pulumi state delete` on it (scripts/state.ts, movedOut): the state
//     forgets it and nothing is called, so this stack's `up` can't delete
//     what the other stack adopted with `pulumi import`.
//
// Keys are `<project>::<type>::<name>`, a URN without its stack.

export type Release = "code" | "deleted" | "moved" | "unprotect";

// GitLab's pools, providers and accounts and the GitHub mirror's deploy key
// pair are released by unprotecting them. The App Hosting backend (with its
// account, sources bucket, image repository and Cloud Run service), the
// secrets only its build read (WorkOS, GitLab's OTLP settings, the docs
// chat's OpenRouter key) and Firebase's Admin SDK account are released in
// code (legacy.ts), then deleted.
//
// The repository, and the GitLab mirror's ruleset and deploy key, moved to
// the `github` stack (infra/github), which adopts them with `pulumi import`
// and deletes the mirror's two leftovers itself. The `infrastructure`
// environment moved there too: GitHub creates or updates an environment by
// name, so that stack's `up` takes it over without an import.
//
// dev.wovain.com (production's stack) and next's CI access (bootstrap's) are
// retired by unprotecting what they kept, so the next `up` of each stack
// deletes it, data included: dev's database and bucket, and next's stack
// secrets key (Google destroys its key versions; the key name stays). The
// `next` and `nebius` stacks are destroyed whole, not here
// (infra/README.md, "Retiring dev, next and nebius").
// The secrets nothing reads now (GitLab's feature-flags id, the retired
// email allowlist) are deleted too. Cloud SQL's instance and database are
// deleted: Neon holds production's
// data now (infra/README.md, "Moving to Neon").
export const RETIRED: Record<string, Release> = {
  "wovain-bootstrap::gcp:iam/workloadIdentityPool:WorkloadIdentityPool::gitlab":
    "unprotect",
  "wovain-bootstrap::gcp:iam/workloadIdentityPool:WorkloadIdentityPool::gitlab-mr":
    "unprotect",
  "wovain-bootstrap::gcp:iam/workloadIdentityPoolProvider:WorkloadIdentityPoolProvider::gitlab":
    "unprotect",
  "wovain-bootstrap::gcp:iam/workloadIdentityPoolProvider:WorkloadIdentityPoolProvider::gitlab-mr":
    "unprotect",
  "wovain-bootstrap::gcp:kms/cryptoKey:CryptoKey::next-stack-secrets":
    "unprotect",
  "wovain-bootstrap::gcp:serviceaccount/account:Account::gitlab-preview":
    "unprotect",
  "wovain-bootstrap::gcp:serviceaccount/account:Account::infra-next":
    "unprotect",
  "wovain::gcp:artifactregistry/repository:Repository::apphosting-images":
    "deleted",
  "wovain::gcp:cloudrun/service:Service::apphosting-app": "deleted",
  "wovain::gcp:firebase/appHostingBackend:AppHostingBackend::app": "deleted",
  "wovain::gcp:secretmanager/secret:Secret::better-auth-secret-dev":
    "unprotect",
  "wovain::gcp:secretmanager/secret:Secret::database-url-dev": "unprotect",
  "wovain::gcp:secretmanager/secret:Secret::gitlab-feature-flags-instance-id":
    "deleted",
  "wovain::gcp:secretmanager/secret:Secret::openrouter-api-key": "deleted",
  "wovain::gcp:secretmanager/secret:Secret::otel-exporter-otlp-endpoint":
    "deleted",
  "wovain::gcp:secretmanager/secret:Secret::otel-exporter-otlp-headers":
    "deleted",
  "wovain::gcp:secretmanager/secret:Secret::token-encryption-key-dev":
    "unprotect",
  "wovain::gcp:secretmanager/secret:Secret::workos-api-key": "deleted",
  "wovain::gcp:secretmanager/secret:Secret::wovain-allowed-emails": "unprotect",
  "wovain::gcp:secretmanager/secretIamMember:SecretIamMember::runner-gitlab-feature-flags-instance-id":
    "deleted",
  "wovain::gcp:secretmanager/secretVersion:SecretVersion::gitlab-feature-flags-instance-id":
    "deleted",
  "wovain::gcp:secretmanager/secretVersion:SecretVersion::workos-api-key":
    "deleted",
  "wovain::gcp:serviceaccount/account:Account::app-hosting": "deleted",
  "wovain::gcp:serviceaccount/account:Account::firebase-adminsdk": "deleted",
  "wovain::gcp:serviceaccount/account:Account::gitlab-ops": "unprotect",
  "wovain::gcp:serviceaccount/account:Account::web-runner-dev": "unprotect",
  "wovain::gcp:sql/database:Database::wovain": "deleted",
  "wovain::gcp:sql/database:Database::wovain-dev": "unprotect",
  "wovain::gcp:sql/databaseInstance:DatabaseInstance::postgres": "deleted",
  "wovain::gcp:storage/bucket:Bucket::apphosting-sources": "deleted",
  "wovain::gcp:storage/bucket:Bucket::media-dev": "unprotect",
  "wovain::github:index/repository:Repository::wovain": "moved",
  "wovain::github:index/repositoryDeployKey:RepositoryDeployKey::gitlab-ci-mirror":
    "moved",
  "wovain::github:index/repositoryEnvironment:RepositoryEnvironment::infrastructure":
    "moved",
  "wovain::github:index/repositoryRuleset:RepositoryRuleset::main-from-gitlab":
    "moved",
  "wovain::tls:index/privateKey:PrivateKey::github-mirror": "unprotect",
};
