"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { ChatHeader } from "@/components/chat-header";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useArtifactSelector } from "@/hooks/use-artifact";
import { useAutoResume } from "@/hooks/use-auto-resume";
import { useChatVisibility } from "@/hooks/use-chat-visibility";
import type { Vote } from "@/lib/db/schema";
import { chatModels } from "@/lib/ai/models";
import { STREAM_TROUBLESHOOTING_MESSAGE } from "@/lib/constants";
import { ChatSDKError } from "@/lib/errors";
import type { Attachment, ChatMessage, MessageMode } from "@/lib/types";
import type { AppUsage } from "@/lib/usage";
import { fetcher, fetchWithErrorHandlers, generateUUID } from "@/lib/utils";
import { Artifact } from "./artifact";
import { useDataStream } from "./data-stream-provider";
import { Messages } from "./messages";
import { MultimodalInput } from "./multimodal-input";
import { getChatHistoryPaginationKey } from "./sidebar-history";
import { toast } from "./toast";
import type { VisibilityType } from "./visibility-selector";

const WATCHDOG_TIMEOUT_MS = 15_000;

type TelemetryGlobal = typeof window & {
  posthog?: { capture?: (event: string, properties?: Record<string, unknown>) => void };
  Sentry?: {
    captureMessage?: (
      message: string,
      options?: { level?: string; extra?: Record<string, unknown> }
    ) => void;
  };
};

