# Film Agent

Film Agent is a Next.js App Router experience that combines the Vercel AI SDK with a retrieval pipeline over the MAFI audiovisual archive. The app streams chat completions, generates curated playlists, and stores conversations plus artifacts in Postgres-backed tables.

## Modular architecture
- **System prompt**: Conversation runs through layered prompts: a friendly baseline, geolocation hints, and the artifacts tool guide for code/doc generation, while the Archivo mode uses a specialized Spanish curation prompt (`AGENTE_FILMICO_SYSTEM_PROMPT`). These prompts sit in `lib/ai/prompts.ts`, making the assistant’s behavior explicitly modular.
- **Corpus**: Archive-specific context is added only when the user selects Archivo mode. The API handler retrieves relevant shots via embeddings and feeds them to the playlist generator, then renders both chat text and a structured document (playlist artifact) back to the UI stream.
- **Interface**: `app/(chat)/api/chat/route.ts` orchestrates both flows. In Archivo mode it streams an object response for the playlist and writes an artifact; otherwise it streams regular chat completions with tool calls. This separation lets you swap the corpus or turn Archivo off without touching the core chat UI.

## Configuration and customization
- **Change the system prompt**: Tweak the base, artifact, or Archivo prompts in `lib/ai/prompts.ts` to alter tone or tool policy. The same file also defines the request-hint wrapper so you can add or remove context from incoming geo headers.
- **Switch models or APIs**: `lib/ai/providers.ts` wires model aliases (`chat-model`, `film-agent`, `title-model`, `artifact-model`) to the Vercel AI Gateway by default, and lets you override the Archivo gateway via `AI_GATEWAY_FILM_AGENT_BASE_URL`/`AI_GATEWAY_FILM_AGENT_API_KEY`. Adjust those bindings to point at other providers or model IDs.
- **Control length/verbosity**: Chat completions are limited with `stepCountIs(5)` and streamed with word-level smoothing; the Archivo flow condenses responses through `buildPlaylistSummary`. Modify these stops or the summary helpers in `app/(chat)/api/chat/route.ts` to make replies shorter, longer, or more detailed.

## Collection and data layer
- **Ingestion**: `scripts/ingest-mafi-shots.ts` reads Markdown files from `data/mafi-shots`, normalizes metadata, computes embeddings (`generateShotEmbeddings`), and upserts both shots and their vectors into Postgres tables. You can point the script at another source directory or schema to onboard a different corpus.
- **Retrieval**: `lib/ai/mafi-retrieval.ts` embeds the user query with `embedMany` (through the AI Gateway), runs a `pgvector` similarity search against `shot_embeddings`, and caches both embeddings and results in memory with time-to-live limits. Swapping to another database would mean replacing the Postgres client and query while keeping the same retrieval interface.
- **Persistence**: `lib/db/queries.ts` uses Drizzle with `postgres-js` to create users, chats, messages, documents, and votes. To target another provider, replace the Postgres client and adjust the Drizzle schema mappings while keeping the query helpers stable.

## Open-source license
This project is licensed under the MIT License, covering all source files in this repository. See `LICENSE` for full terms.
