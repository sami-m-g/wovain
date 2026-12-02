// The bootstrap program against mocks, like ../program.test.ts. Its resource
// names must match the ones `pulumi state move` brings over from infra/.
import { readFileSync } from "node:fs";

import * as pulumi from "@pulumi/pulumi";
import { expect, test } from "vitest";
import { parse } from "yaml";

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Pulumi's stack file
const { config } = parse(
  readFileSync(new URL("Pulumi.prod.yaml", import.meta.url), "utf-8")
) as { config: Record<string, string> };
pulumi.runtime.setAllConfig(config);

const registered: string[] = [];
// Project role grants, and who may act as an account.
const projectRoles: { condition?: string; name: string; role: string }[] = [];
const workloadUsers: string[] = [];
// Bucket grants' conditions, by resource name.
const bucketConditions = new Map<string, string | undefined>();
await pulumi.runtime.setMocks(
  {
    call: ({ inputs }) => ({
      ...inputs,
      billingAccount: "000000-000000-000000",
      number: "123456789",
    }),
    newResource: ({ inputs, name, type }) => {
      registered.push(`${type}::${name}`);
      if (type === "gcp:projects/iAMMember:IAMMember") {
        projectRoles.push({
          condition: inputs["condition"]?.expression,
          name,
          role: inputs["role"],
        });
      }
      if (type === "gcp:storage/bucketIAMMember:BucketIAMMember") {
        bucketConditions.set(name, inputs["condition"]?.expression);
      }
      if (inputs["role"] === "roles/iam.workloadIdentityUser") {
        workloadUsers.push(inputs["member"]);
      }
      return { id: `${name}-id`, state: inputs };
    },
  },
  "wovain-bootstrap",
  "prod",
  false
);

test("the bootstrap program registers CI's identities", async () => {
  await import("./index.ts");
  await pulumi.runtime.disconnect();
  expect(registered).toEqual(
    expect.arrayContaining([
      "gcp:serviceaccount/account:Account::gitlab-infra",
      "gcp:iam/workloadIdentityPool:WorkloadIdentityPool::github",
      "gcp:iam/workloadIdentityPoolProvider:WorkloadIdentityPoolProvider::github",
      "gcp:serviceaccount/iAMMember:IAMMember::infra-from-github",
      "gcp:projects/iAMMember:IAMMember::infra-editor",
      "gcp:billing/accountIamMember:AccountIamMember::infra-budgets",
      // The state bucket and stack secrets key, adopted (state.ts).
      "gcp:storage/bucket:Bucket::pulumi-state",
      "gcp:kms/cryptoKey:CryptoKey::stack-secrets",
      // Pull request previews (preview.ts).
      "gcp:iam/workloadIdentityPool:WorkloadIdentityPool::github-pull-requests",
      "gcp:serviceaccount/account:Account::infra-preview",
      // The github stack's `pulumi up` from CI (github.ts).
      "gcp:serviceaccount/account:Account::infra-github",
      "gcp:serviceaccount/iAMMember:IAMMember::infra-github-from-github",
      "gcp:kms/cryptoKey:CryptoKey::github-stack-secrets",
      "gcp:kms/cryptoKeyIAMMember:CryptoKeyIAMMember::infra-preview-github-stack-secrets",
    ])
  );
});

// next.wovain.com's stack is retired (policy/retired.ts): nothing of its CI
// access is left.
test("nothing is declared for the retired next stack", () => {
  expect(
    registered.filter((r) => /infra-next|next-stack-secrets/u.test(r))
  ).toEqual([]);
  expect(
    workloadUsers.filter((member) => member.endsWith("/next-infrastructure"))
  ).toEqual([]);
});

test("infra-github has no Google role but its stack's state and key", () => {
  expect(
    projectRoles.filter(({ name }) => name.startsWith("infra-github"))
  ).toEqual([]);
  const expression = bucketConditions.get("infra-github-state") ?? "";
  const objects = "projects/_/buckets/wovain-pulumi-state/objects/.pulumi";
  for (const prefix of [
    "stacks/wovain-github/",
    "locks/organization/wovain-github/",
    "history/wovain-github/",
    "backups/wovain-github/",
  ]) {
    expect(expression).toContain(`startsWith("${objects}/${prefix}")`);
  }
  expect(expression).not.toMatch(/\/wovain\/|wovain-bootstrap|wovain-next/u);
  // Trusted only from its own GitHub environment.
  expect(
    workloadUsers.filter((member) => member.endsWith("/github-infrastructure"))
  ).toHaveLength(1);
});
