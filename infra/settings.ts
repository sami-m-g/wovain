// apps/web's settings as production's stack (index.ts) hands them to its
// service and to the `Production` GitHub environment's image build.
import type * as pulumi from "@pulumi/pulumi";

interface Env {
  name: string;
  value: pulumi.Input<string>;
}

// The stack config key of a setting (production's are plain).
export type SettingKey = (base: string) => string;

// Provider URLs and models. NEMOTRON_MODEL is the Nebius model the agents
// call (`pulumi config set nemotronModel <id>`) and FAL_IMAGE_MODEL the fal
// endpoint that draws (`falImageModel`). Graph v26.0, which main's code was
// tested against on next.wovain.com.
const GRAPH_VERSION = "v26.0";
export const sharedSettings = (config: pulumi.Config) => ({
  FAL_IMAGE_MODEL: config.require("falImageModel"),
  // Meta's interest search for Qloo audience targeting
  // (packages/core/src/meta-interests.ts).
  META_GRAPH_URL: `https://graph.facebook.com/${GRAPH_VERSION}`,
  NEBIUS_BASE_URL: "https://api.tokenfactory.nebius.com/v1/",
  NEMOTRON_MODEL: config.require("nemotronModel"),
  NEMOTRON_VISION_MODEL: config.require("nemotronVisionModel"),
  QLOO_API_URL: "https://hackathon.api.qloo.com",
});

// apps/web's per-environment settings (apps/web/.env.schema gives none a
// default), from the stack's config. The JSON ones are objects. Each
// service gets them at runtime and each GitHub environment's image build
// through its WEB_BUILD_ENV variable.
const optional = (name: string, value: string | undefined) =>
  value === undefined ? {} : { [name]: value };

const adVideoModels = (config: pulumi.Config, key: SettingKey) => {
  const models = config.getObject(key("falAdVideoModels"));
  return models === undefined ? undefined : JSON.stringify(models);
};

export const appSettings = (config: pulumi.Config, key: SettingKey) => {
  const plain = Object.fromEntries(
    Object.entries({
      DOCS_URL: "docsUrl",
      EMAIL_FROM: "emailFrom",
      FAL_MCP_URL: "falMcpUrl",
      FOURTHWALL_DEFAULT_PRODUCT_ID: "fourthwallDefaultProductId",
      FOURTHWALL_MCP_URL: "fourthwallMcpUrl",
      GUARDRAIL_INJECTION_THRESHOLD: "guardrailInjectionThreshold",
      GUARDRAIL_MODERATION_THRESHOLD: "guardrailModerationThreshold",
      GUARDRAIL_PII_THRESHOLD: "guardrailPiiThreshold",
      META_MCP_SCOPE: "metaMcpScope",
      META_MCP_URL: "metaMcpUrl",
      NEMOTRON_INPUT_PRICE: "nemotronInputPrice",
      // The Nemotron model per job (packages/core/src/model-router.ts).
      NEMOTRON_MODEL_DEFAULT: "nemotronModelDefault",
      NEMOTRON_MODEL_FAST: "nemotronModelFast",
      NEMOTRON_MODEL_REASONING: "nemotronModelReasoning",
      NEMOTRON_MODEL_SAFETY: "nemotronModelSafety",
      NEMOTRON_MODEL_VISION: "nemotronModelVision",
      NEMOTRON_OUTPUT_PRICE: "nemotronOutputPrice",
      PRIVACY_EMAIL: "privacyEmail",
      SUPPORT_EMAIL: "supportEmail",
      // Tavily Research's model for idea dossiers (packages/core/src/evidence.ts).
      TAVILY_RESEARCH_MODEL: "tavilyResearchModel",
      // Voice commands' fal speech-to-text endpoints
      // (packages/core/src/voice.ts).
      VOICE_STT_FALLBACK_MODEL: "voiceSttFallbackModel",
      VOICE_STT_MODEL: "voiceSttModel",
    }).map(([env, base]) => [env, config.require(key(base))])
  );
  return {
    ...plain,
    BILLING_CATALOG: JSON.stringify(
      config.requireObject(key("billingCatalog"))
    ),
    // A drop's fal models per art type (packages/core/src/art.ts).
    FAL_ART_MODELS: JSON.stringify(config.requireObject(key("falArtModels"))),
    MCP_WIDGET_RESOURCE_DOMAINS: config
      .requireObject<string[]>(key("mcpWidgetResourceDomains"))
      .join(","),
    PRICING_RULES: JSON.stringify(config.requireObject(key("pricingRules"))),
    // The fal endpoint for video ad clips (packages/core/src/video-ads.ts);
    // video ads are off in an environment that doesn't set it.
    ...optional("FAL_VIDEO_MODEL", config.get(key("falVideoModel"))),
    // The fal endpoints of director-made video ads
    // (packages/core/src/ad-video.ts); those ads are off without them.
    ...optional("FAL_AD_VIDEO_MODELS", adVideoModels(config, key)),
  } as Record<string, string>;
};

export const settingEnvs = (settings: Record<string, string>): Env[] =>
  Object.entries(settings).map(([name, value]) => ({ name, value }));

// An image build's env file (.github/workflows/deploy.yml): Varlock reads
// backquoted values as is, apart from escapes, so none may hold a backquote
// or a backslash.
export const buildEnv = (settings: Record<string, string>, mcp: string) =>
  Object.entries({ ...settings, MCP_URL: mcp })
    .map(([name, value]) => {
      if (/[`\\]/u.test(value)) {
        throw new Error(`${name} can't hold a backquote or a backslash`);
      }
      return `${name}=\`${value}\``;
    })
    .join("\n");
