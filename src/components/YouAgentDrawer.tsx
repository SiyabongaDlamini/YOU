import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Loader2,
  MessageSquarePlus,
  Mic,
  Send,
  Settings,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { getAiProviderPreset } from '../../shared/aiProviders';
import type { AgentChatMessage, AgentRunResponse, AppSettings } from '../../shared/types';
import { VoiceRecorder } from '../utils/voiceRecorder';

interface YouAgentDrawerProps {
  open: boolean;
  activeChartId: number;
  settings: AppSettings;
  onClose: () => void;
  onOpenAiSettings: () => void;
  onAgentCompleted: (res: AgentRunResponse) => Promise<void>;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onNotifyToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const AGENT_SKILLS = [
  {
    title: 'Life Architect (Full 9×9)',
    desc: 'Turn your goals & health priorities into 8 pillars & 64 daily habits',
    prompt: 'Help me design a complete 9×9 Harada sheet for my year. Ask me about my main goals or build one around exams, self-education, and health.',
  },
  {
    title: 'Blind Spot Audit',
    desc: 'Review your sheet, streaks & gaps like a Harada coach',
    prompt: 'Audit my current Harada sheet, point out any blind spots or missing areas, and suggest the highest-leverage next steps.',
  },
  {
    title: 'Smart Daily Reminders',
    desc: 'Create a calm morning, midday & evening reminder schedule',
    prompt: 'Look at my active focused habits and set up a realistic daily reminder schedule for morning, midday, and evening.',
  },
  {
    title: 'Evening 3-Line Reflection',
    desc: 'Capture today’s win, bottleneck & tomorrow’s #1 priority',
    prompt: 'Help me complete today’s 3-line micro-journal based on my sheet and habits.',
  },
];

function renderHumanText(text: string): React.ReactNode {
  const lines = text.split('\n');
  return lines.map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <div key={lineIdx} className={line.trim() === '' ? 'h-2' : ''}>
        {parts.map((part, pIdx) =>
          part.startsWith('**') && part.endsWith('**') ? (
            <strong key={pIdx} className="font-semibold">
              {part.slice(2, -2)}
            </strong>
          ) : (
            <React.Fragment key={pIdx}>{part}</React.Fragment>
          )
        )}
      </div>
    );
  });
}

