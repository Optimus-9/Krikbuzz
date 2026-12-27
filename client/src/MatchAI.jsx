import { useEffect, useRef, useState } from 'react';
import { apiJSON } from './FanFeatures.jsx';
import './matchAI.css';

const MATCH = '/api/matches/demo';
const SUGGESTIONS = [
  'Who is the top scorer?',
  'What is the current run rate?',
  'How many boundaries so far?',
  'What is the chase target?',
];

// The ball stream is authoritative. A separate, bounded catch-up request fills
// in commentary that became ready after the corresponding ball arrived.
export function useCommentary(view, connection, subscribe) {
  const [entries, setEntries] = useState(() => new Map());
  const head = useRef(0);
  head.current = view?.lastSeq ?? 0;
  useEffect(() => {
    if (connection !== 'connected') return;
    let disposed = false, request = null, queued = false;
    async function refresh() {
      if (disposed) return;
      if (request) { queued = true; return; }
      request = new AbortController();
      try {
        const result = await apiJSON(`${MATCH}/commentary?since=${Math.max(0, head.current - 140)}`, {
          signal: request.signal,
        });
        if (!disposed && Array.isArray(result.entries)) {
          setEntries(old => {
            const next = new Map(old);
            for (const item of result.entries) {
              if (Number.isSafeInteger(item.seq) && typeof item.text === 'string') next.set(item.seq, item);
            }
            for (const key of next.keys()) {
              if (key < Math.max(0, result.through - 160)) next.delete(key);
            }
            return next;
          });
        }
      } catch { /* Ball scores and factual descriptions remain available. */ }
      finally {
        request = null;
        if (queued && !disposed) { queued = false; void refresh(); }
      }
    }
    const unsubscribe = subscribe(event => { if (event.type === 'commentary_ready') void refresh(); });
    void refresh();
    const interval = setInterval(refresh, 12000);
    return () => { disposed = true; clearInterval(interval); unsubscribe(); request?.abort(); };
  }, [connection, subscribe]);
  return entries;
}

function mergeMessages(old, incoming) {
  const map = new Map(old.map(message => [message.id, message]));
  for (const message of incoming) if (message?.id) map.set(message.id, message);
  return [...map.values()]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .slice(-60);
}

