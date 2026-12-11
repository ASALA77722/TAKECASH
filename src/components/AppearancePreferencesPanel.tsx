import { useState } from 'react';
import { Check, Moon, RotateCcw, Sun, Waves } from 'lucide-react';
import { useTheme } from './ThemeProvider';
import { OrbitalScene } from './OrbitalScene';
import { useUiPreferences } from './LocalPreferencesProvider';

export function AppearancePreferencesPanel({ compact = false }: { compact?: boolean }) {
  const { preferences, setReducedMotion, setDensity, resetPreferences } = useUiPreferences();
  const { theme, toggleTheme } = useTheme();
  const [notice, setNotice] = useState('');

  function updateMotion(value: boolean) {
    setReducedMotion(value);
    setNotice(value ? 'Animations réduites sur cet appareil.' : 'Animations standard activées sur cet appareil.');
  }

  function updateDensity(value: 'comfortable' | 'compact') {
    setDensity(value);
    setNotice(value === 'compact' ? 'Densité compacte appliquée.' : 'Densité confortable appliquée.');
  }

  function reset() {
    resetPreferences();
    setNotice('Préférences d’interface réinitialisées.');
  }

  return (
    <section className={`preferences-panel surface${compact ? ' preferences-panel--compact' : ''}`} aria-labelledby={compact ? 'appearance-settings-title' : 'preferences-title'}>
      <div className="preferences-panel__heading">
        <OrbitalScene variant="profile" />
        <span className="video-panel-kicker">APPARENCE · ENREGISTREMENT LOCAL</span>
        <h2 id={compact ? 'appearance-settings-title' : 'preferences-title'}>Choisissez votre confort de lecture.</h2>
        <p>Ces réglages restent sur cet appareil et ne changent ni votre compte ni les données du service.</p>
      </div>

      <div className="preference-row">
        <div className="preference-row__copy"><span className="preference-row__icon"><Waves size={18} /></span><span><strong>Réduire les animations</strong><small>Respecte aussi le réglage de réduction des mouvements de votre appareil.</small></span></div>
        <button
          type="button"
          className={`preference-switch${preferences.reducedMotion ? ' is-on' : ''}`}
          role="switch"
          aria-checked={preferences.reducedMotion}
          aria-label="Réduire les animations"
          onClick={() => updateMotion(!preferences.reducedMotion)}
        ><span /></button>
      </div>

      <fieldset className="preference-density">
        <legend>Densité de l’affichage</legend>
        <p>Les espacements sont ajustés sans réduire la taille du texte.</p>
        <div className="preference-choice-grid" role="group" aria-label="Choisir la densité de l’affichage">
          <button type="button" aria-pressed={preferences.density === 'comfortable'} className={`preference-choice${preferences.density === 'comfortable' ? ' is-selected' : ''}`} onClick={() => updateDensity('comfortable')}>
            <span className="preference-choice__preview preference-choice__preview--comfortable" aria-hidden="true"><i /><i /><i /></span>
            <span><strong>Confortable</strong><small>Plus d’espace entre les éléments</small></span>
            {preferences.density === 'comfortable' && <Check size={16} aria-hidden="true" />}
          </button>
          <button type="button" aria-pressed={preferences.density === 'compact'} className={`preference-choice${preferences.density === 'compact' ? ' is-selected' : ''}`} onClick={() => updateDensity('compact')}>
            <span className="preference-choice__preview preference-choice__preview--compact" aria-hidden="true"><i /><i /><i /></span>
            <span><strong>Compacte</strong><small>Espacement réduit, texte inchangé</small></span>
            {preferences.density === 'compact' && <Check size={16} aria-hidden="true" />}
          </button>
        </div>
      </fieldset>

      <div className="preference-row preference-row--theme">
        <div className="preference-row__copy"><span className="preference-row__icon">{theme === 'dark' ? <Moon size={18} /> : <Sun size={18} />}</span><span><strong>Thème {theme === 'dark' ? 'sombre' : 'clair'}</strong><small>Apparence enregistrée localement.</small></span></div>
        <button type="button" className="button button--light" onClick={toggleTheme}>Passer au thème {theme === 'dark' ? 'clair' : 'sombre'}</button>
      </div>

      {notice && <p className="preferences-feedback" role="status" aria-live="polite">{notice}</p>}
      <div className="preferences-panel__footer"><span>Enregistrement automatique · aucun appel serveur</span><button type="button" className="preference-reset" onClick={reset}><RotateCcw size={14} /> Réinitialiser</button></div>
    </section>
  );
}
