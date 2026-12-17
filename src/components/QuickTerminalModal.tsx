import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Terminal as TerminalIcon, X, Send, Play, Trash2 } from 'lucide-react';

interface QuickTerminalModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface LogEntry {
  id: string;
  type: 'cmd' | 'stdout' | 'stderr' | 'error';
  text: string;
}

export function QuickTerminalModal({ isOpen, onClose }: QuickTerminalModalProps) {
  const [command, setCommand] = useState('');
  const [logs, setLogs] = useState<LogEntry[]>([
    { id: '1', type: 'stdout', text: 'NEXUS Quick Serial Terminal v1.0 — connected to /bin/sh' },
  ]);
  const [isRunning, setIsRunning] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [isOpen]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs]);

  const handleExecute = async (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = command.trim();
    if (!cmd || isRunning) return;

    if (cmd.toLowerCase() === 'clear') {
      setLogs([]);
      setCommand('');
      return;
    }

    const cmdEntryId = Math.random().toString(36).slice(2, 9);
    setLogs((prev) => [...prev, { id: cmdEntryId, type: 'cmd', text: `$ ${cmd}` }]);
    setCommand('');
    setIsRunning(true);

    try {
      const response = await fetch('/api/exec', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: cmd }),
      });

      if (!response.ok || !response.body) {
        throw new Error(`Execution failed: HTTP ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const pkt = JSON.parse(line);
            if (pkt.type === 'stdout') {
              setLogs((prev) => [...prev, { id: Math.random().toString(36).slice(2, 9), type: 'stdout', text: pkt.data }]);
            } else if (pkt.type === 'stderr') {
              setLogs((prev) => [...prev, { id: Math.random().toString(36).slice(2, 9), type: 'stderr', text: pkt.data }]);
            } else if (pkt.type === 'exit' && pkt.code !== 0) {
              setLogs((prev) => [...prev, { id: Math.random().toString(36).slice(2, 9), type: 'error', text: `[exit code: ${pkt.code}]` }]);
            } else if (pkt.type === 'error') {
              setLogs((prev) => [...prev, { id: Math.random().toString(36).slice(2, 9), type: 'error', text: pkt.message }]);
            }
          } catch {
            setLogs((prev) => [...prev, { id: Math.random().toString(36).slice(2, 9), type: 'stdout', text: line }]);
          }
        }
      }
    } catch (err) {
      setLogs((prev) => [
        ...prev,
        { id: Math.random().toString(36).slice(2, 9), type: 'error', text: err instanceof Error ? err.message : String(err) },
      ]);
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[250] flex items-start justify-center pt-20 px-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/70 backdrop-blur-md"
          />

          <motion.div
            initial={{ scale: 0.95, opacity: 0, y: -20 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: -20 }}
            className="relative w-full max-w-3xl bg-[#090d16] border border-cyan-500/30 rounded-2xl shadow-[0_0_60px_rgba(6,182,212,0.15)] overflow-hidden flex flex-col h-[520px]"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-3.5 bg-[#0e1422] border-b border-cyan-500/20">
              <div className="flex items-center gap-3">
                <TerminalIcon className="w-4 h-4 text-cyan-400" />
                <span className="text-xs font-mono font-bold text-cyan-300 uppercase tracking-widest">
                  Quick Serial Terminal (/bin/sh)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setLogs([])}
                  className="p-1.5 hover:bg-white/5 rounded text-slate-400 hover:text-white transition-colors"
                  title="Clear Terminal"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={onClose}
                  className="p-1.5 hover:bg-white/5 rounded text-slate-400 hover:text-white transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Terminal Output Stream */}
            <div
              ref={scrollRef}
              className="flex-1 p-5 overflow-y-auto font-mono text-xs space-y-1.5 bg-black/80 selection:bg-cyan-500/30"
            >
              {logs.map((log) => (
                <div
                  key={log.id}
                  className={`leading-relaxed whitespace-pre-wrap break-all ${
                    log.type === 'cmd'
                      ? 'text-cyan-400 font-bold'
                      : log.type === 'stderr' || log.type === 'error'
                      ? 'text-rose-400'
                      : 'text-slate-200'
                  }`}
                >
                  {log.text}
                </div>
              ))}
              {isRunning && (
                <div className="text-cyan-500/70 text-[11px] animate-pulse flex items-center gap-2 pt-1">
                  <Play className="w-3 h-3 animate-spin" />
                  Executing stream command...
                </div>
              )}
            </div>

            {/* Command Input Form */}
            <form onSubmit={handleExecute} className="p-3.5 bg-[#0e1422] border-t border-cyan-500/20 flex items-center gap-3">
              <span className="text-cyan-400 font-bold font-mono text-sm ml-1">$</span>
              <input
                ref={inputRef}
                type="text"
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder="Type shell command (e.g. uname -a, ls -la, node -v)..."
                className="flex-1 bg-transparent text-slate-100 font-mono text-xs focus:outline-none placeholder:text-slate-600"
                disabled={isRunning}
              />
              <button
                type="submit"
                disabled={isRunning || !command.trim()}
                className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold rounded-lg text-xs uppercase transition-all flex items-center gap-1.5 whitespace-nowrap"
              >
                <Send className="w-3 h-3" />
                Run
              </button>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
