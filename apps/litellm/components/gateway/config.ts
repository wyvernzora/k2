import { stringify } from "yaml";

import { GEMMA_PORT, GX10_SERVICE, QWEN_PORT } from "../../constants.js";

export const CONFIG = stringify({
  model_list: [model("local-deep", "qwen4", QWEN_PORT, 262144), model("local-fast", "gemma-4", GEMMA_PORT, 32768)],
  general_settings: {
    master_key: "os.environ/LITELLM_MASTER_KEY",
    database_url: "os.environ/DATABASE_URL",
    store_model_in_db: false,
    store_prompts_in_spend_logs: false,
  },
  litellm_settings: {
    callbacks: ["prometheus"],
    require_auth_for_metrics_endpoint: true,
    turn_off_message_logging: true,
    request_timeout: 1800,
  },
  router_settings: { num_retries: 0, fallbacks: [] },
});

function model(alias: string, id: string, port: number, context: number) {
  return {
    model_name: alias,
    litellm_params: {
      model: `openai/${id}`,
      api_base: `http://${GX10_SERVICE}:${port}/v1`,
      // The OpenAI client requires a nonempty value. Tailscale authenticates the peer.
      api_key: "unused",
      timeout: 1800,
    },
    model_info: { mode: "chat", max_tokens: context, supports_function_calling: true },
  };
}
