import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Bot,
  Check,
  Copy,
  Loader2,
  RotateCcw,
  Terminal,
  User,
} from 'lucide-react';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

interface AIBrowserViewProps {
  initialPrompt?: string;
  lowEnd?: boolean;
}

const STARTER_PROMPTS = [
  {
    title: 'Homework & Study',
    prompt: 'Explain photosynthesis step by step like I am studying for a quiz.',
  },
  {
    title: 'Code Helper',
    prompt: 'Write a clean JavaScript function that removes duplicates from an array and explain how it works.',
  },
  {
    title: 'Game Strategy',
    prompt: 'Give me top build tips to win higher danger waves in Brotato.',
  },
  {
    title: 'Quick Summary',
    prompt: 'Summarize the main causes and timeline of the Space Race in 5 bullet points.',
  },
];

function renderInlineFormatting(line: string, keyPrefix: string): React.ReactNode[] {
  const tokens = line.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return tokens.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={`${keyPrefix}-c-${idx}`}
          className="px-1.5 py-0.5 rounded bg-black/35 border border-white/10 font-mono text-[12px] text-[#e9e4ff]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <strong key={`${keyPrefix}-b-${idx}`} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={`${keyPrefix}-t-${idx}`}>{part}</React.Fragment>;
  });
}

function FormattedReply({ text }: { text: string }) {
  const segments = text.split(/(```[\s\S]*?```)/g);
  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-[#e6e3f5]">
      {segments.map((seg, sIdx) => {
        if (seg.startsWith('```') && seg.endsWith('```')) {
          const inner = seg.slice(3, -3).replace(/^\w+\n/, '').trimEnd();
          return (
            <pre
              key={`pre-${sIdx}`}
              className="rounded-xl bg-black/45 border border-white/[0.1] p-3 overflow-x-auto font-mono text-xs text-[#e2ddff]"
            >
              <code>{inner}</code>
            </pre>
          );
        }

        const lines = seg.split('\n');
        return (
          <div key={`blk-${sIdx}`} className="space-y-1.5">
            {lines.map((line, lIdx) => {
              const trimmed = line.trim();
              if (!trimmed) return <div key={`sp-${lIdx}`} className="h-1" />;
              if (/^#{1,3}\s+/.test(trimmed)) {
                const headingText = trimmed.replace(/^#{1,3}\s+/, '');
                return (
                  <p key={`h-${lIdx}`} className="font-display font-semibold text-white pt-1">
                    {renderInlineFormatting(headingText, `${sIdx}-${lIdx}`)}
                  </p>
                );
              }
              if (/^[-*]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
                return (
                  <p key={`li-${lIdx}`} className="pl-3 border-l border-white/15">
                    {renderInlineFormatting(trimmed, `${sIdx}-${lIdx}`)}
                  </p>
                );
              }
              return (
                <p key={`p-${lIdx}`}>
                  {renderInlineFormatting(line, `${sIdx}-${lIdx}`)}
                </p>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

export function AIBrowserView({
  initialPrompt = '',
  lowEnd = false,
}: AIBrowserViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const lastSeedRef = useRef('');

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: lowEnd ? 'auto' : 'smooth' });
  }, [messages, loading, lowEnd]);

  const requestReply = async (historyToSend: ChatMessage[]) => {
    setError(null);
    setLoading(true);
    try {
      const resp = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: historyToSend.map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        reply?: string;
        error?: string;
      };
      if (!resp.ok || !data.reply) {
        throw new Error(data.error || `AI request failed (${resp.status})`);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.reply!,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to get AI response');
    } finally {
      setLoading(false);
    }
  };

  const sendMessage = async (rawText: string) => {
    const prompt = rawText.trim();
    if (!prompt || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: prompt,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    await requestReply(nextHistory);
  };

  const retryLast = () => {
    if (loading || messages.length === 0) return;
    void requestReply(messages);
  };

  useEffect(() => {
    const seed = initialPrompt.trim();
    if (seed && seed !== lastSeedRef.current) {
      lastSeedRef.current = seed;
      void sendMessage(seed);
    }
  }, [initialPrompt]);

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1600);
    }).catch(() => {});
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  };

  return (
    <div className="relative z-10 mx-auto max-w-[1040px] px-3 sm:px-6 pt-1 pb-24 flex flex-col h-[calc(100dvh-64px)]">
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 mb-3 rounded-2xl border border-white/[0.11] bg-[rgb(var(--vesper-surface-rgb)/0.84)] backdrop-blur-2xl shadow-lg">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[rgb(var(--vesper-glow-rgb)/0.2)] border border-[rgb(var(--vesper-glow-rgb)/0.35)] flex items-center justify-center shrink-0">
            <Bot className="w-4 h-4 text-[var(--vesper-accent)]" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-sm sm:text-base font-semibold text-white truncate">
              Vesper AI
            </h1>
            <p className="text-[11px] text-[#9e9bb8] truncate">
              Ask questions, get homework help, or write code
            </p>
          </div>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setMessages([]);
              setError(null);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[#cbc7e3] hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New chat</span>
          </button>
        )}
      </div>

      {/* Chat Transcript Stage */}
      <div className="flex-1 min-h-0 flex flex-col rounded-2xl border border-white/[0.11] bg-[rgb(var(--vesper-surface-rgb)/0.72)] overflow-hidden shadow-2xl">
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4">
          {messages.length === 0 ? (
            <div className="min-h-full flex flex-col items-center justify-center py-8 text-center">
              <div className="w-14 h-14 rounded-2xl bg-[rgb(var(--vesper-glow-rgb)/0.16)] border border-[rgb(var(--vesper-glow-rgb)/0.32)] flex items-center justify-center mb-4">
                <Terminal className="w-6 h-6 text-[var(--vesper-accent)]" aria-hidden="true" />
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-semibold text-white mb-1.5">
                How can Vesper AI help?
              </h2>
              <p className="text-xs sm:text-sm text-[#a5a1c0] max-w-md mb-6">
                Ask anything about school subjects, code snippets, writing, or game strategies.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full max-w-2xl text-left">
                {STARTER_PROMPTS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => void sendMessage(item.prompt)}
                    className="group p-3.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.09] hover:border-white/[0.2] transition-colors cursor-pointer"
                  >
                    <p className="text-xs font-semibold text-[var(--vesper-accent)] mb-1">
                      {item.title}
                    </p>
                    <p className="text-xs text-[#d6d2ec] line-clamp-2 leading-relaxed">
                      {item.prompt}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${
                    msg.role === 'user' ? 'justify-end' : 'justify-start'
                  }`}
                >
                  {msg.role === 'assistant' && (
                    <div className="w-7 h-7 rounded-lg bg-[rgb(var(--vesper-glow-rgb)/0.2)] border border-[rgb(var(--vesper-glow-rgb)/0.35)] flex items-center justify-center shrink-0 mt-0.5">
                      <Bot className="w-3.5 h-3.5 text-[var(--vesper-accent)]" aria-hidden="true" />
                    </div>
                  )}

                  <div
                    className={`relative max-w-[85%] sm:max-w-[78%] rounded-2xl px-4 py-3 ${
                      msg.role === 'user'
                        ? 'bg-[rgb(var(--vesper-glow-rgb)/0.22)] border border-[rgb(var(--vesper-glow-rgb)/0.36)] text-white'
                        : `border border-white/[0.1] bg-[rgb(var(--vesper-surface-rgb)/0.92)] ${
                            lowEnd ? '' : 'backdrop-blur-md'
                          }`
                    }`}
                  >
                    {msg.role === 'user' ? (
                      <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.text}</p>
                    ) : (
                      <>
                        <FormattedReply text={msg.text} />
                        <div className="mt-2 pt-2 border-t border-white/[0.06] flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleCopy(msg.id, msg.text)}
                            className="inline-flex items-center gap-1 text-[11px] text-[#9e9bb8] hover:text-white transition-colors cursor-pointer"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-300" aria-hidden="true" />
                                <span className="text-emerald-300">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" aria-hidden="true" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      </>
                    )}
                  </div>

                  {msg.role === 'user' && (
                    <div className="w-7 h-7 rounded-lg bg-white/[0.1] border border-white/[0.15] flex items-center justify-center shrink-0 mt-0.5">
                      <User className="w-3.5 h-3.5 text-[#eceaf8]" aria-hidden="true" />
                    </div>
                  )}
                </div>
              ))}

              {loading && (
                <div className="flex gap-3 justify-start">
                  <div className="w-7 h-7 rounded-lg bg-[rgb(var(--vesper-glow-rgb)/0.2)] border border-[rgb(var(--vesper-glow-rgb)/0.35)] flex items-center justify-center shrink-0 mt-0.5">
                    <Bot className="w-3.5 h-3.5 text-[var(--vesper-accent)]" aria-hidden="true" />
                  </div>
                  <div className="rounded-2xl px-4 py-3 border border-white/[0.1] bg-[rgb(var(--vesper-surface-rgb)/0.92)] flex items-center gap-2 text-xs text-[#cbc7e3]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--vesper-accent)]" aria-hidden="true" />
                    <span>Thinking...</span>
                  </div>
                </div>
              )}
            </>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-400/30 bg-rose-500/12 px-4 py-3 text-xs text-rose-200 flex items-center justify-between gap-3"
            >
              <span>{error}</span>
              {messages.length > 0 && !loading && (
                <button
                  type="button"
                  onClick={retryLast}
                  className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-medium shrink-0 cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>

        {/* Prompt Composer */}
        <form
          onSubmit={handleSubmit}
          className="p-3 sm:p-4 border-t border-white/[0.09] bg-[rgb(var(--vesper-surface-rgb)/0.88)]"
        >
          <div className="flex items-end gap-2">
            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask Vesper AI anything..."
              aria-label="Prompt Vesper AI"
              className="flex-1 min-h-[42px] max-h-32 px-4 py-2.5 rounded-xl bg-white/[0.06] border border-white/[0.12] text-sm text-white placeholder:text-[#9692b0] focus:outline-none focus:border-white/30 resize-none"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Send message"
              className="h-[42px] px-4 rounded-xl bg-[rgb(var(--vesper-glow-rgb)/0.3)] hover:bg-[rgb(var(--vesper-glow-rgb)/0.45)] disabled:opacity-45 disabled:pointer-events-none border border-[rgb(var(--vesper-glow-rgb)/0.45)] text-white flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer shrink-0"
            >
              <ArrowUp className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