export const YouAgentDrawer: React.FC<YouAgentDrawerProps> = ({
  open,
  activeChartId,
  settings,
  onClose,
  onOpenAiSettings,
  onAgentCompleted,
  onUpdateSettings,
  onNotifyToast,
}) => {
  const [messages, setMessages] = useState<AgentChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [lastVoiceEngine, setLastVoiceEngine] = useState<string | null>(null);
  const [otherOpenForId, setOtherOpenForId] = useState<string | null>(null);
  const [otherDraft, setOtherDraft] = useState('');
  const [resolvingProposalId, setResolvingProposalId] = useState<string | null>(null);

  const recorderRef = useRef<VoiceRecorder | null>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const providerPreset = getAiProviderPreset(settings.aiProvider);
  const needsKey = providerPreset.requiresKey && !settings.aiApiKey.trim();

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, busy, transcribing]);

  useEffect(() => {
    if (!recording) {
      setRecordSeconds(0);
      return;
    }
    const interval = setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => clearInterval(interval);
  }, [recording]);

  // Cleanup recorder if drawer closes while recording
  useEffect(() => {
    if (!open && recording) {
      recorderRef.current?.cancel();
      setRecording(false);
      setVoiceLevel(0);
    }
  }, [open, recording]);

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || busy) return;

    const userMsg: AgentChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setBusy(true);

    try {
      const res = await window.you.runAgent({
        activeChartId,
        message: trimmed,
        history: messages.slice(-8).map((m) => ({ role: m.role, content: m.content })),
      });

      const assistantMsg: AgentChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: res.reply || (res.ok ? 'Done.' : res.error || 'Failed to complete request.'),
        actions: res.actions,
        pendingApproval: res.pendingApproval,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, assistantMsg]);

      if (res.ok && !res.pendingApproval) {
        await onAgentCompleted(res);
      } else if (!res.ok && res.error) {
        onNotifyToast(res.error, 'error');
      }
    } catch (err: any) {
      const errText = err?.message || 'Unexpected error calling YOU Agent.';
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          content: errText,
          timestamp: new Date().toISOString(),
        },
      ]);
      onNotifyToast(errText, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleApprovalDecision = async (
    messageId: string,
    proposalId: string,
    decision: 'approve' | 'reject'
  ) => {
    setResolvingProposalId(proposalId);
    try {
      const res = await window.you.resolveAgentApproval({ proposalId, decision });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId && m.pendingApproval
            ? {
                ...m,
                pendingApproval: {
                  ...m.pendingApproval,
                  status: decision === 'approve' ? 'approved' : 'rejected',
                },
                actions: decision === 'approve' ? [...(m.actions ?? []), ...res.actions] : m.actions,
              }
            : m
        )
      );
      if (otherOpenForId === proposalId) {
        setOtherOpenForId(null);
        setOtherDraft('');
      }
      if (res.ok && decision === 'approve') {
        await onAgentCompleted(res);
        onNotifyToast('Approved changes applied (safety backup saved).', 'success');
      } else if (res.ok && decision === 'reject') {
        onNotifyToast('Changes declined — your work was not touched.', 'info');
      } else if (!res.ok && res.error) {
        onNotifyToast(res.error, 'error');
      }
    } finally {
      setResolvingProposalId(null);
    }
  };

  const handleApprovalOtherSubmit = async (
    messageId: string,
    proposalId: string,
    customInstruction: string
  ) => {
    const trimmed = customInstruction.trim();
    if (!trimmed) return;
    setResolvingProposalId(proposalId);
    try {
      await window.you.resolveAgentApproval({ proposalId, decision: 'reject' });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId && m.pendingApproval
            ? { ...m, pendingApproval: { ...m.pendingApproval, status: 'revised' } }
            : m
        )
      );
      setOtherOpenForId(null);
      setOtherDraft('');
    } finally {
      setResolvingProposalId(null);
    }
    await sendMessage(
      `Do NOT apply the previous proposed deletion/overwrite. Instead: ${trimmed}`
    );
  };

  const handleToggleMic = async () => {
    if (transcribing || busy) return;

    if (recording) {
      // Stop recording & transcribe!
      setRecording(false);
      setVoiceLevel(0);
      setTranscribing(true);
      try {
        const wavBase64 = await recorderRef.current?.stop();
        if (!wavBase64) {
          onNotifyToast('No audio captured.', 'error');
          return;
        }
        const res = await window.you.transcribeAudio(wavBase64);
        if (res.ok && res.text) {
          setLastVoiceEngine(res.engine || null);
          if (settings.voiceAutoSend) {
            await sendMessage(res.text);
          } else {
            setInput((prev) => (prev ? `${prev} ${res.text}` : res.text!));
            inputRef.current?.focus();
          }
        } else {
          onNotifyToast(res.error || 'Could not transcribe voice.', 'error');
        }
      } catch (err: any) {
        onNotifyToast(err?.message || 'Voice transcription failed.', 'error');
      } finally {
        setTranscribing(false);
      }
      return;
    }

    // Start recording!
    try {
      if (!recorderRef.current) {
        recorderRef.current = new VoiceRecorder();
      }
      await recorderRef.current.start((lvl) => setVoiceLevel(lvl));
      setRecording(true);
    } catch (err: any) {
      setRecording(false);
      onNotifyToast(err?.message || 'Could not access microphone.', 'error');
    }
  };

  if (!open) return null;

  return (
    <aside
      className="no-print paper-sheet fixed bottom-3 right-3 top-3 z-50 flex w-[400px] max-w-[92vw] flex-col overflow-hidden rounded-lg border"
      style={{
        backgroundColor: 'var(--paper-elevated)',
        borderColor: 'var(--rule-strong)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between border-b px-4 py-3"
        style={{ backgroundColor: 'var(--sidebar-bg)', borderColor: 'var(--rule-hairline)' }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            <Sparkles size={14} />
          </div>
          <div className="min-w-0">
            <div className="font-serif text-sm font-bold leading-tight" style={{ color: 'var(--ink)' }}>
              YOU Agent
            </div>
            <div className="truncate font-mono text-[10px]" style={{ color: 'var(--ink-muted)' }}>
              {providerPreset.name} · {settings.aiModel || providerPreset.defaultModel}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {messages.length > 0 && (
            <button
              onClick={() => setMessages([])}
              title="Clear conversation"
              className="rounded p-1.5 transition hover:opacity-80"
              style={{ color: 'var(--ink-muted)' }}
            >
              <Trash2 size={14} />
            </button>
          )}
          <button
            onClick={() => {
              onClose();
              onOpenAiSettings();
            }}
            title="Configure AI API (NVIDIA, OpenAI, Claude, Gemini, Ollama) & Voice"
            className="rounded p-1.5 transition hover:opacity-80"
            style={{ color: 'var(--ink-secondary)' }}
          >
            <Settings size={14} />
          </button>
          <button
            onClick={onClose}
            title="Close YOU Agent (Esc)"
            className="rounded p-1.5 transition hover:opacity-80"
            style={{ color: 'var(--ink-muted)' }}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Missing API Key Banner */}
      {needsKey && (
        <div
          className="flex items-center justify-between gap-2 border-b px-4 py-2.5 text-xs"
          style={{
            backgroundColor: 'var(--decay-bg)',
            borderColor: 'var(--rule-hairline)',
            color: 'var(--decay-ink)',
          }}
        >
          <span>Add your {providerPreset.name} API key (or switch to local Ollama) to activate YOU Agent.</span>
          <button
            onClick={() => {
              onClose();
              onOpenAiSettings();
            }}
            className="shrink-0 rounded px-2 py-1 text-[11px] font-semibold underline"
          >
            Setup
          </button>
        </div>
      )}

      {/* Conversation Feed */}
      <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
        {messages.length === 0 ? (
          <div className="space-y-4 pt-3">
            <div
              className="rounded-md border p-4"
              style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)' }}
            >
              <p className="font-serif text-base font-semibold" style={{ color: 'var(--ink)' }}>
                Speak or type anything. I control your entire YOU workspace.
              </p>
              <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                Click the <strong>Mic</strong> button to talk naturally—build full 9×9 Harada plans, add or delete any box, color blocks, check off habits, schedule reminders, write your journal, or change paper themes.
              </p>
            </div>

            <div className="space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                Built-in Harada Skills
              </div>
              {AGENT_SKILLS.map((sk) => (
                <button
                  key={sk.title}
                  onClick={() => sendMessage(sk.prompt)}
                  disabled={busy}
                  className="block w-full rounded-md border px-3 py-2.5 text-left transition hover:opacity-85"
                  style={{
                    backgroundColor: 'var(--paper-bg)',
                    borderColor: 'var(--rule-hairline)',
                  }}
                >
                  <div className="font-serif text-xs font-semibold" style={{ color: 'var(--ink)' }}>
                    {sk.title}
                  </div>
                  <div className="mt-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    {sk.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className="max-w-[90%] rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed"
                style={{
                  backgroundColor: m.role === 'user' ? 'var(--accent)' : 'var(--paper-bg)',
                  borderColor: m.role === 'user' ? 'var(--accent)' : 'var(--rule-hairline)',
                  color: m.role === 'user' ? 'var(--accent-text)' : 'var(--ink)',
                }}
              >
                <div className="space-y-0.5 leading-relaxed">
                  {m.role === 'assistant' ? renderHumanText(m.content) : m.content}
                </div>

                {/* IN-CHAT SAFETY APPROVAL CARD (Approve / Don't Approve / Other) */}
                {m.pendingApproval && (
                  <div
                    className="mt-3 rounded-md border p-3"
                    style={{
                      backgroundColor: 'var(--paper-elevated)',
                      borderColor:
                        m.pendingApproval.status === 'pending'
                          ? 'var(--accent)'
                          : m.pendingApproval.status === 'approved'
                          ? 'var(--done-ink)'
                          : 'var(--rule-hairline)',
                    }}
                  >
                    <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--accent)' }}>
                      <ShieldAlert size={13} />
                      <span>
                        {m.pendingApproval.status === 'pending'
                          ? 'Approval Needed Before Editing Your Work'
                          : m.pendingApproval.status === 'approved'
                          ? 'Approved & Applied'
                          : m.pendingApproval.status === 'revised'
                          ? 'Declined — Sent Your Alternative'
                          : 'Not Approved — Data Untouched'}
                      </span>
                    </div>

                    <ul className="space-y-1 text-[11px]" style={{ color: 'var(--ink)' }}>
                      {m.pendingApproval.items.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <span
                            className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor:
                                item.severity === 'destructive'
                                  ? 'var(--accent)'
                                  : item.severity === 'overwrite'
                                  ? 'var(--decay-ink)'
                                  : 'var(--ink-muted)',
                            }}
                          />
                          <span>{item.description}</span>
                        </li>
                      ))}
                    </ul>

                    {m.pendingApproval.status === 'pending' && (
                      <>
                        {m.pendingApproval.willAutoSnapshot && (
                          <p className="mt-2 text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                            A safety snapshot will be saved to Time Travel automatically before applying.
                          </p>
                        )}

                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={resolvingProposalId === m.pendingApproval.proposalId || busy}
                            onClick={() =>
                              handleApprovalDecision(m.id, m.pendingApproval!.proposalId, 'approve')
                            }
                            className="flex items-center gap-1 rounded px-2.5 py-1.5 text-[11px] font-semibold transition hover:opacity-90 disabled:opacity-45"
                            style={{ backgroundColor: 'var(--done-ink)', color: '#FFFFFF' }}
                          >
                            <Check size={12} strokeWidth={2.5} />
                            Approve
                          </button>

                          <button
                            type="button"
                            disabled={resolvingProposalId === m.pendingApproval.proposalId || busy}
                            onClick={() =>
                              handleApprovalDecision(m.id, m.pendingApproval!.proposalId, 'reject')
                            }
                            className="flex items-center gap-1 rounded border px-2.5 py-1.5 text-[11px] font-medium transition hover:opacity-85 disabled:opacity-45"
                            style={{
                              backgroundColor: 'var(--paper-bg)',
                              borderColor: 'var(--rule-strong)',
                              color: 'var(--ink)',
                            }}
                          >
                            <X size={12} />
                            Don’t Approve
                          </button>

                          <button
                            type="button"
                            disabled={resolvingProposalId === m.pendingApproval.proposalId || busy}
                            onClick={() => {
                              const pid = m.pendingApproval!.proposalId;
                              setOtherOpenForId((curr) => (curr === pid ? null : pid));
                              setOtherDraft('');
                            }}
                            className="flex items-center gap-1 rounded border px-2.5 py-1.5 text-[11px] font-medium transition hover:opacity-85 disabled:opacity-45"
                            style={{
                              backgroundColor:
                                otherOpenForId === m.pendingApproval.proposalId
                                  ? 'var(--accent-soft)'
                                  : 'var(--paper-bg)',
                              borderColor:
                                otherOpenForId === m.pendingApproval.proposalId
                                  ? 'var(--accent)'
                                  : 'var(--rule-hairline)',
                              color:
                                otherOpenForId === m.pendingApproval.proposalId
                                  ? 'var(--accent)'
                                  : 'var(--ink-secondary)',
                            }}
                          >
                            <MessageSquarePlus size={12} />
                            Other…
                          </button>
                        </div>

                        {otherOpenForId === m.pendingApproval.proposalId && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              handleApprovalOtherSubmit(
                                m.id,
                                m.pendingApproval!.proposalId,
                                otherDraft
                              );
                            }}
                            className="mt-2.5 flex items-center gap-1.5"
                          >
                            <input
                              autoFocus
                              value={otherDraft}
                              onChange={(e) => setOtherDraft(e.target.value)}
                              placeholder="Tell YOU what to do instead…"
                              className="flex-1 rounded border px-2.5 py-1.5 text-[11px] outline-none"
                              style={{
                                backgroundColor: 'var(--paper-bg)',
                                borderColor: 'var(--rule-hairline)',
                                color: 'var(--ink)',
                              }}
                            />
                            <button
                              type="submit"
                              disabled={!otherDraft.trim() || busy}
                              className="rounded px-2.5 py-1.5 text-[11px] font-semibold disabled:opacity-40"
                              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                            >
                              Send
                            </button>
                          </form>
                        )}
                      </>
                    )}
                  </div>
                )}

                {m.actions && m.actions.length > 0 && (
                  <div
                    className="mt-2.5 space-y-1 border-t pt-2"
                    style={{ borderColor: 'var(--rule-hairline)' }}
                  >
                    {m.actions.map((a, idx) => (
                      <div
                        key={`${a.tool}-${idx}`}
                        className="flex items-start gap-1.5 text-[11px]"
                        style={{ color: a.ok ? 'var(--done-ink)' : 'var(--accent)' }}
                      >
                        {a.ok ? (
                          <CheckCircle2 size={12} className="mt-0.5 shrink-0" />
                        ) : (
                          <AlertCircle size={12} className="mt-0.5 shrink-0" />
                        )}
                        <span>
                          {a.summary}
                          {a.error ? ` — ${a.error}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))
        )}

        {(busy || transcribing) && (
          <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--ink-muted)' }}>
            <Loader2 size={13} className="animate-spin" style={{ color: 'var(--accent)' }} />
            <span>{transcribing ? 'Transcribing your voice…' : 'Executing on your YOU workspace…'}</span>
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Live Voice Recording Banner */}
      {recording && (
        <div
          className="flex items-center justify-between border-t px-4 py-2.5"
          style={{ backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)' }}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="h-2.5 w-2.5 animate-pulse rounded-full"
              style={{ backgroundColor: 'var(--accent)' }}
            />
            <span className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
              Listening… {recordSeconds}s
            </span>
            {/* 5-bar live voice level meter */}
            <div className="flex h-4 items-center gap-0.5">
              {[0.4, 0.75, 1.0, 0.7, 0.45].map((mult, idx) => (
                <span
                  key={idx}
                  className="w-1 rounded-full transition-all duration-75"
                  style={{
                    backgroundColor: 'var(--accent)',
                    height: `${Math.max(4, Math.round(16 * Math.min(1, voiceLevel * mult + 0.15)))}px`,
                  }}
                />
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={handleToggleMic}
            className="flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            <Square size={10} fill="currentColor" />
            Stop & Run
          </button>
        </div>
      )}

      {/* Composer */}
      <div
        className="border-t p-3"
        style={{ backgroundColor: 'var(--sidebar-bg)', borderColor: 'var(--rule-hairline)' }}
      >
        <div className="mb-2 flex items-center justify-between text-[10px]" style={{ color: 'var(--ink-muted)' }}>
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={settings.voiceAutoSend}
              onChange={(e) => onUpdateSettings({ voiceAutoSend: e.target.checked })}
              className="accent-[var(--accent)]"
            />
            Auto-run voice commands
          </label>
          <span>{lastVoiceEngine ? `Voice: ${lastVoiceEngine}` : `Voice: ${settings.voiceEngine}`}</span>
        </div>

        <div className="flex items-end gap-2">
          {/* Primary Mic Button */}
          <button
            type="button"
            onClick={handleToggleMic}
            disabled={busy || transcribing}
            title={recording ? 'Stop recording and execute' : 'Click to speak a command to YOU Agent'}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition ${
              recording ? 'scale-105 shadow-md' : 'hover:opacity-90'
            } disabled:opacity-45`}
            style={{
              backgroundColor: recording ? 'var(--accent)' : 'var(--paper-bg)',
              borderColor: recording ? 'var(--accent)' : 'var(--rule-strong)',
              color: recording ? 'var(--accent-text)' : 'var(--accent)',
            }}
          >
            {recording ? <Square size={15} fill="currentColor" /> : <Mic size={17} />}
          </button>

          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage(input);
              }
            }}
            rows={2}
            placeholder="Tell YOU what to create, edit, color, schedule, or delete…"
            className="flex-1 resize-none rounded-md border px-3 py-2 text-xs leading-snug outline-none"
            style={{
              backgroundColor: 'var(--paper-bg)',
              borderColor: 'var(--rule-hairline)',
              color: 'var(--ink)',
            }}
          />

          <button
            type="button"
            onClick={() => sendMessage(input)}
            disabled={busy || transcribing || !input.trim()}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md transition hover:opacity-90 disabled:opacity-40"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
            title="Send command (Enter)"
          >
            <Send size={15} />
          </button>
        </div>
      </div>
    </aside>
  );
};
