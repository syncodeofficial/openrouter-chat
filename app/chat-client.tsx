"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type Msg = { role: "user" | "assistant"; content: string };
type Model = { id: string; name: string; context: number | null };

export default function ChatClient({ email, role }: { email: string; role: string }) {
  const router = useRouter();
  const supabase = createSupabaseBrowserClient();

  const [models, setModels] = useState<Model[]>([]);
  const [model, setModel] = useState<string>("");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/models")
      .then((r) => r.json())
      .then((d) => {
        if (d.models?.length) {
          setModels(d.models);
          setModel(d.models[0].id);
        } else {
          setError(d.error ?? "No models available for your account.");
        }
      })
      .catch(() => setError("Couldn't load the model list."));
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  async function signOut() {
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  async function send() {
    const text = input.trim();
    if (!text || busy || !model) return;
    setError(null);
    setInput("");

    const next: Msg[] = [...messages, { role: "user", content: text }];
    setMessages([...next, { role: "assistant", content: "" }]);
    setBusy(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, messages: next }),
      });

      if (!res.ok || !res.body) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error ?? "Request failed.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let totalChars = 0;
      const MAX_CHARS = 12000; // safety cutoff for runaway/looping responses

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (totalChars > MAX_CHARS) {
          reader.cancel();
          setMessages((prev) => {
            const copy = [...prev];
            copy[copy.length - 1] = {
              role: "assistant",
              content: copy[copy.length - 1].content + "\n\n_[resposta interrompida — parecia estar em loop; tenta outro modelo]_",
            };
            return copy;
          });
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const data = trimmed.slice(5).trim();
          if (data === "[DONE]") continue;
          try {
            const json = JSON.parse(data);
            const delta = json.choices?.[0]?.delta?.content;
            if (delta) {
              totalChars += delta.length;
              setMessages((prev) => {
                const copy = [...prev];
                copy[copy.length - 1] = {
                  role: "assistant",
                  content: copy[copy.length - 1].content + delta,
                };
                return copy;
              });
            }
          } catch {
            // partial JSON across chunks — completes on next read
          }
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setMessages((prev) => prev.slice(0, -1));
    } finally {
      setBusy(false);
    }
  }

  function onKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  return (
    <div className="app">
      <header className="bar">
        <div className="brand">
          <span className="dot" />
          Private Chat
        </div>
        <div className="controls">
          <select value={model} onChange={(e) => setModel(e.target.value)} disabled={busy}>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.context ? ` · ${Math.round(m.context / 1000)}k` : ""}
              </option>
            ))}
          </select>
          {messages.length > 0 && (
            <button className="ghost" onClick={() => setMessages([])} disabled={busy}>
              New chat
            </button>
          )}
          <div className="account">
            <span className="who-am-i" title={email}>
              {email}
              {role === "admin" && <span className="badge">admin</span>}
            </span>
            <button className="ghost" onClick={signOut}>
              Sign out
            </button>
          </div>
        </div>
      </header>

      <div className="stream" ref={scrollRef}>
        {messages.length === 0 && (
          <div className="empty">
            <h1>Start a conversation</h1>
            <p>Running on free OpenRouter models, proxied through your own server.</p>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`row ${m.role}`}>
            <div className="who">{m.role === "user" ? "You" : "Assistant"}</div>
            <div className="msg">
              {m.content || (busy && i === messages.length - 1 ? <span className="cursor" /> : "")}
            </div>
          </div>
        ))}
        {error && <div className="err">{error}</div>}
      </div>

      <div className="composer">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKey}
          placeholder="Message…  (Enter to send, Shift+Enter for newline)"
          rows={1}
          disabled={busy}
        />
        <button onClick={send} disabled={busy || !input.trim()}>
          {busy ? "…" : "Send"}
        </button>
      </div>
    </div>
  );
}
