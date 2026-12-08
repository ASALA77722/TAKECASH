import { useState, type FormEvent } from 'react';
import { ArrowRight, CircleHelp, Clock3, Mail, MessageCircle, ShieldQuestion, Send, Sparkles } from 'lucide-react';
import { useToast } from '../components/Toast';
import { PageTitle, PreviewNotice, StatusPill } from '../components/UI';

const categories = ['Publicité vidéo non validée', 'Classement ou contestation', 'Compte', 'Connexion', 'Problème technique'];

const faqs = [
  { question: 'Pourquoi n’y a-t-il aucune offre ?', answer: 'Aucun partenaire n’est connecté ou approuvé. Les offres resteront cachées tant que l’autorisation des récompenses en argent réel, les règles de pays et les confirmations techniques ne seront pas vérifiées.' },
  { question: 'Une activité commencée est-elle forcément rémunérée ?', answer: 'Non. Une récompense dépend de la réalisation des conditions et de la confirmation du partenaire. Une estimation ou une activité commencée ne constitue pas un gain.' },
  { question: 'Puis-je demander un retrait ?', answer: 'Non, les paiements ne sont pas activés dans cet aperçu. Le seuil proposé et les moyens de retrait restent à confirmer avec les partenaires et le prestataire de paiement.' },
  { question: 'Comment signaler un problème après le lancement ?', answer: 'Un formulaire de support avec identifiant de demande, catégorie et suivi devra être relié au service client avant toute ouverture publique.' },
];

export function SupportPage() {
  const [category, setCategory] = useState(categories[0]);
  const showToast = useToast();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    showToast('Aperçu uniquement : votre message n’a pas été envoyé ni enregistré.');
    event.currentTarget.reset();
    setCategory(categories[0]);
  }

  return (
    <div className="page-stack">
      <PageTitle eyebrow="CENTRE D’AIDE" title="On préfère une réponse claire." description="Consultez les informations de pré-lancement ou préparez un message de test." action={<StatusPill tone="amber" dot>Support hors ligne</StatusPill>} />
      <PreviewNotice />
      <div className="support-layout">
        <section className="support-form-card panel"><div className="support-form-card__head"><span className="support-form-card__icon"><MessageCircle size={20}/></span><div><div className="eyebrow">FORMULAIRE D’ASSISTANCE</div><h2>Comment pouvons-nous vous aider ?</h2><p>Les informations ci-dessous ne quitteront pas votre navigateur.</p></div></div><form onSubmit={handleSubmit} className="support-form"><label className="form-field"><span>Catégorie de demande</span><select value={category} onChange={(event) => setCategory(event.target.value)}>{categories.map((item) => <option key={item}>{item}</option>)}</select></label><div className="support-form__row"><label className="form-field"><span>Adresse e-mail (facultatif)</span><input type="email" autoComplete="email" placeholder="vous@exemple.fr" /></label><label className="form-field"><span>Référence d’activité (facultatif)</span><input type="text" placeholder="Aucune référence en démo" /></label></div><label className="form-field"><span>Votre message</span><textarea required minLength={10} rows={5} placeholder="Décrivez brièvement votre question…" /></label><div className="support-form__notice"><ShieldQuestion size={15}/><span>Ce formulaire est un aperçu : aucun ticket ni identifiant ne sera créé.</span></div><button type="submit" className="button button--dark">Prévisualiser la demande <ArrowRight size={16}/></button></form></section>
        <aside className="support-side"><div className="support-hours-card"><div className="support-hours-card__art"><div className="support-hours-card__orb"/><span className="support-hours-card__spark">✳</span><span className="support-hours-card__bubble"><Mail size={17}/></span><span className="support-hours-card__small">TC</span></div><div className="eyebrow">ASSISTANCE TAKECASH</div><h3>Pas de fausse promesse.</h3><p>Aucune récompense n’est garantie avant vérification auprès du partenaire concerné.</p><div className="support-hours-card__foot"><Clock3 size={15}/><span>Service non connecté</span><span className="support-hours-card__dot"/></div></div><div className="support-contact-card"><span className="support-contact-card__icon"><Sparkles size={17}/></span><div><strong>Un lancement progressif.</strong><p>Les coordonnées de contact et horaires seront publiés après mise en place du support.</p></div></div></aside>
      </div>
      <section className="faq-section"><div className="faq-section__head"><div><div className="eyebrow">QUESTIONS FRÉQUENTES</div><h2>Des réponses, sans détour.</h2></div><CircleHelp size={22}/></div><div className="faq-list">{faqs.map(({question,answer})=><details className="faq-item" key={question}><summary><span>{question}</span><span className="faq-item__plus" aria-hidden="true">+</span></summary><p>{answer}</p></details>)}</div></section>
      <div className="dashboard-footnote"><CircleHelp size={15}/><span>En production, chaque demande devra recevoir un identifiant et un suivi, sans promesse de crédit avant vérification.</span><span className="dashboard-footnote__link"><Send size={14}/> Aucun message envoyé</span></div>
    </div>
  );
}
