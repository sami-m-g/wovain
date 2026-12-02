// Production's Postgres on Neon's free plan, in the `wovain` organization
// (Neon-native, not the Vercel-managed one), replacing Cloud SQL. The
// provider (kislerdm/neon, Pulumi.yaml) reads its key from the `neon:apiKey`
// stack secret, an organization API key.
import * as neon from "@pulumi/neon";
import type * as pulumi from "@pulumi/pulumi";

// AWS us-east-2 (Ohio), Neon's closest region to Cloud Run's us-central1.
const REGION = "aws-us-east-2";
// Cloud SQL's version, so `pg_dump` restores as is.
const POSTGRES_VERSION = 18;
// The free plan's longest point-in-time restore window: 6 hours.
const HISTORY_SECONDS = 21_600;

export const neonDatabase = (
  orgId: string,
  opts: pulumi.CustomResourceOptions
) => {
  const project = new neon.Project(
    "wovain",
    {
      branch: { databaseName: "wovain", name: "main", roleName: "wovain" },
      historyRetentionSeconds: HISTORY_SECONDS,
      name: "wovain",
      orgId,
      pgVersion: POSTGRES_VERSION,
      regionId: REGION,
    },
    opts
  );
  // Neon's URI asks for TLS (sslmode=require) already.
  return { project, url: project.connectionUri };
};
