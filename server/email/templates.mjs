const TEMPLATE_KEYS = new Set([
  'email_verification',
  'password_reset',
  'sensitive_login',
  'password_changed',
  'security_settings_changed',
  'admin_important',
]);

const CATALOG = {
  fr: {
    email_verification: {
      subject: 'Confirmez votre adresse e-mail TAKECASH',
      title: 'Confirmez votre adresse e-mail',
      paragraphs: [
        'Une demande de confirmation d’adresse e-mail a été effectuée pour votre compte TAKECASH.',
        'Votre adresse ne sera considérée comme vérifiée qu’après validation de ce lien. Si vous n’êtes pas à l’origine de cette demande, ignorez ce message.',
      ],
      action: 'Confirmer mon adresse',
      expiry: 'Lien valable jusqu’au',
      footer: 'Pour votre sécurité, ce lien est personnel et ne peut être utilisé qu’une seule fois.',
    },
    password_reset: {
      subject: 'Réinitialisez votre mot de passe TAKECASH',
      title: 'Choisissez un nouveau mot de passe',
      paragraphs: [
        'Une demande de récupération de compte TAKECASH a été effectuée.',
        'Ce lien permet de définir un nouveau mot de passe et ferme les sessions existantes. Si vous n’avez pas demandé cette modification, ignorez ce message et sécurisez votre compte.',
      ],
      action: 'Réinitialiser mon mot de passe',
      expiry: 'Lien valable jusqu’au',
      footer: 'Ce lien est personnel et ne peut être utilisé qu’une seule fois. TAKECASH ne vous demandera jamais votre mot de passe par e-mail.',
    },
    sensitive_login: {
      subject: 'Nouvelle connexion à votre compte TAKECASH',
      title: 'Une nouvelle connexion a été détectée',
      paragraphs: [
        'Une connexion depuis un nouvel environnement vient d’être effectuée sur votre compte TAKECASH.',
        'Si vous en êtes à l’origine, aucune action n’est nécessaire. Sinon, réinitialisez immédiatement votre mot de passe et vérifiez les sessions de votre compte.',
      ],
      footer: 'Pour votre sécurité, aucun mot de passe ni jeton de session n’est inclus dans cette notification.',
    },
    password_changed: {
      subject: 'Votre mot de passe TAKECASH a été modifié',
      title: 'Mot de passe modifié',
      paragraphs: [
        'Le mot de passe de votre compte TAKECASH vient d’être modifié. Toutes les sessions existantes ont été fermées.',
        'Si vous n’êtes pas à l’origine de cette action, contactez l’assistance TAKECASH depuis le site officiel et sécurisez votre compte.',
      ],
      footer: 'Cette notification ne contient jamais votre nouveau mot de passe.',
    },
    security_settings_changed: {
      subject: 'Les paramètres de sécurité TAKECASH ont changé',
      title: 'Modification des paramètres de sécurité',
      paragraphs: [
        'Une modification des paramètres de sécurité de votre compte TAKECASH vient d’être confirmée.',
        'Si vous n’êtes pas à l’origine de cette action, connectez-vous au site officiel, vérifiez vos sessions et demandez de l’aide à l’assistance.',
      ],
      footer: 'Ne transmettez jamais un code MFA ou un code de secours à une autre personne.',
    },
    admin_important: {
      subject: 'Information administrative importante · TAKECASH',
      title: 'Information administrative importante',
      paragraphs: [
        'Une information importante liée à l’exploitation sécurisée de TAKECASH nécessite votre attention.',
      ],
      footer: 'Connectez-vous à la console d’administration sécurisée pour consulter les informations autorisées.',
    },
  },
  en: {
    email_verification: {
      subject: 'Confirm your TAKECASH email address',
      title: 'Confirm your email address',
      paragraphs: [
        'A request was made to confirm the email address for your TAKECASH account.',
        'Your address is not considered verified until this link is validated. If you did not request this, ignore this message.',
      ],
      action: 'Confirm my address',
      expiry: 'Link expires at',
      footer: 'For your security, this personal link can only be used once.',
    },
    password_reset: {
      subject: 'Reset your TAKECASH password',
      title: 'Choose a new password',
      paragraphs: [
        'A TAKECASH account recovery request was made.',
        'This link lets you set a new password and closes existing sessions. If you did not request this, ignore this message and secure your account.',
      ],
      action: 'Reset my password',
      expiry: 'Link expires at',
      footer: 'This personal link can only be used once. TAKECASH will never ask for your password by email.',
    },
    sensitive_login: {
      subject: 'New sign-in to your TAKECASH account',
      title: 'A new sign-in was detected',
      paragraphs: [
        'A sign-in from a new environment was completed for your TAKECASH account.',
        'If this was you, no action is needed. Otherwise, reset your password immediately and review your active sessions.',
      ],
      footer: 'For your security, this notification never includes a password or session token.',
    },
    password_changed: {
      subject: 'Your TAKECASH password was changed',
      title: 'Password changed',
      paragraphs: [
        'The password for your TAKECASH account was changed. All existing sessions have been closed.',
        'If you did not make this change, contact TAKECASH support through the official website and secure your account.',
      ],
      footer: 'This notification never contains your new password.',
    },
    security_settings_changed: {
      subject: 'Your TAKECASH security settings changed',
      title: 'Security settings changed',
      paragraphs: [
        'A change to the security settings for your TAKECASH account was confirmed.',
        'If you did not make this change, sign in through the official website, review your sessions, and contact support.',
      ],
      footer: 'Never share an MFA code or recovery code with anyone.',
    },
    admin_important: {
      subject: 'Important administrative notice · TAKECASH',
      title: 'Important administrative notice',
      paragraphs: [
        'An important TAKECASH security or operations notice requires your attention.',
      ],
      footer: 'Sign in to the secure administration console to review authorized information.',
    },
  },
};

