import "server-only";

import { embedMany } from "ai";
import { gateway } from "@ai-sdk/gateway";
import postgres from "postgres";

import type { Shot } from "@/lib/db/schema";

export type RetrievedShot = Shot & {
  chunkContent: string;
  similarity: number;
};

const DEFAULT_RESULT_LIMIT = 12;
const MAX_RESULT_LIMIT = 50;
export const DEFAULT_RETRIEVAL_TIMEOUT_MS = Number(
  process.env.MAFI_RETRIEVAL_TIMEOUT_MS ?? 15_000,
);
const embeddingModel = gateway.textEmbeddingModel("openai/text-embedding-3-small");

type MafiRetrievalTimeoutStage = "embedding" | "query";

export class MafiRetrievalTimeoutError extends Error {
  stage: MafiRetrievalTimeoutStage;
  timeoutMs: number;

  constructor(stage: MafiRetrievalTimeoutStage, timeoutMs: number, reason?: unknown) {
    super(`MAFI retrieval ${stage} timed out after ${timeoutMs}ms`);
    this.name = "MafiRetrievalTimeoutError";
    this.stage = stage;
    this.timeoutMs = timeoutMs;

    if (reason) {
      this.cause = reason;
    }
  }
}

let sqlClient: ReturnType<typeof postgres> | null = null;

function getSqlClient() {
  if (!process.env.POSTGRES_URL) {
    throw new Error("POSTGRES_URL is not defined");
  }

  if (!sqlClient) {
    sqlClient = postgres(process.env.POSTGRES_URL, { max: 1 });
  }

  return sqlClient;
}

function createAbortSignalWithTimeout(
  timeoutMs: number,
  existingSignal?: AbortSignal,
) {
  if (existingSignal) {
    return { signal: existingSignal, cancel: () => {} };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort(new Error(`MAFI retrieval timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  if (typeof (timeoutId as NodeJS.Timeout).unref === "function") {
    (timeoutId as NodeJS.Timeout).unref();
  }

  return {
    signal: controller.signal,
    cancel: () => clearTimeout(timeoutId),
  };
}

export function isAbortError(error: unknown): boolean {
  if (typeof DOMException !== "undefined" && error instanceof DOMException) {
    return error.name === "AbortError" || error.name === "TimeoutError";
  }

  return error instanceof Error && error.name === "AbortError";
}

function rejectOnAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
  stage: MafiRetrievalTimeoutStage,
  timeoutMs: number,
) {
  if (!signal) {
    return promise;
  }

  if (signal.aborted) {
    return Promise.reject(
      new MafiRetrievalTimeoutError(stage, timeoutMs, signal.reason),
    );
  }

  return new Promise<T>((resolve, reject) => {
    const cleanup = () => signal.removeEventListener("abort", onAbort);

    const onAbort = () => {
      cleanup();
      reject(new MafiRetrievalTimeoutError(stage, timeoutMs, signal.reason));
    };

    promise
      .then((value) => {
        cleanup();
        resolve(value);
      })
      .catch((error) => {
        cleanup();
        reject(error);
      });

    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function buildVectorLiteral(embedding: number[]): string {
  const formatted = embedding.map((value) => Number(value).toFixed(6));
  return `[${formatted.join(",")}]`;
}

type RetrievedShotRow = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  vimeoUrl: string | null;
  date: string | null;
  place: string | null;
  author: string | null;
  geotag: string | null;
  tags: string[];
  checksum: string;
  createdAt: Date;
  updatedAt: Date;
  chunkContent: string;
  similarity: number;
};

type RetrieveRelevantShotsOptions = {
  limit?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
};

export async function retrieveRelevantShots(
  query: string,
  { limit = DEFAULT_RESULT_LIMIT, signal, timeoutMs }: RetrieveRelevantShotsOptions = {}
): Promise<RetrievedShot[]> {
  const normalizedQuery = query.replace(/\s+/g, " ").trim();
  if (!normalizedQuery) {
    return [];
  }

  const effectiveTimeoutMs = timeoutMs ?? DEFAULT_RETRIEVAL_TIMEOUT_MS;
  const { signal: abortSignal, cancel } = createAbortSignalWithTimeout(
    effectiveTimeoutMs,
    signal,
  );

  try {
    const { embeddings } = await embedMany({
      model: embeddingModel,
      values: [normalizedQuery],
      signal: abortSignal,
    }).catch((error) => {
      if (isAbortError(error)) {
        throw new MafiRetrievalTimeoutError("embedding", effectiveTimeoutMs, error);
      }

      throw error;
    });

    const [queryEmbedding] = embeddings ?? [];
    if (!queryEmbedding?.length) {
      return [];
    }

    const vectorLiteral = buildVectorLiteral(queryEmbedding);
    const safeLimit = Math.max(1, Math.min(limit, MAX_RESULT_LIMIT));

    const rows = await rejectOnAbort(
      getSqlClient().unsafe<RetrievedShotRow[]>(
        `
    SELECT
      s.id,
      s.slug,
      s.title,
      s.description,
      s.vimeo_url AS "vimeoUrl",
      s.date,
      s.place,
      s.author,
      s.geotag,
      s.tags,
      s.checksum,
      s.created_at AS "createdAt",
      s.updated_at AS "updatedAt",
      se.content AS "chunkContent",
      1 - (se.embedding <=> '${vectorLiteral}'::vector) AS "similarity"
    FROM shot_embeddings se
    JOIN shots s ON s.id = se.shot_id
    ORDER BY se.embedding <=> '${vectorLiteral}'::vector
    LIMIT ${safeLimit}
  `,
      ),
      abortSignal,
      "query",
      effectiveTimeoutMs,
    );

    return rows.map((row) => ({
      ...row,
      similarity: Number(row.similarity),
    }));
  } finally {
    cancel();
  }
}
