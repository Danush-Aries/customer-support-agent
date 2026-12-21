"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { ChatMessage, Message, KBSource } from "@/components/ChatMessage";
import { ChatInput } from "@/components/ChatInput";
import { Bot, RefreshCw, Sparkles } from "lucide-react";
import { searchKnowledgeBase } from "@/lib/rag";

// The final metadata line may arrive over several SSE events.
function replyText(text: string, streaming: boolean) {
  const lastLine = text.slice(text.lastIndexOf("\n") + 1);
  if (streaming && "METADATA:".startsWith(lastLine)) {
    return text.slice(0, text.length - lastLine.length).trim();
  }
  return text.replace(/(?:^|\n)METADATA:[^\n]*\s*$/, "").trim();
}

const WELCOME_MESSAGE: Message = {
  id: "welcome",
  role: "assistant",
  content:
    "Hi there! I'm your AI support assistant, powered by Claude. I have access to our knowledge base and can help you with account issues, billing questions, technical problems, and more.\n\nWhat can I help you with today?",
};

export default function ChatPage({ local }: { local: boolean }) {
  const welcome = local ? {
    ...WELCOME_MESSAGE,
    content: "Search ten support articles by keyword. Try ‘reset password’, ‘refund’ or ‘2FA’. Set ANTHROPIC_API_KEY on the server to enable AI chat.",
  } : WELCOME_MESSAGE;
  const [messages, setMessages] = useState<Message[]>([welcome]);
  const [isLoading, setIsLoading] = useState(false);
  const [agentRequested, setAgentRequested] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const pending = useRef<AbortController | null>(null);

  // Auto-scroll to bottom
  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);

  const handleSend = async (userText: string) => {
    if (isLoading) return;

    const userMessage: Message = {
      id: `user-${Date.now()}`,
      role: "user",
      content: userText,
    };

    const assistantId = `assistant-${Date.now()}`;
    if (local) {
      const [article] = searchKnowledgeBase(userText, 1).articles;
      const reply: Message = {
        id: assistantId,
        role: "assistant",
        content: article ? article.content : "No matching article. Try a topic like billing, login or export.",
        sources: article ? [{ id: article.id, title: article.title, category: article.category }] : [],
      };
      setMessages(prev => [...prev, userMessage, reply]);
      return;
    }
    const streamingMessage: Message = {
      id: assistantId,
      role: "assistant",
      content: "",
      isStreaming: true,
      thinkingStreaming: false,
    };

    setMessages((prev) => [...prev, userMessage, streamingMessage]);
    const request = new AbortController();
    pending.current = request;
    setIsLoading(true);

    try {
      // Build conversation history for the API (exclude streaming placeholder and welcome)
      const history = [...messages, userMessage]
        .filter((m) => m.id !== "welcome" && !m.failed)
        .map((m) => ({
          role: m.role,
          content: m.content,
        }));

      const response = await fetch("/api/chat", {
        method: "POST",
        signal: request.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history }),
      });

      if (!response.ok) {
        if (response.status === 503) throw new Error("This demo needs a server API key to answer questions.");
        if (response.status === 413) throw new Error("Conversation too large. Start a new conversation.");
        throw new Error("Could not send your message. Please try again.");
      }

      if (!response.body) throw new Error("No response body");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      // Track accumulated state for the streaming message
      let thinkingText = "";
      let responseText = "";
      let kbSources: KBSource[] = [];
      let complete = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        // Process complete SSE events
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const data = line.slice(6).trim();
          if (!data) continue;

          const event = JSON.parse(data);

          switch (event.type) {
            case "kb_sources":
              kbSources = event.sources ?? [];
              break;

            case "thinking_start":
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, thinkingStreaming: true }
                    : m
                )
              );
              break;

            case "thinking_delta":
              thinkingText += event.delta ?? "";
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, thinking: thinkingText }
                    : m
                )
              );
              break;

            case "thinking_stop":
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, thinkingStreaming: false }
                    : m
                )
              );
              break;

            case "text_start":
              // Text block starting — nothing special needed
              break;

            case "text_delta":
              responseText += event.delta ?? "";
              const visibleText = replyText(responseText, true);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, content: visibleText }
                    : m
                )
              );
              break;

            case "done":
              complete = true;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        content: replyText(responseText, false),
                        thinking: thinkingText || undefined,
                        isStreaming: false,
                        thinkingStreaming: false,
                        mood: event.mood ?? "neutral",
                        suggestAgent: event.suggestAgent ?? false,
                        sources: kbSources.filter(source => event.sources.includes(source.id)),
                      }
                    : m
                )
              );
              break;

            case "error":
              throw new Error(event.message ?? "Stream error");
          }
        }
      }
      if (!complete) throw new Error("Response interrupted. Please try again.");
    } catch (err) {
      if (request.signal.aborted) return;
      const errorMsg = err instanceof Error && err.constructor === Error
        ? err.message : "Could not read the reply. Please try again.";
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: errorMsg,
                failed: true,
                isStreaming: false,
                thinkingStreaming: false,
                thinking: undefined,
              }
            : m
        )
      );
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setIsLoading(false);
      }
    }
  };

  const handleReset = () => {
    pending.current?.abort();
    pending.current = null;
    setIsLoading(false);
    setMessages([welcome]);
    setAgentRequested(false);
  };

  const handleRequestAgent = () => {
    setAgentRequested(true);
  };

  return (
    <div className="flex flex-col h-dvh bg-gradient-to-br from-slate-50 to-blue-50">
      {/* Header */}
      <header className="flex-shrink-0 bg-white/80 backdrop-blur-sm border-b border-border shadow-sm">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-500 to-blue-500 flex items-center justify-center shadow-sm">
              <Bot className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-foreground leading-tight">
                Customer Support AI
              </h1>
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                <Sparkles className="w-3 h-3" />
                {local ? "Local article search" : "Powered by Claude"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleReset}
              aria-label="Start new conversation"
              title="Start new conversation"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Agent requested banner */}
      {agentRequested && (
        <div className="flex-shrink-0 bg-amber-50 border-b border-amber-200 py-2 px-4">
          <p role="status" className="text-xs text-amber-700 text-center font-medium">
            This demo has no live agents. Contact your service provider through its official support channel.
          </p>
        </div>
      )}

      {/* Messages */}
      <div
        role="log"
        aria-label="Conversation"
        className="flex-1 overflow-y-auto"
      >
        <div className="max-w-4xl mx-auto px-4 py-6 space-y-6">
          {messages.map((message) => (
            <ChatMessage
              key={message.id}
              message={message}
              onRequestAgent={handleRequestAgent}
            />
          ))}

          {/* Typing indicator when loading but no streaming message yet */}
          {isLoading && !messages.some((m) => m.isStreaming) && (
            <div className="flex gap-3">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-violet-500 to-blue-500 flex items-center justify-center flex-shrink-0">
                <Bot className="w-4 h-4 text-white" />
              </div>
              <div className="bg-card border border-border rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm">
                <div className="flex gap-1 items-center h-4">
                  <span className="w-2 h-2 rounded-full bg-muted-foreground animate-bounce" style={{ animationDelay: "0ms" }} />
                  <span className="w-2 h-2 rounded-full bg-muted-foreground animate-bounce" style={{ animationDelay: "150ms" }} />
                  <span className="w-2 h-2 rounded-full bg-muted-foreground animate-bounce" style={{ animationDelay: "300ms" }} />
                </div>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Input area */}
      <div className="flex-shrink-0 bg-white/80 backdrop-blur-sm border-t border-border">
        <div className="max-w-4xl mx-auto px-4 py-3">
          <ChatInput
            onSend={handleSend}
            isLoading={isLoading}
          />
          <p className="text-center text-xs text-muted-foreground mt-2">
            {local ? "Search runs in this browser." : "AI responses may not always be accurate."} For urgent issues, contact support directly.
          </p>
        </div>
      </div>
    </div>
  );
}