function cleanText(value, maxLength = 500) {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength)
    : '';
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function validateActionUrl(value) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 2048) {
    throw new TypeError('A valid security action URL is required for this email template.');
  }
  let url;
  try { url = new URL(value); } catch {
    throw new TypeError('Security action URL must be absolute.');
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new TypeError('Security action URL must use HTTP(S) and contain no credentials.');
  }
  return url.toString();
}

function formattedExpiry(value, locale) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError('A valid expiry date is required for this email template.');
  const languageTag = locale === 'en' ? 'en-GB' : 'fr-FR';
  return `${new Intl.DateTimeFormat(languageTag, {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC',
  }).format(date)} UTC`;
}

export function normalizeEmailLocale(locale) {
  return typeof locale === 'string' && /^en(?:[-_]|$)/i.test(locale.trim()) ? 'en' : 'fr';
}

export function renderSecurityEmail(templateKey, {
  locale = 'fr',
  actionUrl = null,
  expiresAt = null,
  displayName = '',
  detail = '',
} = {}) {
  if (!TEMPLATE_KEYS.has(templateKey)) throw new TypeError('Unknown security email template.');
  const language = normalizeEmailLocale(locale);
  const template = CATALOG[language][templateKey];
  const safeName = cleanText(displayName, 80);
  const safeDetail = cleanText(detail, 500);
  const action = ['email_verification', 'password_reset'].includes(templateKey)
    ? validateActionUrl(actionUrl)
    : null;
  const expiry = action ? formattedExpiry(expiresAt, language) : null;
  const greeting = safeName
    ? (language === 'fr' ? `Bonjour ${safeName},` : `Hello ${safeName},`)
    : (language === 'fr' ? 'Bonjour,' : 'Hello,');
  const paragraphs = [...template.paragraphs];
  if (safeDetail && templateKey === 'admin_important') paragraphs.splice(0, 1, safeDetail);
  if (expiry) paragraphs.push(`${template.expiry} ${expiry}.`);
  const text = [
    'TAKECASH',
    template.title,
    '',
    greeting,
    ...paragraphs,
    ...(action ? ['', `${template.action}: ${action}`] : []),
    '',
    template.footer,
    '',
    language === 'fr' ? 'TAKECASH · Sécurité du compte' : 'TAKECASH · Account security',
  ].join('\n\n');
  const htmlParagraphs = paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join('\n');
  const actionMarkup = action
    ? `<p><a href="${escapeHtml(action)}" style="display:inline-block;padding:12px 18px;color:#10251a;background:#d7fb70;border-radius:8px;text-decoration:none;font-weight:700">${escapeHtml(template.action)}</a></p>`
    : '';
  const html = `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(template.subject)}</title></head><body style="margin:0;padding:28px 12px;background:#f4f6ef;color:#1b2b20;font-family:Arial,Helvetica,sans-serif"><main style="max-width:560px;margin:0 auto;padding:28px;background:#fff;border:1px solid #e2e8dc;border-radius:16px"><p style="margin:0 0 20px;color:#426c4b;font-size:12px;font-weight:800;letter-spacing:.12em">TAKECASH</p><h1 style="margin:0 0 22px;font-size:24px;line-height:1.25">${escapeHtml(template.title)}</h1><p>${escapeHtml(greeting)}</p>${htmlParagraphs}${actionMarkup}<p style="margin-top:26px;color:#607064;font-size:12px;line-height:1.6">${escapeHtml(template.footer)}</p></main></body></html>`;

  return { subject: template.subject, text, html, locale: language, templateKey };
}

export const SECURITY_EMAIL_TEMPLATES = Object.freeze([...TEMPLATE_KEYS]);
