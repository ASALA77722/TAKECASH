import { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, RotateCcw, SkipForward, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { discoveryTracks, findDiscoveryTrack, type DiscoveryTrackId } from '../data/discoveryTracks';
import { clearDiscoveryComplete, isDiscoveryComplete, markDiscoveryComplete } from '../data/discoveryProgress';

const steps = ['Découverte', 'Fonctionnement', 'Compréhension', 'Accès'];

export function DiscoveryGuide() {
  const [completed, setCompleted] = useState(isDiscoveryComplete);
  const [selectedId, setSelectedId] = useState<DiscoveryTrackId | null>(null);
  const [step, setStep] = useState(1);
  const selected = findDiscoveryTrack(selectedId);

  function skip() {
    markDiscoveryComplete();
    setCompleted(true);
    setSelectedId(null);
    setStep(1);
  }

  function restart() {
    clearDiscoveryComplete();
    setCompleted(false);
    setSelectedId(null);
    setStep(1);
  }

  function choose(id: DiscoveryTrackId) {
    setSelectedId(id);
    setStep(2);
  }

  function changeChoice() {
    setSelectedId(null);
    setStep(1);
  }

  if (completed) return (
    <section className="discovery-guide discovery-guide--complete" aria-label="Découverte TAKECASH terminée ou ignorée">
      <span className="discovery-guide__complete-icon"><Check size={17} /></span>
      <div><strong>Vous pouvez explorer à votre rythme.</strong><p>Le parcours guidé est facultatif; aucune étape ne bloque l’accès aux rubriques.</p></div>
      <Link className="button button--lime" to="/app">Explorer l’aperçu <ArrowRight size={15} /></Link>
      <button className="discovery-guide__restart" type="button" onClick={restart}><RotateCcw size={14} /> Rejouer</button>
    </section>
  );

  return (
    <section className="discovery-guide" aria-labelledby="discovery-title">
      <div className="discovery-guide__topline"><span><Sparkles size={14} /> DÉCOUVERTE GUIDÉE · 1 MINUTE</span><button type="button" className="discovery-guide__skip" onClick={skip}>Passer la découverte <SkipForward size={14} /></button></div>
      <ol className="discovery-steps" aria-label="Étapes de découverte">
        {steps.map((label, index) => <li key={label} aria-current={step === index + 1 ? 'step' : undefined} className={step > index + 1 ? 'is-complete' : step === index + 1 ? 'is-current' : ''}>
          <span>{step > index + 1 ? <Check size={12} /> : `0${index + 1}`}</span><small>{label}</small>
        </li>)}
      </ol>

      <div className="discovery-guide__content" key={`${selectedId ?? 'choose'}-${step}`} aria-live="polite">
        {step === 1 && <>
          <h1 id="discovery-title">Bienvenue sur TAKECASH. Que souhaitez-vous découvrir ?</h1>
          <p className="discovery-guide__lead">Choisissez un sujet. Vous pouvez revenir en arrière, changer de choix ou passer directement à l’aperçu.</p>
          <div className="discovery-choice-grid">
            {discoveryTracks.map(({ id, label, choiceDescription, icon: Icon }) => <button type="button" className="discovery-choice" key={id} onClick={() => choose(id)}>
              <span className="discovery-choice__icon"><Icon size={18} /></span><span className="discovery-choice__copy"><strong>{label}</strong><small>{choiceDescription}</small></span><ArrowRight className="discovery-choice__arrow" size={15} />
            </button>)}
          </div>
        </>}

        {step === 2 && selected && <>
          <span className="discovery-guide__step-label">ÉTAPE 2 · FONCTIONNEMENT</span><h2 id="discovery-title">{selected.functionTitle}</h2><p className="discovery-guide__answer">{selected.functionText}</p>
          <div className="discovery-guide__next-note"><span>PROCHAINE ÉTAPE</span><strong>{selected.understandingTitle}</strong></div>
          <div className="discovery-guide__actions"><button type="button" className="button button--light" onClick={() => setStep(1)}><ArrowLeft size={15} /> Retour</button><button type="button" className="button button--lime" onClick={() => setStep(3)}>Continuer <ArrowRight size={15} /></button><button type="button" className="discovery-guide__change" onClick={changeChoice}>Changer de choix</button></div>
        </>}

        {step === 3 && selected && <>
          <span className="discovery-guide__step-label">ÉTAPE 3 · COMPRÉHENSION</span><h2 id="discovery-title">{selected.understandingTitle}</h2><p className="discovery-guide__answer">{selected.understandingText}</p>
          <div className="discovery-guide__next-note"><span>ENSUITE</span><strong>{selected.nextLabel}</strong></div>
          <div className="discovery-guide__actions"><button type="button" className="button button--light" onClick={() => setStep(2)}><ArrowLeft size={15} /> Retour</button><button type="button" className="button button--lime" onClick={() => setStep(4)}>Voir la rubrique <ArrowRight size={15} /></button><button type="button" className="discovery-guide__change" onClick={changeChoice}>Changer de choix</button></div>
        </>}

        {step === 4 && selected && <>
          <span className="discovery-guide__step-label">ÉTAPE 4 · ACCÈS</span><h2 id="discovery-title">{selected.heading}</h2><p className="discovery-guide__answer">La prochaine étape est facultative. Vous pourrez revenir ici ou changer de sujet à tout moment.</p>
          <div className="discovery-guide__destination"><span className="discovery-guide__destination-icon"><selected.icon size={19} /></span><span><small>RUBRIQUE CONSEILLÉE</small><strong>{selected.destinationLabel}</strong></span></div>
          <div className="discovery-guide__actions"><button type="button" className="button button--light" onClick={() => setStep(3)}><ArrowLeft size={15} /> Retour</button><Link className="button button--lime" to={selected.destination} onClick={skip}>{selected.destinationLabel} <ArrowRight size={15} /></Link><button type="button" className="discovery-guide__change" onClick={changeChoice}>Changer de choix</button></div>
        </>}
      </div>
      {step > 1 && <div className="discovery-guide__selection"><span>Sujet choisi</span><strong>{selected?.label}</strong></div>}
    </section>
  );
}
