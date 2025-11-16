import type { MessageMode } from "../types";

export const DEFAULT_CHAT_MODEL: string = "chat-model";

export type ChatModel = {
  id: string;
  name: string;
  description: string;
  forcedMode?: MessageMode;
};

export const chatModels: ChatModel[] = [
  {
    id: "chat-model",
    name: "GPT-4o mini",
    description: "Fast multimodal OpenAI model for everyday chat and tools",
  },
  {
    id: "chat-model-reasoning",
    name: "OpenAI o4 mini",
    description: "Reasoning-optimized model for complex analytical prompts",
  },
  {
    id: "film-agent",
    name: "Agente Fílmico",
    description:
      "Recupera planos del archivo MAFI y arma playlists curatoriales.",
    forcedMode: "archivo",
  },
];
