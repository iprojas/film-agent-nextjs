import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getShotIndex } from "@/lib/mafi/corpus";
import type { ShotRecommendation } from "@/lib/mafi/types";

const OPENAI_MODEL = process.env.MAFI_OPENAI_MODEL ?? "gpt-4.1-mini";
const VECTOR_STORE_ID = process.env.MAFI_VECTOR_STORE_ID;
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1";

const chatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1),
});

const requestSchema = z.object({
  messages: z.array(chatMessageSchema).min(1),
});

const shotSchema = z.object({
  id: z.string(),
  dir: z.string().optional(),
  shotTitle: z.string().optional(),
  vimeoId: z.string().optional(),
  imageSrc: z.string().optional(),
  reason: z.string().optional(),
});

const responseSchema = z.object({
  answer: z.string(),
  shots: z.array(shotSchema).default([]),
});

const buildSystemPrompt = () => `You are an assistant that answers questions about the MAFI video archive. Always search the attached corpus using the file_search tool before answering. For every user question, return both a natural-language answer in the \"answer\" field and a list of relevant shots in the \"shots\" array.

Use the metadata fields in the markdown files as follows:
- \"name\" becomes dir.
- \"stage_name\" becomes shotTitle.
- \"genre\" becomes id.
- image.src becomes imageSrc.
- image.alt becomes vimeoId.

Only reference id values that exist in the corpus. If no shot is clearly relevant you may return an empty shots array but still fill answer.

Each shot must include a short reason explaining its relevance in the reason field.`;