export function Chat({
  id,
  initialMessages,
  initialChatModel,
  initialVisibilityType,
  isReadonly,
  autoResume,
  initialLastContext,
}: {
  id: string;
  initialMessages: ChatMessage[];
  initialChatModel: string;
  initialVisibilityType: VisibilityType;
  isReadonly: boolean;
  autoResume: boolean;
  initialLastContext?: AppUsage;
}) {
  const { visibilityType } = useChatVisibility({
    chatId: id,
    initialVisibilityType,
  });

  const { mutate } = useSWRConfig();
  const { setDataStream } = useDataStream();

  const [input, setInput] = useState<string>("");
  const initialModel = chatModels.find((model) => model.id === initialChatModel);

  const [usage, setUsage] = useState<AppUsage | undefined>(initialLastContext);
  const [showCreditCardAlert, setShowCreditCardAlert] = useState(false);
  const [currentModelId, setCurrentModelId] = useState(initialChatModel);
  const currentModelIdRef = useRef(currentModelId);
  const [messageMode, setMessageMode] = useState<MessageMode>(
    initialModel?.forcedMode ?? "default"
  );
  const [isWatchdogDialogOpen, setIsWatchdogDialogOpen] = useState(false);
  const [retryAvailable, setRetryAvailable] = useState(false);
  const watchdogTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleWatchdogTimeoutRef = useRef<() => void>(() => {});
  const isStreamingRef = useRef(false);
  const lastUserMessageRef = useRef<ChatMessage | undefined>();

  const logWatchdogTelemetry = useCallback(() => {
    if (typeof window === "undefined") {
      return;
    }

    const globalWindow = window as TelemetryGlobal;
    console.warn("Chat watchdog timeout", { chatId: id });
    globalWindow.posthog?.capture?.("chat_watchdog_timeout", { chatId: id });
    globalWindow.Sentry?.captureMessage?.("chat_watchdog_timeout", {
      level: "warning",
      extra: { chatId: id },
    });
  }, [id]);

  const clearWatchdogTimer = useCallback(() => {
    if (watchdogTimerRef.current) {
      clearTimeout(watchdogTimerRef.current);
      watchdogTimerRef.current = null;
    }
  }, []);

  const resetWatchdogTimer = useCallback(() => {
    clearWatchdogTimer();
    watchdogTimerRef.current = setTimeout(() => {
      handleWatchdogTimeoutRef.current();
    }, WATCHDOG_TIMEOUT_MS);
  }, [clearWatchdogTimer]);

  useEffect(() => {
    currentModelIdRef.current = currentModelId;
  }, [currentModelId]);

  const handleModelChange = useCallback((modelId: string) => {
    setCurrentModelId(modelId);
    setMessageMode((prevMode) => {
      const selectedModel = chatModels.find((model) => model.id === modelId);

      if (selectedModel?.forcedMode) {
        return selectedModel.forcedMode;
      }

      return prevMode === "archivo" ? "default" : prevMode;
    });
  }, []);

  const handleModeChange = useCallback(
    (mode: MessageMode) => {
      if (mode === "archivo" && currentModelId !== "film-agent") {
        setCurrentModelId("film-agent");
      }

      setMessageMode(mode);
    },
    [currentModelId]
  );

  const {
    messages,
    setMessages,
    sendMessage,
    status,
    stop,
    regenerate,
    resumeStream,
  } = useChat<ChatMessage>({
    id,
    messages: initialMessages,
    experimental_throttle: 100,
    generateId: generateUUID,
    transport: new DefaultChatTransport({
      api: "/api/chat",
      fetch: fetchWithErrorHandlers,
      prepareSendMessagesRequest(request) {
        return {
          body: {
            id: request.id,
            message: request.messages.at(-1),
            selectedChatModel: currentModelIdRef.current,
            selectedVisibilityType: visibilityType,
            ...request.body,
          },
        };
      },
    }),
    onData: (dataPart) => {
      if (isStreamingRef.current) {
        resetWatchdogTimer();
      }

      setDataStream((ds) => (ds ? [...ds, dataPart] : []));
      if (dataPart.type === "data-usage") {
        setUsage(dataPart.data);
      }
    },
    onFinish: () => {
      clearWatchdogTimer();
      setIsWatchdogDialogOpen(false);
      mutate(unstable_serialize(getChatHistoryPaginationKey));
    },
    onError: (error) => {
      clearWatchdogTimer();
      setIsWatchdogDialogOpen(false);
      if (error instanceof ChatSDKError) {
        // Check if it's a credit card error
        if (
          error.message?.includes("AI Gateway requires a valid credit card")
        ) {
          setShowCreditCardAlert(true);
        } else {
          toast({
            type: "error",
            description: error.message,
          });
        }
        return;
      }

      toast({
        type: "error",
        description: STREAM_TROUBLESHOOTING_MESSAGE,
      });
    },
  });

  isStreamingRef.current = status === "streaming";

  useEffect(() => {
    handleWatchdogTimeoutRef.current = () => {
      clearWatchdogTimer();
      stop();
      toast({
        type: "error",
        description:
          "We lost contact with the AI. Refresh or check the API connection, then try again.",
      });
      setIsWatchdogDialogOpen(true);
      logWatchdogTelemetry();
    };
  }, [clearWatchdogTimer, logWatchdogTelemetry, stop]);

  useEffect(() => {
    if (status === "streaming") {
      setIsWatchdogDialogOpen(false);
      resetWatchdogTimer();
    } else {
      clearWatchdogTimer();
    }
  }, [status, resetWatchdogTimer, clearWatchdogTimer]);

  useEffect(() => {
    return () => {
      clearWatchdogTimer();
    };
  }, [clearWatchdogTimer]);

  useEffect(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const message = messages[i];
      if (message.role === "user") {
        lastUserMessageRef.current = message;
        setRetryAvailable(true);
        return;
      }
    }

    lastUserMessageRef.current = undefined;
    setRetryAvailable(false);
  }, [messages]);

  const handleRetry = useCallback(() => {
    const lastMessage = lastUserMessageRef.current;
    if (!lastMessage) {
      return;
    }

    sendMessage({
      role: "user",
      mode: lastMessage.mode ?? "default",
      parts: lastMessage.parts,
    });

    setIsWatchdogDialogOpen(false);
  }, [sendMessage]);

  const searchParams = useSearchParams();
  const query = searchParams.get("query");

  const [hasAppendedQuery, setHasAppendedQuery] = useState(false);

  useEffect(() => {
    if (query && !hasAppendedQuery) {
      sendMessage({
        role: "user" as const,
        mode: "default",
        parts: [{ type: "text", text: query }],
      });

      setHasAppendedQuery(true);
      window.history.replaceState({}, "", `/chat/${id}`);
    }
  }, [query, sendMessage, hasAppendedQuery, id]);

  const { data: votes } = useSWR<Vote[]>(
    messages.length >= 2 ? `/api/vote?chatId=${id}` : null,
    fetcher
  );

  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const isArtifactVisible = useArtifactSelector((state) => state.isVisible);

  useAutoResume({
    autoResume,
    initialMessages,
    resumeStream,
    setMessages,
  });

  return (
    <>
      <div className="overscroll-behavior-contain flex h-dvh min-w-0 touch-pan-y flex-col bg-background">
        <ChatHeader
          chatId={id}
          isReadonly={isReadonly}
          selectedVisibilityType={initialVisibilityType}
        />

        <Messages
          chatId={id}
          isArtifactVisible={isArtifactVisible}
          isReadonly={isReadonly}
          messages={messages}
          regenerate={regenerate}
          selectedModelId={currentModelId}
          setMessages={setMessages}
          status={status}
          votes={votes}
        />

        <div className="sticky bottom-0 z-1 mx-auto flex w-full max-w-4xl gap-2 border-t-0 bg-background px-2 pb-3 md:px-4 md:pb-4">
          {!isReadonly && (
            <MultimodalInput
              attachments={attachments}
              chatId={id}
              input={input}
              messages={messages}
              onModelChange={handleModelChange}
              selectedModelId={currentModelId}
              selectedVisibilityType={visibilityType}
              sendMessage={sendMessage}
              messageMode={messageMode}
              onModeChange={handleModeChange}
              setAttachments={setAttachments}
              setInput={setInput}
              setMessages={setMessages}
              status={status}
              stop={stop}
              usage={usage}
            />
          )}
        </div>
      </div>

      <Artifact
        attachments={attachments}
        chatId={id}
        input={input}
        isReadonly={isReadonly}
        messageMode={messageMode}
        messages={messages}
        onModeChange={setMessageMode}
        regenerate={regenerate}
        selectedModelId={currentModelId}
        selectedVisibilityType={visibilityType}
        sendMessage={sendMessage}
        setAttachments={setAttachments}
        setInput={setInput}
        setMessages={setMessages}
        status={status}
        stop={stop}
        votes={votes}
      />

      <AlertDialog
        onOpenChange={setShowCreditCardAlert}
        open={showCreditCardAlert}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Activate AI Gateway</AlertDialogTitle>
            <AlertDialogDescription>
              This application requires{" "}
              {process.env.NODE_ENV === "production" ? "the owner" : "you"} to
              activate Vercel AI Gateway.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                window.open(
                  "https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai%3Fmodal%3Dadd-credit-card",
                  "_blank"
                );
                window.location.href = "/";
              }}
            >
              Activate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        onOpenChange={setIsWatchdogDialogOpen}
        open={isWatchdogDialogOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Connection interrupted</AlertDialogTitle>
            <AlertDialogDescription>
              We stopped receiving data from the AI. Refresh the page or check the API
              connection, then try again. You can also retry your last message below.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Dismiss</AlertDialogCancel>
            <AlertDialogAction disabled={!retryAvailable} onClick={handleRetry}>
              Retry last message
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
