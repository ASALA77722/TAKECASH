import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CircleDollarSign, LockKeyhole, Sparkles, X } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { assistantKnowledge, getAssistantContext, type AssistantTopicId } from '../data/assistantKnowledge';

type LocalAssistantContextValue = { openAssistant: (topicId?: AssistantTopicId) => void };
const LocalAssistantContext = createContext<LocalAssistantContextValue | null>(null);

type AssistantMessage = { id: number; role: 'user' | 'assistant'; topicId: AssistantTopicId };

export function useLocalAssistant() {
  const context = useContext(LocalAssistantContext);
  if (!context) throw new Error('useLocalAssistant doit être utilisé à l’intérieur de LocalAssistantProvider.');
  return context.openAssistant;
}

export function LocalAssistantProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState<{ topicId?: AssistantTopicId; id: number }>({ id: 0 });
  const openAssistant = useCallback((topicId?: AssistantTopicId) => {
    setOpen(true);
    setRequest((current) => ({ topicId, id: current.id + 1 }));
  }, []);
  const closeAssistant = useCallback(() => setOpen(false), []);
  const value = useMemo(() => ({ openAssistant }), [openAssistant]);

  return (
    <LocalAssistantContext.Provider value={value}>
      {children}
      <LocalAssistantWidget open={open} request={request} onOpen={openAssistant} onClose={closeAssistant} />
    </LocalAssistantContext.Provider>
  );
}

function LocalAssistantWidget({
  open,
  request,
  onOpen,
  onClose,
}: {
  open: boolean;
  request: { topicId?: AssistantTopicId; id: number };
  onOpen: (topicId?: AssistantTopicId) => void;
  onClose: () => void;
}) {
  const location = useLocation();
  const context = getAssistantContext(location.pathname);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const nextId = useRef(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    setMessages([]);
  }, [location.pathname]);

  const ask = useCallback((topicId: AssistantTopicId) => {
    const id = nextId.current;
    nextId.current += 2;
    setMessages((current) => [
      ...current.slice(-6),
      { id, role: 'user', topicId },
      { id: id + 1, role: 'assistant', topicId },
    ]);
  }, []);

  useEffect(() => {
    if (request.id > 0 && request.topicId) ask(request.topicId);
  }, [ask, request.id, request.topicId]);

  return (
    <>
      <button
        type="button"
        className="assistant-launcher"
        aria-label="Ouvrir l’assistant local TAKECASH"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (open) onClose();
          else onOpen();
        }}
      >
        <span className="assistant-launcher__halo" aria-hidden="true" />
        <span className="assistant-launcher__mark" aria-hidden="true"><CircleDollarSign size={21} /></span>
        <span className="assistant-launcher__label">Aide TAKECASH</span>
        <span className="assistant-launcher__status" aria-hidden="true" />
      </button>

      <dialog
        ref={dialogRef}
        className="assistant-dialog"
        aria-labelledby="assistant-title"
        onCancel={(event) => { event.preventDefault(); onClose(); }}
        onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      >
        <header className="assistant-dialog__header">
          <span className="assistant-dialog__avatar" aria-hidden="true"><Sparkles size={17} /></span>
          <div className="assistant-dialog__identity"><strong id="assistant-title">Assistant TAKECASH</strong><span><i /> Réponses locales · aucune IA externe</span></div>
          <button type="button" className="assistant-dialog__close" aria-label="Fermer l’assistant" onClick={onClose}><X size={18} /></button>
        </header>

        <div className="assistant-dialog__context"><span className="assistant-dialog__context-label">CONTEXTE · {context.title.toUpperCase()}</span><p>{context.intro}</p></div>

        <div className="assistant-dialog__conversation" aria-live="polite" aria-relevant="additions text">
          <div className="assistant-message assistant-message--assistant"><span className="assistant-message__avatar" aria-hidden="true"><CircleDollarSign size={14} /></span><p>Bonjour. Choisissez une question suggérée : je réponds uniquement à partir des informations disponibles dans TAKECASH. Rien n’est envoyé.</p></div>
          {messages.map((message) => {
            const topic = assistantKnowledge[message.topicId];
            if (message.role === 'user') return <div className="assistant-message assistant-message--user" key={message.id}><p>{topic.question}</p></div>;
            return <div className="assistant-message assistant-message--assistant" key={message.id}>
              <span className="assistant-message__avatar" aria-hidden="true"><Sparkles size={13} /></span>
              <div><p>{topic.answer}</p>{topic.action && <Link className="assistant-answer-link" to={topic.action.to} onClick={onClose}>{topic.action.label}<span aria-hidden="true">→</span></Link>}</div>
            </div>;
          })}
        </div>

        <div className="assistant-dialog__suggestions">
          <div className="assistant-dialog__suggestions-heading"><span>QUESTIONS SUGGÉRÉES</span><span><LockKeyhole size={11} /> Hors ligne</span></div>
          <div className="assistant-question-list">
            {context.topics.map((topicId) => <button key={topicId} type="button" className="assistant-question" onClick={() => ask(topicId)}>{assistantKnowledge[topicId].question}<span aria-hidden="true">↗</span></button>)}
          </div>
          <p className="assistant-dialog__disclaimer">Assistant contextuel local. Pas de champ libre, d’appel réseau ou d’information inventée.</p>
        </div>
      </dialog>
    </>
  );
}