const structuredResponseFormat = {
  type: "json_schema",
  json_schema: {
    name: "mafi_response",
    schema: {
      type: "object",
      required: ["answer", "shots"],
      properties: {
        answer: { type: "string" },
        shots: {
          type: "array",
          items: {
            type: "object",
            required: ["id"],
            properties: {
              id: { type: "string" },
              dir: { type: "string" },
              shotTitle: { type: "string" },
              vimeoId: { type: "string" },
              imageSrc: { type: "string" },
              reason: { type: "string" },
            },
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
  },
};

const buildOpenAIMessages = (messages: Array<{ role: "user" | "assistant"; content: string }>) => {
  const history = messages.map((message) => ({
    role: message.role,
    content: [
      {
        type: "text" as const,
        text: message.content,
      },
    ],
  }));

  return [
    {
      role: "system",
      content: [
        {
          type: "text" as const,
          text: buildSystemPrompt(),
        },
      ],
    },
    ...history,
  ];
};

const extractStructuredObject = (payload: any) => {
  if (!payload) {
    return null;
  }

  if (Array.isArray(payload.output)) {
    for (const output of payload.output) {
      if (!output?.content) {
        continue;
      }

      for (const item of output.content) {
        if (item.type === "json_schema" && item.json) {
          return item.json;
        }

        if (item.type === "output_text" && typeof item.text === "string") {
          try {
            return JSON.parse(item.text);
          } catch (error) {
            console.warn("Failed to parse output_text as JSON", error);
          }
        }
      }
    }
  }

  if (typeof payload.output_text === "string") {
    try {
      return JSON.parse(payload.output_text);
    } catch (error) {
      console.warn("Failed to parse output_text fallback", error);
    }
  }

  return null;
};

const fetchOpenAIResponse = async (body: unknown) => {
  const response = await fetch(`${OPENAI_BASE_URL}/responses`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`OpenAI request failed: ${response.status} ${errorText}`);
  }

  return response.json();
};

const buildFallbackShots = async (
  query: string
): Promise<{ answer: string; shots: ShotRecommendation[] }> => {
  const trimmedQuery = query.trim();
  const normalizedQuery = trimmedQuery.toLowerCase();
  const tokens = Array.from(
    new Set(
      normalizedQuery
        .split(/\s+/)
        .map((token) => token.trim())
        .filter(Boolean)
    )
  );

  const { shots } = await getShotIndex();

  const scored = shots
    .map((shot) => {
      const dirLower = shot.dir.toLowerCase();
      const titleLower = shot.shotTitle.toLowerCase();
      const descriptionLower = shot.description.toLowerCase();
      const reasonParts = new Set<string>();
      let score = 0;

      const bumpFromText = (
        text: string,
        weight: number,
        reason: string
      ) => {
        let matches = 0;
        for (const token of tokens) {
          if (token.length < 2) {
            continue;
          }
          if (text.includes(token)) {
            matches += 1;
          }
        }

        if (matches > 0) {
          score += matches * weight;
          reasonParts.add(reason);
        }
      };

      if (tokens.length === 0 && normalizedQuery) {
        if (dirLower.includes(normalizedQuery)) {
          score += 6;
          reasonParts.add("director name");
        }
        if (titleLower.includes(normalizedQuery)) {
          score += 4;
          reasonParts.add("title");
        }
        if (descriptionLower.includes(normalizedQuery)) {
          score += 2;
          reasonParts.add("description");
        }
      } else {
        bumpFromText(dirLower, 3, "director name");
        bumpFromText(titleLower, 2, "title");
        bumpFromText(descriptionLower, 1, "description");
      }

      if (score === 0) {
        return null;
      }

      const recommendation: ShotRecommendation = {
        ...shot,
        reason:
          reasonParts.size > 0
            ? `Matches your query in the ${Array.from(reasonParts).join(", ")}.`
            : "Matches your query keywords.",
      };

      return { score, recommendation };
    })
    .filter(
      (entry):
        entry is { score: number; recommendation: ShotRecommendation } =>
          Boolean(entry)
    )
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  if (scored.length === 0) {
    return {
      answer:
        "I couldn't find a matching shot in the local corpus right now. Please try rephrasing your question while I investigate the retrieval service.",
      shots: [],
    };
  }

  const topRecommendation = scored[0].recommendation;
  const answer =
    scored.length === 1
      ? `Here's a shot from ${topRecommendation.dir} titled "${topRecommendation.shotTitle}" that relates to your request.`
      : `Here are a few shots from the MAFI archive that relate to your request, starting with "${topRecommendation.shotTitle}" by ${topRecommendation.dir}.`;

  return {
    answer,
    shots: scored.map((entry) => entry.recommendation),
  };
};

export async function POST(request: Request) {
  let requestId: string | null = null;
  try {
    const json = await request.json();
    const parsed = requestSchema.safeParse(json);

    if (!parsed.success) {
      console.warn("[api/chat] Invalid request payload", { errors: parsed.error.flatten() });
      return Response.json(
        { error: "Invalid request payload" },
        { status: 400 }
      );
    }

    const { messages } = parsed.data;
    requestId = randomUUID();

    console.info("[api/chat] Received chat request", {
      requestId,
      messageCount: messages.length,
    });

    const openAIMessages = buildOpenAIMessages(messages);
    const requestBody = {
      model: OPENAI_MODEL,
      input: openAIMessages,
      response_format: structuredResponseFormat,
      tools: [{ type: "file_search" }],
      tool_resources: {
        file_search: {
          vector_store_ids: VECTOR_STORE_ID ? [VECTOR_STORE_ID] : [],
        },
      },
    };

    const hasApiKey = Boolean(OPENAI_API_KEY);
    const hasVectorStore = Boolean(VECTOR_STORE_ID);
    let payload: unknown = null;

    if (hasApiKey && hasVectorStore) {
      try {
        payload = await fetchOpenAIResponse(requestBody);
      } catch (error) {
        console.error("[api/chat] OpenAI request failed", {
          requestId,
          error,
          hasApiKey,
          hasVectorStore,
        });
      }
    } else {
      console.warn("[api/chat] Skipping OpenAI call due to missing configuration", {
        requestId,
        hasApiKey,
        hasVectorStore,
      });
    }

    if (payload) {
      const structured = extractStructuredObject(payload);
      const validated = responseSchema.safeParse(structured);

      if (validated.success) {
        const { shots: rawShots, answer } = validated.data;
        const { byId } = await getShotIndex();

        const shots: ShotRecommendation[] = rawShots
          .map((shot) => {
            const canonical = byId.get(shot.id);

            if (!canonical) {
              return null;
            }

            return {
              ...canonical,
              dir: shot.dir?.trim() || canonical.dir,
              shotTitle: shot.shotTitle?.trim() || canonical.shotTitle,
              imageSrc: shot.imageSrc?.trim() || canonical.imageSrc,
              vimeoId: shot.vimeoId?.trim() || canonical.vimeoId,
              reason:
                shot.reason?.trim() ||
                "Matches your request based on the corpus metadata.",
            } satisfies ShotRecommendation;
          })
          .filter((shot): shot is ShotRecommendation => Boolean(shot));

        console.info("[api/chat] Returning OpenAI response", {
          requestId,
          answerLength: answer.length,
          shotCount: shots.length,
        });

        return Response.json({ answer, shots });
      }

      console.error("[api/chat] Structured output validation failed", {
        requestId,
        structured,
      });
    }

    const fallback = await buildFallbackShots(
      messages[messages.length - 1]?.content ?? ""
    );

    console.warn("[api/chat] Using local fallback response", {
      requestId,
      shotCount: fallback.shots.length,
    });

    return Response.json(fallback);
  } catch (error) {
    console.error("[api/chat] Unhandled error", { requestId, error });
    return Response.json(
      { error: "Unable to process request" },
      { status: 500 }
    );
  }
}
