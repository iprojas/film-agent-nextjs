import { createOpenAI } from "@ai-sdk/openai";
import { isTestEnvironment } from "../constants";

type ClientConfig = {
  apiKey?: string;
  baseURL?: string;
  organization?: string;
  project?: string;
};

function createClient({ apiKey, baseURL, organization, project }: ClientConfig) {
  if (!apiKey && !isTestEnvironment) {
    console.warn(
      "OPENAI_API_KEY is not set. Requests to OpenAI will fail until it is configured.",
    );
  }

  return createOpenAI({
    apiKey: apiKey || "",
    baseURL,
    organization,
    project,
  });
}

const defaultClient = createClient({
  apiKey: process.env.OPENAI_API_KEY,
  baseURL: process.env.OPENAI_BASE_URL,
  organization: process.env.OPENAI_ORGANIZATION,
  project: process.env.OPENAI_PROJECT,
});

const shouldUseCustomFilmAgentClient =
  Boolean(process.env.OPENAI_FILM_AGENT_API_KEY) ||
  Boolean(process.env.OPENAI_FILM_AGENT_BASE_URL) ||
  Boolean(process.env.OPENAI_FILM_AGENT_ORGANIZATION) ||
  Boolean(process.env.OPENAI_FILM_AGENT_PROJECT);

const filmAgentClient = shouldUseCustomFilmAgentClient
  ? createClient({
      apiKey: process.env.OPENAI_FILM_AGENT_API_KEY || process.env.OPENAI_API_KEY,
      baseURL: process.env.OPENAI_FILM_AGENT_BASE_URL || process.env.OPENAI_BASE_URL,
      organization:
        process.env.OPENAI_FILM_AGENT_ORGANIZATION || process.env.OPENAI_ORGANIZATION,
      project: process.env.OPENAI_FILM_AGENT_PROJECT || process.env.OPENAI_PROJECT,
    })
  : defaultClient;

export { defaultClient as openaiClient, filmAgentClient };
