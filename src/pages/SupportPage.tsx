import { useState, type FormEvent } from 'react';
import { ArrowRight, CircleHelp, Clock3, Mail, MessageCircle, ShieldQuestion, Send, Sparkles } from 'lucide-react';
import { useToast } from '../components/Toast';
import { PageTitle, PreviewNotice, StatusPill } from '../components/UI';

const categories = ['Publicité vidéo non validée', 'Classement ou contestation', 'Compte', 'Connexion', 'Problème technique'];

const faqs = [
  { question: 'Pourquoi n’y a-t-il aucune offre ?', answer: 'Aucun partenaire n’est connecté ou approuvé. Les offres resteront cachées tant que les autorisations et confirmations techniques ne seront pas vérifiées.' },
  { question: 'Une activité commencée est-elle forcément rémunérée ?', answer: 'Non. Une éventuelle récompense dépendrait des conditions et de la confirmation d’un partenaire. Aucune activité ni rémunération n’est active dans cet aperçu.' },
  { question: 'Puis-je demander un retrait ?', answer: 'Non. Aucun portefeuille réel, prestataire de paiement ou versement n’est activé.' },
  { question: 'Comment signaler un problème après le lancement ?', answer: 'Les coordonnées et le suivi du support seront publiés seulement après leur mise en place. Aucun canal de support n’est connecté dans cet aperçu.' },
];

export function SupportPage() {
  const [category, setCategory] = useState(categories[0]);
  const showToast = useToast();
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    showToast('Aperçu uniquement : votre message n’a pas été envoyé ni enregistré.');
    event.currentTarget.reset();
    setCategory(categories[0]);
  }

  return (
    <div className="page-stack">
      <PageTitle eyebrow="CENTRE D’AIDE" title="On préfère une réponse claire." description="Consultez les informations de pré-lancement; aucun service client n’est connecté." action={<StatusPill tone="amber" dot>Support indisponible</StatusPill>} />
      <PreviewNotice />
      <div className="support-layout">
        <section className="support-form-card panel">
          <div className="support-form-card__head">
            <span className="support-form-card__icon"><MessageCircle size={20} /></span>
            <div><div className="eyebrow">ASSISTANCE TAKECASH</div><h2>{syntheticPreview ? 'Aucun formulaire public.' : 'Comment pouvons-nous vous aider ?'}</h2>
              <p>{syntheticPreview ? 'Aucune adresse e-mail ni aucun message ne sont demandés, transmis ou enregistrés.' : 'Les informations ci-dessous ne quitteront pas votre navigateur.'}</p>
            </div>
          </div>
          {syntheticPreview ? (
            <div className="support-form__notice" role="note">
              <ShieldQuestion size={16} />
              <span>Les coordonnées de contact seront ajoutées quand le support sera réellement disponible. N’envoyez aucune donnée personnelle par cette page.</span>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="support-form">
              <label className="form-field"><span>Catégorie de demande</span><select value={category} onChange={(event) => setCategory(event.target.value)}>{categories.map((item) => <option key={item}>{item}</option>)}</select></label>
              <div className="support-form__row">
                <label className="form-field"><span>Adresse e-mail (facultatif)</span><input type="email" autoComplete="email" placeholder="vous@exemple.fr" /></label>
                <label className="form-field"><span>Référence d’activité (facultatif)</span><input type="text" placeholder="Aucune référence en démo" /></label>
              </div>
              <label className="form-field"><span>Votre message</span><textarea required minLength={10} rows={5} placeholder="Décrivez brièvement votre question…" /></label>
              <div className="support-form__notice"><ShieldQuestion size={15} /><span>Ce formulaire est un aperçu : aucun ticket ni identifiant ne sera créé.</span></div>
              <button type="submit" className="button button--dark">Prévisualiser la demande <ArrowRight size={16} /></button>
            </form>
          )}
        </section>
        <aside className="support-side">
          <div className="support-hours-card">
            <div className="support-hours-card__art"><div className="support-hours-card__orb" /><span className="support-hours-card__spark">✳</span><span className="support-hours-card__bubble"><Mail size={17} /></span><span className="support-hours-card__small">TC</span></div>
            <div className="eyebrow">ASSISTANCE TAKECASH</div><h3>Pas de fausse promesse.</h3><p>Aucune récompense n’est garantie avant vérification auprès du partenaire concerné.</p>
            <div className="support-hours-card__foot"><Clock3 size={15} /><span>Service non connecté</span><span className="support-hours-card__dot" /></div>
          </div>
          <div className="support-contact-card"><span className="support-contact-card__icon"><Sparkles size={17} /></span><div><strong>Un lancement progressif.</strong><p>Les coordonnées de contact et horaires seront publiés après mise en place du support.</p></div></div>
        </aside>
      </div>
      <section className="faq-section">
        <div className="faq-section__head"><div><div className="eyebrow">QUESTIONS FRÉQUENTES</div><h2>Des réponses, sans détour.</h2></div><CircleHelp size={22} /></div>
        <div className="faq-list">{faqs.map(({ question, answer }) => <details className="faq-item" key={question}><summary><span>{question}</span><span className="faq-item__plus" aria-hidden="true">+</span></summary><p>{answer}</p></details>)}</div>
      </section>
      <div className="dashboard-footnote"><CircleHelp size={15} /><span>Les montants sont indicatifs et aucun mouvement financier ou message de support n’est exécuté.</span><span className="dashboard-footnote__link"><Send size={14} /> Aucun message envoyé</span></div>
    </div>
  );
}
