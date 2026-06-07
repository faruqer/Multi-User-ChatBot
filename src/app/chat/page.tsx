'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';

interface Session {
  id: string;
  title: string;
  model: string;
  created_at: string;
  updated_at: string;
}

interface Message {
  id: number;
  session_id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
}

interface ModelInfo {
  name: string;
  size: number;
  modified_at: string;
}

interface MessagesPage {
  messages: Message[];
  hasMore: boolean;
  nextCursor: number | null;
}

const MESSAGE_PAGE_SIZE = 30;

function api(path: string, options: RequestInit = {}) {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
  return fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
}

export default function ChatPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [messageCursor, setMessageCursor] = useState<number | null>(null);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isLoadingMoreMessages, setIsLoadingMoreMessages] = useState(false);
  const [installedModels, setInstalledModels] = useState<ModelInfo[]>([]);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [isMobile, setIsMobile] = useState(false);
  const [showModelInstall, setShowModelInstall] = useState(false);
  const [installModelName, setInstallModelName] = useState('');
  const [installProgress, setInstallProgress] = useState('');
  const [isInstalling, setIsInstalling] = useState(false);
  const [ollamaError, setOllamaError] = useState('');
  const [showCloudWarning, setShowCloudWarning] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const isNearBottomRef = useRef(true);

  const activeSession = sessions.find((s) => s.id === activeSessionId);

  // Auth check
  useEffect(() => {
    const token = localStorage.getItem('token');
    const name = localStorage.getItem('username');
    if (!token) {
      router.replace('/login');
      return;
    }
    setUsername(name || '');
    // Show cloud-host warning if set after login/registration
    try {
      if (sessionStorage.getItem('showCloudWarning') === '1') {
        setShowCloudWarning(true);
        sessionStorage.removeItem('showCloudWarning');
      }
    } catch {
      // ignore storage errors
    }
  }, [router]);

  // Load sessions
  const loadSessions = useCallback(async () => {
    const res = await api('/api/sessions');
    if (res.ok) {
      setSessions(await res.json());
    } else if (res.status === 401) {
      router.replace('/login');
    }
  }, [router]);

  // Load models
  const loadModels = useCallback(async () => {
    const res = await api('/api/models');
    if (res.ok) {
      const data = await res.json();
      setInstalledModels(data.installed || []);
      setAvailableModels(data.available || []);
      if (data.error) setOllamaError(data.error);
      else setOllamaError('');
    }
  }, []);

  useEffect(() => {
    loadSessions();
    loadModels();
  }, [loadSessions, loadModels]);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 767px)');
    const updateMobileState = () => {
      setIsMobile(mediaQuery.matches);
      if (!mediaQuery.matches) {
        setSidebarOpen(true);
      }
    };

    updateMobileState();
    mediaQuery.addEventListener('change', updateMobileState);
    return () => mediaQuery.removeEventListener('change', updateMobileState);
  }, []);

  // Load messages when active session changes
  useEffect(() => {
    if (!activeSessionId) {
      setMessages([]);
      setHasMoreMessages(false);
      setMessageCursor(null);
      setIsLoadingMessages(false);
      return;
    }
    let isCancelled = false;

    (async () => {
      setIsLoadingMessages(true);
      const res = await api(
        `/api/sessions/${activeSessionId}/messages?limit=${MESSAGE_PAGE_SIZE}`
      );
      if (!res.ok || isCancelled) {
        if (!isCancelled) {
          setIsLoadingMessages(false);
        }
        return;
      }

      const data = (await res.json()) as MessagesPage | Message[];
      const page = Array.isArray(data)
        ? {
            messages: data,
            hasMore: false,
            nextCursor: data.length > 0 ? data[0].id : null,
          }
        : data;

      setMessages(page.messages || []);
      setHasMoreMessages(Boolean(page.hasMore));
      setMessageCursor(page.nextCursor);
      setIsLoadingMessages(false);

      requestAnimationFrame(() => {
        if (!isCancelled) {
          messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
          isNearBottomRef.current = true;
        }
      });
    })();

    return () => {
      isCancelled = true;
    };
  }, [activeSessionId]);

  // Auto-scroll
  useEffect(() => {
    if (!isNearBottomRef.current) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingContent]);

  const loadOlderMessages = useCallback(async () => {
    if (
      !activeSessionId ||
      !hasMoreMessages ||
      !messageCursor ||
      isLoadingMoreMessages
    ) {
      return;
    }

    const container = messagesContainerRef.current;
    const previousScrollHeight = container?.scrollHeight ?? 0;
    setIsLoadingMoreMessages(true);

    const res = await api(
      `/api/sessions/${activeSessionId}/messages?limit=${MESSAGE_PAGE_SIZE}&before=${messageCursor}`
    );
    if (!res.ok) {
      setIsLoadingMoreMessages(false);
      return;
    }

    const data = (await res.json()) as MessagesPage;
    setMessages((prev) => [...data.messages, ...prev]);
    setHasMoreMessages(Boolean(data.hasMore));
    setMessageCursor(data.nextCursor);
    setIsLoadingMoreMessages(false);

    requestAnimationFrame(() => {
      const current = messagesContainerRef.current;
      if (!current) return;
      const nextScrollHeight = current.scrollHeight;
      current.scrollTop += nextScrollHeight - previousScrollHeight;
      isNearBottomRef.current = false;
    });
  }, [activeSessionId, hasMoreMessages, isLoadingMoreMessages, messageCursor]);

  const handleMessagesScroll = useCallback(() => {
    const container = messagesContainerRef.current;
    if (!container) return;

    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    isNearBottomRef.current = distanceFromBottom < 160;

    if (container.scrollTop < 120) {
      void loadOlderMessages();
    }
  }, [loadOlderMessages]);

  function selectSession(id: string) {
    setActiveSessionId(id);
    if (isMobile) {
      setSidebarOpen(false);
    }
  }

  async function createSession() {
    const model = installedModels[0]?.name || 'llama3';
    const res = await api('/api/sessions', {
      method: 'POST',
      body: JSON.stringify({ model }),
    });
    if (res.ok) {
      const session = await res.json();
      setSessions((prev) => [session, ...prev]);
      setActiveSessionId(session.id);
      setMessages([]);
      setHasMoreMessages(false);
      setMessageCursor(null);
      if (isMobile) {
        setSidebarOpen(false);
      }
    }
  }

  async function deleteSession(id: string) {
    await api(`/api/sessions/${id}`, { method: 'DELETE' });
    setSessions((prev) => prev.filter((s) => s.id !== id));
    if (activeSessionId === id) {
      setActiveSessionId(null);
      setMessages([]);
    }
  }

  async function switchModel(model: string) {
    if (!activeSessionId) return;
    const res = await api(`/api/sessions/${activeSessionId}`, {
      method: 'PUT',
      body: JSON.stringify({ model }),
    });
    if (res.ok) {
      const updated = await res.json();
      setSessions((prev) =>
        prev.map((s) => (s.id === activeSessionId ? updated : s))
      );
    }
  }

  async function sendMessage() {
    if (!input.trim() || !activeSessionId || isStreaming) return;

    const content = input.trim();
    const sessionId = activeSessionId;
    setInput('');

    // Optimistically add user message
    const userMsg: Message = {
      id: Date.now(),
      session_id: sessionId,
      role: 'user',
      content,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    isNearBottomRef.current = true;
    setIsStreaming(true);
    setStreamingContent('');

    const abortController = new AbortController();
    streamAbortRef.current = abortController;
    let fullContent = '';
    let streamAborted = false;

    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`/api/sessions/${sessionId}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ content }),
        signal: abortController.signal,
      });

      if (!res.ok) {
        const err = await res.json();
        setMessages((prev) => [
          ...prev,
          {
            id: Date.now() + 1,
            session_id: sessionId,
            role: 'assistant',
            content: `Error: ${err.error || 'Failed to get response'}`,
            created_at: new Date().toISOString(),
          },
        ]);
        return;
      }

      const reader = res.body!.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split('\n').filter((l) => l.startsWith('data: '));

        for (const line of lines) {
          const data = line.slice(6);
          if (data === '[DONE]') continue;

          try {
            const parsed = JSON.parse(data);
            if (parsed.content) {
              fullContent += parsed.content;
              setStreamingContent(fullContent);
            }
            if (parsed.error) {
              fullContent += `\nError: ${parsed.error}`;
              setStreamingContent(fullContent);
            }
          } catch {
            // skip
          }
        }
      }

      // Add completed assistant message
      if (fullContent) {
        setMessages((prev) => [
          ...prev,
          {
            id: Date.now() + 1,
            session_id: sessionId,
            role: 'assistant',
            content: fullContent,
            created_at: new Date().toISOString(),
          },
        ]);
      }
    } catch (error) {
      streamAborted =
        error instanceof DOMException && error.name === 'AbortError';
      if (streamAborted && fullContent) {
        setMessages((prev) => [
          ...prev,
          {
            id: Date.now() + 1,
            session_id: sessionId,
            role: 'assistant',
            content: fullContent,
            created_at: new Date().toISOString(),
          },
        ]);
      }

      if (streamAborted) {
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          session_id: sessionId,
          role: 'assistant',
          content: 'Error: Failed to connect. Make sure Ollama is running.',
          created_at: new Date().toISOString(),
        },
      ]);
    } finally {
      streamAbortRef.current = null;
      setStreamingContent('');
      setIsStreaming(false);
      loadSessions(); // refresh session titles
      inputRef.current?.focus();
    }
  }

  function stopStreaming() {
    streamAbortRef.current?.abort();
  }

  async function installModel(name: string) {
    if (!name.trim()) return;
    setIsInstalling(true);
    setInstallProgress('Starting download...');

    try {
      const token = localStorage.getItem('token');
      const res = await fetch(
        `/api/models/${encodeURIComponent(name)}/install`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const reader = res.body!.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split('\n').filter((l) => l.startsWith('data: '));

        for (const line of lines) {
          try {
            const data = JSON.parse(line.slice(6));
            if (data.status) {
              let msg = data.status;
              if (data.completed && data.total) {
                const pct = Math.round((data.completed / data.total) * 100);
                msg += ` ${pct}%`;
              }
              setInstallProgress(msg);
            }
            if (data.error) {
              setInstallProgress(`Error: ${data.error}`);
            }
          } catch {
            // skip
          }
        }
      }

      setInstallProgress('Installation complete!');
      loadModels();
      setTimeout(() => {
        setShowModelInstall(false);
        setInstallProgress('');
        setInstallModelName('');
        setIsInstalling(false);
      }, 1500);
    } catch {
      setInstallProgress('Error: Failed to install model');
      setIsInstalling(false);
    }
  }

  function logout() {
    localStorage.removeItem('token');
    localStorage.removeItem('username');
    router.replace('/login');
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  }

  return (
    <div className="relative flex h-[100dvh] overflow-hidden">
      {/* Mobile backdrop */}
      {isMobile && sidebarOpen && (
        <button
          className="fixed inset-0 z-30 bg-black/45"
          onClick={() => setSidebarOpen(false)}
          aria-label="Close sidebar"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-border bg-sidebar transition-all duration-200 md:relative md:inset-auto md:z-auto ${
          sidebarOpen ? 'translate-x-0 md:w-72' : '-translate-x-full md:w-0'
        }`}
      >
        <div className="p-3 border-b border-border">
          <button
            onClick={createSession}
            className="w-full rounded-lg border border-border hover:bg-card px-4 py-2.5 text-sm font-medium transition-colors flex items-center gap-2"
          >
            <svg
              className="w-4 h-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 4v16m8-8H4"
              />
            </svg>
            New Chat
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {sessions.map((session) => (
            <div
              key={session.id}
              className={`group flex items-center rounded-lg px-3 py-2 text-sm cursor-pointer transition-colors ${
                session.id === activeSessionId
                  ? 'bg-card text-foreground'
                  : 'text-muted hover:bg-card/50 hover:text-foreground'
              }`}
              onClick={() => selectSession(session.id)}
            >
              <span className="flex-1 truncate">{session.title}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  deleteSession(session.id);
                }}
                className="opacity-100 md:opacity-0 md:group-hover:opacity-100 text-muted hover:text-danger transition-all ml-2"
                title="Delete"
              >
                <svg
                  className="w-4 h-4"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                  />
                </svg>
              </button>
            </div>
          ))}
          {sessions.length === 0 && (
            <p className="text-muted text-sm text-center py-8">No chats yet</p>
          )}
        </div>

        <div className="p-3 border-t border-border">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-muted truncate">{username}</span>
            <button
              onClick={logout}
              className="text-sm text-muted hover:text-danger transition-colors shrink-0"
            >
              Logout
            </button>
          </div>
        </div>
      </aside>

      {/* Main area */}
      <main className="flex-1 flex flex-col min-w-0">
        {/* Header */}
        <header className="flex flex-wrap items-center gap-3 px-3 md:px-4 py-3 border-b border-border bg-sidebar/50">
          <button
            onClick={() => setSidebarOpen((prev) => !prev)}
            className="text-muted hover:text-foreground transition-colors"
            aria-label="Toggle sidebar"
          >
            <svg
              className="w-5 h-5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 6h16M4 12h16M4 18h16"
              />
            </svg>
          </button>

          <h1 className="font-semibold flex-1 min-w-0 truncate text-sm md:text-base">
            {activeSession?.title || 'Advanced Chatbot'}
          </h1>

          {/* Model selector */}
          {activeSession && (
            <div className="w-full md:w-auto flex items-center gap-2">
              <select
                value={activeSession.model}
                onChange={(e) => switchModel(e.target.value)}
                className="bg-card border border-border rounded-lg px-3 py-1.5 text-sm outline-none focus:border-primary cursor-pointer flex-1 md:flex-none min-w-0"
              >
                {installedModels.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name}
                  </option>
                ))}
                {installedModels.length === 0 && (
                  <option disabled>No models installed</option>
                )}
              </select>
              <button
                onClick={() => setShowModelInstall(true)}
                className="text-sm bg-card border border-border rounded-lg px-3 py-1.5 hover:bg-primary hover:text-white hover:border-primary transition-colors shrink-0"
                title="Install Model"
              >
                + Install
              </button>
            </div>
          )}
        </header>

        {/* Messages */}
        <div
          ref={messagesContainerRef}
          onScroll={handleMessagesScroll}
          className="flex-1 overflow-y-auto"
        >
          {!activeSessionId ? (
            <div className="flex flex-col items-center justify-center h-full text-center px-4">
              <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mb-4">
                <svg
                  className="w-8 h-8 text-primary"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
                  />
                </svg>
              </div>
              <h2 className="text-xl font-semibold mb-2">
                Welcome to Advanced Chatbot
              </h2>
              <p className="text-muted max-w-md mb-6">
                Start a new conversation by clicking &quot;New Chat&quot; in the
                sidebar. Make sure Ollama is running locally.
              </p>
              {ollamaError && (
                <div className="bg-danger/10 border border-danger/30 text-danger rounded-lg p-3 text-sm max-w-md">
                  {ollamaError}. Start Ollama with:{' '}
                  <code className="bg-background px-1.5 py-0.5 rounded">
                    ollama serve
                  </code>
                </div>
              )}
            </div>
          ) : isLoadingMessages ? (
            <div className="flex h-full items-center justify-center text-sm text-muted">
              Loading messages...
            </div>
          ) : (
            <div className="max-w-3xl mx-auto px-3 md:px-4 py-4 md:py-6 space-y-5 md:space-y-6">
              {hasMoreMessages && isLoadingMoreMessages && (
                <div className="text-center text-xs text-muted py-2">
                  Loading older messages...
                </div>
              )}

              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex gap-2 md:gap-3 ${
                    msg.role === 'user' ? 'justify-end' : ''
                  }`}
                >
                  {msg.role === 'assistant' && (
                    <div className="w-7 h-7 md:w-8 md:h-8 rounded-lg bg-primary/20 flex items-center justify-center flex-shrink-0 mt-1">
                      <span className="text-primary text-xs md:text-sm font-bold">
                        AI
                      </span>
                    </div>
                  )}
                  <div
                    className={`rounded-2xl px-3.5 md:px-4 py-2.5 md:py-3 max-w-[88%] md:max-w-[80%] ${
                      msg.role === 'user'
                        ? 'bg-primary text-white'
                        : 'bg-card border border-border'
                    }`}
                  >
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                      {msg.content}
                    </p>
                  </div>
                  {msg.role === 'user' && (
                    <div className="w-7 h-7 md:w-8 md:h-8 rounded-lg bg-foreground/10 flex items-center justify-center flex-shrink-0 mt-1">
                      <span className="text-xs font-bold">
                        {username[0]?.toUpperCase()}
                      </span>
                    </div>
                  )}
                </div>
              ))}

              {/* Streaming message */}
              {isStreaming && streamingContent && (
                <div className="flex gap-2 md:gap-3">
                  <div className="w-7 h-7 md:w-8 md:h-8 rounded-lg bg-primary/20 flex items-center justify-center flex-shrink-0 mt-1">
                    <span className="text-primary text-xs md:text-sm font-bold">AI</span>
                  </div>
                  <div className="rounded-2xl px-3.5 md:px-4 py-2.5 md:py-3 max-w-[88%] md:max-w-[80%] bg-card border border-border">
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                      {streamingContent}
                      <span className="inline-block w-2 h-4 bg-primary/50 animate-pulse ml-0.5" />
                    </p>
                  </div>
                </div>
              )}

              {/* Typing indicator */}
              {isStreaming && !streamingContent && (
                <div className="flex gap-2 md:gap-3">
                  <div className="w-7 h-7 md:w-8 md:h-8 rounded-lg bg-primary/20 flex items-center justify-center flex-shrink-0 mt-1">
                    <span className="text-primary text-xs md:text-sm font-bold">AI</span>
                  </div>
                  <div className="rounded-2xl px-4 py-3 bg-card border border-border">
                    <div className="flex gap-1.5">
                      <div
                        className="w-2 h-2 rounded-full bg-muted animate-bounce"
                        style={{ animationDelay: '0ms' }}
                      />
                      <div
                        className="w-2 h-2 rounded-full bg-muted animate-bounce"
                        style={{ animationDelay: '150ms' }}
                      />
                      <div
                        className="w-2 h-2 rounded-full bg-muted animate-bounce"
                        style={{ animationDelay: '300ms' }}
                      />
                    </div>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Input */}
        {activeSessionId && (
          <div className="border-t border-border p-3 md:p-4">
            <div className="max-w-3xl mx-auto flex gap-2 md:gap-3 items-end">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Type a message... (Shift+Enter for new line)"
                rows={1}
                className="flex-1 resize-none rounded-xl bg-card border border-border px-4 py-3 outline-none focus:border-primary transition-colors text-sm max-h-40"
                disabled={isStreaming}
              />
              {isStreaming ? (
                <button
                  onClick={stopStreaming}
                  className="rounded-xl bg-danger hover:bg-danger/90 text-white px-4 py-3 text-sm font-medium transition-colors"
                >
                  Stop
                </button>
              ) : (
                <button
                  onClick={sendMessage}
                  disabled={!input.trim()}
                  className="rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed text-white px-4 py-3 transition-colors"
                >
                  <svg
                    className="w-5 h-5"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 19V5m0 0l-7 7m7-7l7 7"
                    />
                  </svg>
                </button>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Model Install Modal */}
      {showModelInstall && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-xl p-6 w-full max-w-md">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold">Install Model</h2>
              <button
                onClick={() => {
                  if (!isInstalling) {
                    setShowModelInstall(false);
                    setInstallProgress('');
                    setInstallModelName('');
                  }
                }}
                className="text-muted hover:text-foreground transition-colors"
              >
                <svg
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>

            {availableModels.length > 0 && (
              <div className="mb-4">
                <label className="block text-sm font-medium mb-1.5 text-muted">
                  Popular Models
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {availableModels.map((name) => (
                    <button
                      key={name}
                      onClick={() => setInstallModelName(name)}
                      className={`text-left rounded-lg border px-3 py-2 text-sm transition-colors ${
                        installModelName === name
                          ? 'border-primary bg-primary/10 text-foreground'
                          : 'border-border hover:border-muted'
                      }`}
                      disabled={isInstalling}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mb-4">
              <label className="block text-sm font-medium mb-1.5 text-muted">
                Or enter model name
              </label>
              <input
                type="text"
                value={installModelName}
                onChange={(e) => setInstallModelName(e.target.value)}
                placeholder="e.g., llama3, mistral:7b"
                className="w-full rounded-lg bg-background border border-border px-4 py-2.5 text-sm outline-none focus:border-primary transition-colors"
                disabled={isInstalling}
              />
            </div>

            {installProgress && (
              <div className="mb-4 bg-background border border-border rounded-lg p-3">
                <p className="text-sm text-muted">{installProgress}</p>
              </div>
            )}

            <button
              onClick={() => installModel(installModelName)}
              disabled={!installModelName.trim() || isInstalling}
              className="w-full rounded-lg bg-primary hover:bg-primary-hover disabled:opacity-50 text-white font-medium py-2.5 transition-colors"
            >
              {isInstalling ? 'Installing...' : 'Install Model'}
            </button>
          </div>
        </div>
      )}

      {/* Post-login cloud-host warning modal */}
      {showCloudWarning && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-xl p-6 w-full max-w-lg">
            <div className="flex items-start gap-4">
              <div className="flex-1">
                <h2 className="text-lg font-semibold mb-2">Quick note: Best run locally</h2>
                <p className="text-sm text-muted mb-4">
                  This app depends on running Ollama locally. Cloud hosts often don't support local LLM backends, so for the best experience try running the app on your local machine.
                </p>
                <div className="flex justify-end">
                  <button
                    onClick={() => setShowCloudWarning(false)}
                    className="rounded-lg bg-primary hover:bg-primary-hover text-white px-4 py-2"
                  >
                    OK
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