function clockLabel(value) {
  try { return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
  catch { return ''; }
}

// Highlight verified numerical tokens without altering text meaning or using innerHTML.
function renderHighlightedAnswer(text) {
  const parts = String(text).split(/(\b\d+(?:[./]\d+)?%?)/g);
  return parts.map((part, idx) =>
    /^\d+(?:[./]\d+)?%?$/.test(part) ? (
      <mark key={idx} className="fact-num">{part}</mark>
    ) : (
      part
    )
  );
}

export function ChatPanel({ auth, connection, subscribe }) {
  const [messages, setMessages] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const list = useRef(null);
  const pinned = useRef(true);
  useEffect(() => subscribe(event => {
    if (event.type === 'chat' && event.message) setMessages(old => mergeMessages(old, [event.message]));
  }), [subscribe]);
  useEffect(() => {
    if (connection !== 'connected') return;
    let disposed = false, controller = null;
    async function load() {
      if (controller || disposed) return;
      controller = new AbortController();
      try {
        const result = await apiJSON(`${MATCH}/chat`, { signal: controller.signal });
        if (!disposed) {
          setMessages(old => mergeMessages(old, result.messages || []));
          setLoaded(true);
          setHistoryError('');
        }
      } catch (err) {
        if (!disposed) setHistoryError(err.message);
      } finally {
        controller = null;
      }
    }
    void load();
    const timer = setInterval(load, 12000);
    return () => { disposed = true; clearInterval(timer); controller?.abort(); };
  }, [connection]);
  useEffect(() => {
    if (pinned.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages]);
  async function send(event) {
    event.preventDefault();
    if (!text.trim() || sending || !auth.user || connection !== 'connected') return;
    setSending(true); setSendError('');
    try {
      const result = await apiJSON(`${MATCH}/chat`, { token: auth.token, body: { text } });
      setMessages(old => mergeMessages(old, [result.message]));
      setText('');
      pinned.current = true;
    } catch (err) {
      setSendError(err.message);
    } finally {
      setSending(false);
    }
  }
  return (
    <section className="panel match-ai-panel" aria-labelledby="chat-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">The stands</p>
          <h2 id="chat-heading">Fan chat</h2>
        </div>
        <span className="ai-feature-tag"><span aria-hidden="true">●</span> AI moderated</span>
      </div>
      <div
        className="chat-scroll"
        ref={list}
        tabIndex={0}
        role="log"
        aria-label="Fan messages"
        aria-live="polite"
        onScroll={e => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {messages.length === 0 ? (
          <p className="empty">
            {historyError
              ? 'Could not load chat.'
              : loaded
                ? 'The stands are quiet. Start the conversation!'
                : connection === 'connected'
                  ? 'Loading fan chat…'
                  : 'Chat is offline.'}
          </p>
        ) : (
          messages.map(message => {
            const isOwn = message.userId === auth.user?.id;
            return (
              <article key={message.id} className={`chat-message ${isOwn ? 'chat-own' : ''}`}>
                <div className="chat-avatar" aria-hidden="true">
                  {(message.name || 'F').slice(0, 1).toUpperCase()}
                </div>
                <div className="chat-message-content">
                  <div className="chat-message-meta">
                    <strong>{message.name}{isOwn ? ' (you)' : ''}</strong>
                    <time dateTime={message.createdAt}>{clockLabel(message.createdAt)}</time>
                  </div>
                  <p>{message.text}</p>
                </div>
              </article>
            );
          })
        )}
      </div>
      <div className="chat-feedback-slot" aria-live="polite">
        {historyError && messages.length > 0 && <p className="fan-error ai-inline-error" role="status">Chat history could not refresh.</p>}
      </div>
      <form className="ai-compose" onSubmit={send}>
        {!auth.user && <p className="ai-muted">Sign in to join the conversation.</p>}
        <label className="ai-label" htmlFor="chat-input">Your message</label>
        <textarea
          id="chat-input"
          value={text}
          onChange={e => setText(e.target.value)}
          maxLength={280}
          rows={2}
          placeholder="Cheer for your side…"
          disabled={!auth.user || connection !== 'connected' || sending}
        />
        <div className="feedback-slot" aria-live="polite">{sendError && <p className="fan-error" role="alert">{sendError}</p>}</div>
        <div className="ai-compose-foot">
          <span>{text.length}/280 · 5 messages / 10s</span>
          <button
            type="submit"
            className="primary-button ai-send"
            disabled={!auth.user || !text.trim() || sending || connection !== 'connected'}
          >
            {sending ? 'Moderating…' : 'Send'}
          </button>
        </div>
        <p className="ai-privacy">
          Public chat is checked by an AI provider. Free-tier inputs may be used to improve models; avoid personal or sensitive information.
        </p>
      </form>
    </section>
  );
}

export function AskPanel({ auth, connection }) {
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const controller = useRef(null);
  const recognition = useRef(null);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const canSpeak = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  useEffect(() => () => {
    controller.current?.abort();
    if (recognition.current) {
      recognition.current.onend = recognition.current.onerror = recognition.current.onresult = null;
      recognition.current.abort();
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }, []);
  useEffect(() => {
    if (connection !== 'connected' && recognition.current) recognition.current.abort();
  }, [connection]);
  function voiceInput() {
    if (!SpeechRecognition || busy || connection !== 'connected') return;
    if (recognition.current) { recognition.current.stop(); return; }
    setVoiceError('');
    const instance = new SpeechRecognition();
    recognition.current = instance;
    instance.lang = 'en-IN';
    instance.continuous = false;
    instance.interimResults = false;
    instance.maxAlternatives = 1;
    instance.onresult = event => {
      const transcript = Array.from(event.results).map(r => r[0].transcript).join(' ').trim();
      setQuestion(transcript.slice(0, 300));
    };
    instance.onerror = event => {
      if (event.error !== 'aborted') {
        setVoiceError('Voice input unavailable. Check microphone permission or type the question.');
      }
    };
    instance.onend = () => { recognition.current = null; setListening(false); };
    try { setListening(true); instance.start(); }
    catch {
      recognition.current = null; setListening(false);
      setVoiceError('Microphone could not start. Type your question instead.');
    }
  }
  function speakAnswer() {
    if (!canSpeak || !result?.answer) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(result.answer);
    utterance.lang = 'en-IN';
    window.speechSynthesis.speak(utterance);
  }
  async function ask(value) {
    if (!value.trim() || busy || connection !== 'connected') return;
    const request = new AbortController();
    controller.current = request;
    if (recognition.current) { recognition.current.onresult = null; recognition.current.abort(); }
    if (canSpeak) window.speechSynthesis.cancel();
    setQuestion(value); setBusy(true); setError(''); setResult(null);
    try {
      const reply = await apiJSON(`${MATCH}/ask`, {
        token: auth.user ? auth.token : '',
        body: { question: value.trim() },
        signal: request.signal,
      });
      if (!request.signal.aborted) setResult(reply);
    } catch (err) {
      if (!request.signal.aborted) setError(err.message);
    } finally {
      if (!request.signal.aborted) setBusy(false);
    }
  }

  return (
    <section className="panel match-ai-panel ask-panel" aria-labelledby="ask-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Your match analyst</p>
          <h2 id="ask-heading">Ask the match</h2>
        </div>
        <span className="ai-feature-tag">✦ Grounded AI</span>
      </div>
      <div className="ai-compose ask-compose">
        <p className="ai-muted">
          Ask a question about the simulated match. Answers use recorded deliveries, not invented statistics.
        </p>
        <div className="ask-suggestions">
          {SUGGESTIONS.map(s => (
            <button key={s} type="button" disabled={busy || connection !== 'connected'} onClick={() => ask(s)}>
              {s}
            </button>
          ))}
        </div>
        <form onSubmit={e => { e.preventDefault(); void ask(question); }} className="ask-form">
          <label className="ai-label" htmlFor="match-question">Your cricket question</label>
          <textarea
            id="match-question"
            value={question}
            onChange={e => setQuestion(e.target.value)}
            maxLength={300}
            rows={2}
            placeholder="e.g. How many runs were scored in over 3?"
            disabled={busy || connection !== 'connected'}
          />
          <div className="voice-actions">
            <button
              type="button"
              className={`fan-secondary ${listening ? 'is-listening' : ''}`}
              disabled={!SpeechRecognition || busy || connection !== 'connected'}
              aria-pressed={listening}
              onClick={voiceInput}
            >
              {listening ? 'Stop listening' : 'Use microphone'}
            </button>
            {canSpeak && (
              <>
                <button type="button" className="fan-secondary" disabled={!result || busy} onClick={speakAnswer}>Read answer aloud</button>
                <button type="button" className="fan-secondary" onClick={() => window.speechSynthesis.cancel()}>
                  Stop audio
                </button>
              </>
            )}
          </div>
          <div className="feedback-slot" aria-live="polite">{voiceError && <p className="fan-error" role="alert">{voiceError}</p>}</div>
          <p className="voice-note">
            {SpeechRecognition
              ? 'Voice recognition may send audio to your browser’s speech service. Review the transcript before asking.'
              : 'Voice recognition is not supported here; typing still works.'}
          </p>
          <div className="ai-compose-foot">
            <span>{question.length}/300</span>
            <button
              type="submit"
              className="primary-button ai-send"
              disabled={busy || !question.trim() || connection !== 'connected'}
            >
              {busy ? 'Checking facts…' : 'Ask ✦'}
            </button>
          </div>
        </form>
        <div className="ask-answer-viewport" tabIndex={0} role="region" aria-label="Match analyst answer, scroll for more">
        {error && <p className="fan-error" role="alert">{error}</p>}
        {!busy && !result && !error && <p className="ai-muted">Your match analysis will appear here.</p>}
        {busy && (
          <div className="ask-answer is-loading" role="status" aria-busy="true">
            <div className="skeleton-line" />
            <div className="skeleton-line is-short" />
            <span className="ai-muted">Looking up verified match data…</span>
          </div>
        )}
        {result && (
          <div className={`ask-answer ${result.source === 'refused' ? 'is-refused' : ''}`} role="status">
            <p>{result.source === 'refused' ? result.answer : renderHighlightedAnswer(result.answer)}</p>
            <small className="ask-meta">
              <span className="provenance-pill">
                {result.source === 'rules'
                  ? 'Rules-based · verified'
                  : result.source === 'refused'
                    ? 'Outside available data'
                    : `AI interpreted · ${result.source === 'asi' ? 'ASI:One' : 'Gemini'}`}
              </span>
              {Number.isSafeInteger(result.asOfSeq) && <span className="seq-tag">#{result.asOfSeq}</span>}
            </small>
          </div>
        )}
        </div>
        <p className="ai-privacy">
          Questions are processed by an AI provider. Free-tier inputs may be used to improve models; do not enter personal information.
        </p>
      </div>
    </section>
  );
}
