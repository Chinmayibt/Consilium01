import { useState } from "react";
import { Sparkles, X, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function Copilot() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<Array<{ role: "user" | "ai"; text: string }>>([
    { role: "ai", text: "Hi! I'm Consilium Copilot. Ask me about meetings, tasks, or risks." },
  ]);

  const send = () => {
    if (!input.trim()) return;
    const user = { role: "user" as const, text: input };
    setMessages((m) => [...m, user]);
    setInput("");
    setTimeout(() => {
      setMessages((m) => [
        ...m,
        { role: "ai", text: "Based on your last sync, 3 tasks were extracted and 1 risk surfaced. Want me to assign them?" },
      ]);
    }, 600);
  };

  return (
    <>
      <button
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "fixed bottom-6 right-6 z-50 flex h-14 w-14 items-center justify-center rounded-full gradient-primary shadow-glow transition-transform hover:scale-110",
          open && "scale-90"
        )}
        aria-label="Open Copilot"
      >
        {open ? <X className="text-white" /> : <Sparkles className="text-white" />}
      </button>
      {open && (
        <div className="fixed bottom-24 right-6 z-50 flex h-[480px] w-[380px] flex-col overflow-hidden rounded-3xl glass-card shadow-elevated animate-scale-in">
          <div className="flex items-center gap-2 border-b border-border/60 p-4">
            <div className="h-8 w-8 gradient-primary rounded-lg flex items-center justify-center">
              <Sparkles size={16} className="text-white" />
            </div>
            <div>
              <div className="text-sm font-semibold">Copilot</div>
              <div className="text-[11px] text-muted-foreground">Powered by Consilium AI</div>
            </div>
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {messages.map((m, i) => (
              <div key={i} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
                <div
                  className={cn(
                    "max-w-[80%] rounded-2xl px-3 py-2 text-sm",
                    m.role === "user" ? "gradient-primary text-white" : "bg-muted text-foreground"
                  )}
                >
                  {m.text}
                </div>
              </div>
            ))}
          </div>
          <div className="flex gap-2 border-t border-border/60 p-3">
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && send()}
              placeholder="Ask anything…"
              className="rounded-xl"
            />
            <Button size="icon" onClick={send} className="gradient-primary rounded-xl">
              <Send size={16} />
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
