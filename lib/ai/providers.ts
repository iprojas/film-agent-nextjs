import {
  customProvider,
  extractReasoningMiddleware,
  wrapLanguageModel,
} from "ai";
import { isTestEnvironment } from "../constants";
import { filmAgentClient, openaiClient } from "./openai";

export const myProvider = isTestEnvironment
  ? (() => {
      const {
        artifactModel,
        chatModel,
        filmAgentModel,
        reasoningModel,
        titleModel,
      } = require("./models.mock");
      return customProvider({
        languageModels: {
          "chat-model": chatModel,
          "film-agent": filmAgentModel,
          "chat-model-reasoning": reasoningModel,
          "title-model": titleModel,
          "artifact-model": artifactModel,
        },
      });
    })()
  : customProvider({
      languageModels: {
        "chat-model": openaiClient.languageModel("gpt-4o-mini"),
        "film-agent": filmAgentClient.languageModel("gpt-4o"),
        "chat-model-reasoning": wrapLanguageModel({
          model: openaiClient.languageModel("o4-mini"),
          middleware: extractReasoningMiddleware({ tagName: "think" }),
        }),
        "title-model": openaiClient.languageModel("gpt-4o-mini"),
        "artifact-model": openaiClient.languageModel("gpt-4o-mini"),
      },
    });
