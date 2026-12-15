import type { ZodIssue } from 'zod';
import type { PRODUCTS, CATEGORIES } from './complaints';
import { ADJUSTMENTS, SUPPORT_TEXT } from './vulnerability';
import STATIC_NAMES from './public-form-names.json';
import { EXTRA_FORM_TRANSLATIONS } from './public-form-i18n-extra';

const BASE_LANGUAGES = ['en', 'fr', 'es', 'pt', 'pl', 'nl'] as const;
export const EXTRA_LANGUAGES = ['de', 'it', 'lt', 'sv', 'da', 'cs', 'ro', 'ga'] as const;
export const PUBLIC_FORM_LANGUAGES = [...BASE_LANGUAGES, ...EXTRA_LANGUAGES] as const;
/** Correspondence languages accepted by migration 0023. */
export const INTAKE_CORRESPONDENCE_LANGUAGES = PUBLIC_FORM_LANGUAGES;
export type PublicFormLanguage = typeof PUBLIC_FORM_LANGUAGES[number];
export const NATIVE_LANGUAGE_NAMES: Record<PublicFormLanguage, string> = { en: 'English', fr: 'Français', es: 'Español', pt: 'Português', pl: 'Polski', nl: 'Nederlands', de: 'Deutsch', it: 'Italiano', lt: 'Lietuvių', sv: 'Svenska', da: 'Dansk', cs: 'Čeština', ro: 'Română', ga: 'Gaeilge' };
const keys = ['heading', 'description', 'intro', 'uiLanguage', 'details', 'name', 'customerRef', 'email', 'phone', 'country', 'language', 'complaint', 'product', 'category', 'summary', 'outcome', 'support', 'supportNote', 'privacy', 'acknowledgement', 'select', 'submit', 'submitting', 'received', 'submittedTo', 'reference', 'keepReference', 'unavailable', 'contactFirm', 'unavailableDescription', 'footer', 'logo', 'website', 'checkDetails', 'nameRequired', 'emailInvalid', 'countryRequired', 'languageRequired', 'productRequired', 'categoryRequired', 'summaryRequired', 'privacyRequired', 'tooLong', 'saveError', 'loadError'] as const;
export type PublicFormText = Record<typeof keys[number], string>;
const countryKeys = ['AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IS','IE','IT','LV','LI','LT','LU','MT','NL','NO','PL','PT','RO','SK','SI','ES','SE','GB','CH'] as const;
type Dictionary = PublicFormText & { products: Record<keyof typeof PRODUCTS, string>; categories: Record<keyof typeof CATEGORIES, string>; countries: Record<typeof countryKeys[number], string>; languages: Record<PublicFormLanguage, string> };
function options<K extends string>(names: readonly K[], labels: string): Record<K, string> {
  const values = labels.split('|');
  if (values.length !== names.length) throw new Error('Incomplete public form translations');
  return Object.fromEntries(names.map((key, i) => [key, values[i]])) as Record<K, string>;
}
const productKeys = ['payment_account','card','credit_transfer','direct_debit','e_money_wallet','merchant_acquiring','other'] as const;
const categoryKeys = ['unauthorised_transaction','fraud_or_scam','fees_and_charges','account_blocked_or_closed','payment_delay_or_failure','refund_or_chargeback','customer_service','data_protection','other'] as const;
const ENGLISH_LANGUAGE_NAMES: Record<PublicFormLanguage, string> = { en: 'English', fr: 'French', es: 'Spanish', pt: 'Portuguese', pl: 'Polish', nl: 'Dutch', de: 'German', it: 'Italian', lt: 'Lithuanian', sv: 'Swedish', da: 'Danish', cs: 'Czech', ro: 'Romanian', ga: 'Irish' };
type DisplayNamesCtor = new (locales: string[], options: { type: 'region' | 'language' }) => { of(code: string): string | undefined };
/** Localised names via Intl.DisplayNames; falls back to the supplied English names when unavailable. */
/** Dropdown labels start with a capital in every locale (French and others write language names in lower case mid-sentence). */
const capitalise = (label: string, locale: string) => label.charAt(0).toLocaleUpperCase(locale) + label.slice(1);
export function displayNames<K extends string>(locale: string, type: 'region' | 'language', codes: readonly K[], english: Record<K, string>, ctor: DisplayNamesCtor | null | undefined = (globalThis.Intl as { DisplayNames?: DisplayNamesCtor } | undefined)?.DisplayNames): Record<K, string> {
  let names: InstanceType<DisplayNamesCtor> | null = null;
  try { names = ctor ? new ctor([locale], { type }) : null; } catch { names = null; }
  return Object.fromEntries(codes.map(code => { let label: string | undefined; try { label = names?.of(code); } catch { label = undefined; } return [code, label && label !== code ? capitalise(label, locale) : english[code]]; })) as Record<K, string>;
}
function baseLanguages(locale: string, labels: string): Record<PublicFormLanguage,string> { return { ...options(BASE_LANGUAGES, labels), ...STATIC_NAMES[locale as keyof typeof STATIC_NAMES].languages }; }
// Translations need native-speaker review before launch; French still needs owner review; de/it/lt/sv/da/cs/ro/ga are DeepL + reviewer-edited, not native-reviewed.
const BASE_I18N = {
  en: {
    heading: 'Submit a complaint', description: 'Submit a customer complaint to {firm}.', intro: 'Fields marked * are required. Do not include passwords, PINs or full card numbers.', uiLanguage: 'Form language', details: 'Your details', name: 'Your name *', customerRef: 'Customer / account ID', email: 'Email', phone: 'Phone', country: 'Your country *', language: 'Preferred correspondence language', complaint: 'Your complaint', product: 'Product *', category: 'Category *', summary: 'What happened? *', outcome: 'How would you like this resolved?', support: 'I need additional support due to my personal circumstances', supportNote: 'Additional support needed (optional)', privacy: 'Privacy notice', acknowledgement: 'I have read the privacy notice. *', select: 'Select', submit: 'Submit complaint', submitting: 'Submitting…', received: 'Complaint received', submittedTo: 'Your complaint has been submitted to {firm}.', reference: 'Your reference number', keepReference: 'Keep this reference for any correspondence with the firm.', unavailable: 'Complaint form unavailable', contactFirm: 'Please contact the firm directly to submit your complaint.', unavailableDescription: 'This complaint form is currently unavailable.', footer: 'Complaints handled using Redress', logo: '{firm} logo', website: 'Website', checkDetails: 'Check your details.', nameRequired: 'Your name is required.', emailInvalid: 'Enter a valid email address.', countryRequired: 'Select your country.', languageRequired: 'Select a correspondence language.', productRequired: 'Select a product.', categoryRequired: 'Select a category.', summaryRequired: 'Tell us about your complaint.', privacyRequired: 'Please acknowledge the privacy notice.', tooLong: 'This field is too long. Maximum: {max} characters.', saveError: 'Your complaint could not be saved. Please try again.', loadError: 'The complaint form could not be loaded. Please try again.',
    products: options(productKeys, 'Payment account|Card|Credit transfer|Direct debit|E-money wallet|Merchant acquiring|Other service'), categories: options(categoryKeys, 'Unauthorised transaction|Fraud or scam|Fees and charges|Account blocked or closed|Payment delay or failure|Refund or chargeback|Customer service|Data protection|Other'), countries: options(countryKeys, 'Austria|Belgium|Bulgaria|Croatia|Cyprus|Czechia|Denmark|Estonia|Finland|France|Germany|Greece|Hungary|Iceland|Ireland|Italy|Latvia|Liechtenstein|Lithuania|Luxembourg|Malta|Netherlands|Norway|Poland|Portugal|Romania|Slovakia|Slovenia|Spain|Sweden|United Kingdom|Switzerland'), languages: baseLanguages('en', 'English|French|Spanish|Portuguese|Polish|Dutch'),
  },
  fr: {
    heading: 'Déposer une réclamation', description: 'Déposez une réclamation auprès de {firm}.', intro: 'Les champs marqués * sont obligatoires. Ne communiquez pas de mots de passe, de codes PIN ni de numéros de carte complets.', uiLanguage: 'Langue du formulaire', details: 'Vos coordonnées', name: 'Votre nom *', customerRef: 'Identifiant client / compte', email: 'E-mail', phone: 'Téléphone', country: 'Votre pays *', language: 'Langue de correspondance souhaitée', complaint: 'Votre réclamation', product: 'Produit *', category: 'Catégorie *', summary: 'Que s’est-il passé ? *', outcome: 'Quelle solution souhaitez-vous ?', support: 'J’ai besoin d’un accompagnement supplémentaire en raison de ma situation personnelle', supportNote: 'Accompagnement souhaité (facultatif)', privacy: 'Notice de confidentialité', acknowledgement: 'J’ai lu la notice de confidentialité. *', select: 'Sélectionner', submit: 'Envoyer la réclamation', submitting: 'Envoi en cours…', received: 'Réclamation reçue', submittedTo: 'Votre réclamation a été transmise à {firm}.', reference: 'Votre numéro de référence', keepReference: 'Conservez cette référence pour toute correspondance avec l’entreprise.', unavailable: 'Formulaire de réclamation indisponible', contactFirm: 'Veuillez contacter directement l’entreprise pour déposer votre réclamation.', unavailableDescription: 'Ce formulaire de réclamation est actuellement indisponible.', footer: 'Réclamations traitées avec Redress', logo: 'Logo de {firm}', website: 'Site web', checkDetails: 'Vérifiez vos informations.', nameRequired: 'Votre nom est obligatoire.', emailInvalid: 'Saisissez une adresse e-mail valide.', countryRequired: 'Sélectionnez votre pays.', languageRequired: 'Sélectionnez une langue de correspondance.', productRequired: 'Sélectionnez un produit.', categoryRequired: 'Sélectionnez une catégorie.', summaryRequired: 'Décrivez votre réclamation.', privacyRequired: 'Veuillez confirmer avoir lu la notice de confidentialité.', tooLong: 'Ce champ est trop long. Maximum : {max} caractères.', saveError: 'Votre réclamation n’a pas pu être enregistrée. Veuillez réessayer.', loadError: 'Le formulaire n’a pas pu être chargé. Veuillez réessayer.',
    products: options(productKeys, 'Compte de paiement|Carte|Virement|Prélèvement|Portefeuille de monnaie électronique|Acquisition de paiements pour commerçants|Autre'), categories: options(categoryKeys, 'Opération non autorisée|Fraude ou escroquerie|Frais et commissions|Compte bloqué ou clôturé|Retard ou échec de paiement|Remboursement ou contestation de paiement|Service client|Protection des données|Autre'), countries: options(countryKeys, 'Autriche|Belgique|Bulgarie|Croatie|Chypre|Tchéquie|Danemark|Estonie|Finlande|France|Allemagne|Grèce|Hongrie|Islande|Irlande|Italie|Lettonie|Liechtenstein|Lituanie|Luxembourg|Malte|Pays-Bas|Norvège|Pologne|Portugal|Roumanie|Slovaquie|Slovénie|Espagne|Suède|Royaume-Uni|Suisse'), languages: baseLanguages('fr', 'Anglais|Français|Espagnol|Portugais|Polonais|Néerlandais'),
  },
  es: {
    heading: 'Presentar una reclamación', description: 'Presente una reclamación a {firm}.', intro: 'Los campos marcados con * son obligatorios. No incluya contraseñas, PIN ni números de tarjeta completos.', uiLanguage: 'Idioma del formulario', details: 'Sus datos', name: 'Su nombre *', customerRef: 'Identificador de cliente / cuenta', email: 'Correo electrónico', phone: 'Teléfono', country: 'Su país *', language: 'Idioma de correspondencia preferido', complaint: 'Su reclamación', product: 'Producto *', category: 'Categoría *', summary: '¿Qué ocurrió? *', outcome: '¿Cómo le gustaría que se resolviera?', support: 'Necesito apoyo adicional debido a mis circunstancias personales', supportNote: 'Apoyo adicional necesario (opcional)', privacy: 'Aviso de privacidad', acknowledgement: 'He leído el aviso de privacidad. *', select: 'Seleccionar', submit: 'Enviar reclamación', submitting: 'Enviando…', received: 'Reclamación recibida', submittedTo: 'Su reclamación se ha enviado a {firm}.', reference: 'Su número de referencia', keepReference: 'Conserve esta referencia para cualquier correspondencia con la empresa.', unavailable: 'Formulario de reclamación no disponible', contactFirm: 'Contacte directamente con la empresa para presentar su reclamación.', unavailableDescription: 'Este formulario de reclamación no está disponible actualmente.', footer: 'Reclamaciones gestionadas con Redress', logo: 'Logotipo de {firm}', website: 'Sitio web', checkDetails: 'Revise sus datos.', nameRequired: 'Su nombre es obligatorio.', emailInvalid: 'Introduzca una dirección de correo electrónico válida.', countryRequired: 'Seleccione su país.', languageRequired: 'Seleccione un idioma de correspondencia.', productRequired: 'Seleccione un producto.', categoryRequired: 'Seleccione una categoría.', summaryRequired: 'Describa su reclamación.', privacyRequired: 'Confirme que ha leído el aviso de privacidad.', tooLong: 'Este campo es demasiado largo. Máximo: {max} caracteres.', saveError: 'No se ha podido guardar su reclamación. Inténtelo de nuevo.', loadError: 'No se ha podido cargar el formulario. Inténtelo de nuevo.',
    products: options(productKeys, 'Cuenta de pago|Tarjeta|Transferencia|Adeudo domiciliado|Monedero de dinero electrónico|Adquisición de pagos para comercios|Otro'), categories: options(categoryKeys, 'Operación no autorizada|Fraude o estafa|Gastos y comisiones|Cuenta bloqueada o cerrada|Retraso o fallo del pago|Reembolso o devolución de cargo|Atención al cliente|Protección de datos|Otro'), countries: options(countryKeys, 'Austria|Bélgica|Bulgaria|Croacia|Chipre|Chequia|Dinamarca|Estonia|Finlandia|Francia|Alemania|Grecia|Hungría|Islandia|Irlanda|Italia|Letonia|Liechtenstein|Lituania|Luxemburgo|Malta|Países Bajos|Noruega|Polonia|Portugal|Rumanía|Eslovaquia|Eslovenia|España|Suecia|Reino Unido|Suiza'), languages: baseLanguages('es', 'Inglés|Francés|Español|Portugués|Polaco|Neerlandés'),
  },
  pt: {
    heading: 'Apresentar uma reclamação', description: 'Apresente uma reclamação à {firm}.', intro: 'Os campos assinalados com * são obrigatórios. Não inclua palavras-passe, PIN nem números de cartão completos.', uiLanguage: 'Idioma do formulário', details: 'Os seus dados', name: 'O seu nome *', customerRef: 'Identificador de cliente / conta', email: 'E-mail', phone: 'Telefone', country: 'O seu país *', language: 'Idioma de correspondência preferido', complaint: 'A sua reclamação', product: 'Produto *', category: 'Categoria *', summary: 'O que aconteceu? *', outcome: 'Como gostaria que fosse resolvido?', support: 'Preciso de apoio adicional devido às minhas circunstâncias pessoais', supportNote: 'Apoio adicional necessário (opcional)', privacy: 'Aviso de privacidade', acknowledgement: 'Li o aviso de privacidade. *', select: 'Selecionar', submit: 'Enviar reclamação', submitting: 'A enviar…', received: 'Reclamação recebida', submittedTo: 'A sua reclamação foi enviada à {firm}.', reference: 'O seu número de referência', keepReference: 'Guarde esta referência para qualquer correspondência com a empresa.', unavailable: 'Formulário de reclamação indisponível', contactFirm: 'Contacte diretamente a empresa para apresentar a sua reclamação.', unavailableDescription: 'Este formulário de reclamação está atualmente indisponível.', footer: 'Reclamações geridas com Redress', logo: 'Logótipo de {firm}', website: 'Site', checkDetails: 'Verifique os seus dados.', nameRequired: 'O seu nome é obrigatório.', emailInvalid: 'Introduza um endereço de e-mail válido.', countryRequired: 'Selecione o seu país.', languageRequired: 'Selecione um idioma de correspondência.', productRequired: 'Selecione um produto.', categoryRequired: 'Selecione uma categoria.', summaryRequired: 'Descreva a sua reclamação.', privacyRequired: 'Confirme que leu o aviso de privacidade.', tooLong: 'Este campo é demasiado longo. Máximo: {max} caracteres.', saveError: 'Não foi possível guardar a sua reclamação. Tente novamente.', loadError: 'Não foi possível carregar o formulário. Tente novamente.',
    products: options(productKeys, 'Conta de pagamento|Cartão|Transferência|Débito direto|Carteira de moeda eletrónica|Aquisição de pagamentos para comerciantes|Outro'), categories: options(categoryKeys, 'Operação não autorizada|Fraude ou burla|Taxas e encargos|Conta bloqueada ou encerrada|Atraso ou falha no pagamento|Reembolso ou estorno|Apoio ao cliente|Proteção de dados|Outro'), countries: options(countryKeys, 'Áustria|Bélgica|Bulgária|Croácia|Chipre|Chéquia|Dinamarca|Estónia|Finlândia|França|Alemanha|Grécia|Hungria|Islândia|Irlanda|Itália|Letónia|Liechtenstein|Lituânia|Luxemburgo|Malta|Países Baixos|Noruega|Polónia|Portugal|Roménia|Eslováquia|Eslovénia|Espanha|Suécia|Reino Unido|Suíça'), languages: baseLanguages('pt', 'Inglês|Francês|Espanhol|Português|Polaco|Neerlandês'),
  },
  pl: {
    heading: 'Złóż reklamację', description: 'Złóż reklamację do {firm}.', intro: 'Pola oznaczone * są obowiązkowe. Nie podawaj haseł, kodów PIN ani pełnych numerów kart.', uiLanguage: 'Język formularza', details: 'Twoje dane', name: 'Imię i nazwisko *', customerRef: 'Identyfikator klienta / konta', email: 'E-mail', phone: 'Telefon', country: 'Twój kraj *', language: 'Preferowany język korespondencji', complaint: 'Twoja reklamacja', product: 'Produkt *', category: 'Kategoria *', summary: 'Co się stało? *', outcome: 'Jakiego rozwiązania oczekujesz?', support: 'Potrzebuję dodatkowego wsparcia ze względu na moją sytuację osobistą', supportNote: 'Potrzebne dodatkowe wsparcie (opcjonalnie)', privacy: 'Informacja o prywatności', acknowledgement: 'Zapoznałem(-am) się z informacją o prywatności. *', select: 'Wybierz', submit: 'Wyślij reklamację', submitting: 'Wysyłanie…', received: 'Reklamacja otrzymana', submittedTo: 'Twoja reklamacja została przesłana do {firm}.', reference: 'Twój numer referencyjny', keepReference: 'Zachowaj ten numer do korespondencji z firmą.', unavailable: 'Formularz reklamacji niedostępny', contactFirm: 'Skontaktuj się bezpośrednio z firmą, aby złożyć reklamację.', unavailableDescription: 'Ten formularz reklamacji jest obecnie niedostępny.', footer: 'Reklamacje obsługiwane za pomocą Redress', logo: 'Logo {firm}', website: 'Strona internetowa', checkDetails: 'Sprawdź swoje dane.', nameRequired: 'Imię i nazwisko są wymagane.', emailInvalid: 'Podaj prawidłowy adres e-mail.', countryRequired: 'Wybierz swój kraj.', languageRequired: 'Wybierz język korespondencji.', productRequired: 'Wybierz produkt.', categoryRequired: 'Wybierz kategorię.', summaryRequired: 'Opisz swoją reklamację.', privacyRequired: 'Potwierdź zapoznanie się z informacją o prywatności.', tooLong: 'To pole jest zbyt długie. Maksymalnie: {max} znaków.', saveError: 'Nie udało się zapisać reklamacji. Spróbuj ponownie.', loadError: 'Nie udało się załadować formularza. Spróbuj ponownie.',
    products: options(productKeys, 'Rachunek płatniczy|Karta|Przelew|Polecenie zapłaty|Portfel pieniądza elektronicznego|Obsługa akceptantów|Inny'), categories: options(categoryKeys, 'Nieautoryzowana transakcja|Oszustwo lub wyłudzenie|Opłaty i prowizje|Konto zablokowane lub zamknięte|Opóźnienie lub niepowodzenie płatności|Zwrot lub obciążenie zwrotne|Obsługa klienta|Ochrona danych|Inna'), countries: options(countryKeys, 'Austria|Belgia|Bułgaria|Chorwacja|Cypr|Czechy|Dania|Estonia|Finlandia|Francja|Niemcy|Grecja|Węgry|Islandia|Irlandia|Włochy|Łotwa|Liechtenstein|Litwa|Luksemburg|Malta|Niderlandy|Norwegia|Polska|Portugalia|Rumunia|Słowacja|Słowenia|Hiszpania|Szwecja|Wielka Brytania|Szwajcaria'), languages: baseLanguages('pl', 'Angielski|Francuski|Hiszpański|Portugalski|Polski|Niderlandzki'),
  },
  nl: {
    heading: 'Een klacht indienen', description: 'Dien een klacht in bij {firm}.', intro: 'Velden met * zijn verplicht. Vermeld geen wachtwoorden, pincodes of volledige kaartnummers.', uiLanguage: 'Taal van het formulier', details: 'Uw gegevens', name: 'Uw naam *', customerRef: 'Klant- / rekeningnummer', email: 'E-mail', phone: 'Telefoon', country: 'Uw land *', language: 'Gewenste correspondentietaal', complaint: 'Uw klacht', product: 'Product *', category: 'Categorie *', summary: 'Wat is er gebeurd? *', outcome: 'Hoe wilt u dat dit wordt opgelost?', support: 'Ik heb extra ondersteuning nodig vanwege mijn persoonlijke omstandigheden', supportNote: 'Benodigde extra ondersteuning (optioneel)', privacy: 'Privacyverklaring', acknowledgement: 'Ik heb de privacyverklaring gelezen. *', select: 'Selecteren', submit: 'Klacht indienen', submitting: 'Bezig met indienen…', received: 'Klacht ontvangen', submittedTo: 'Uw klacht is ingediend bij {firm}.', reference: 'Uw referentienummer', keepReference: 'Bewaar deze referentie voor alle correspondentie met het bedrijf.', unavailable: 'Klachtenformulier niet beschikbaar', contactFirm: 'Neem rechtstreeks contact op met het bedrijf om uw klacht in te dienen.', unavailableDescription: 'Dit klachtenformulier is momenteel niet beschikbaar.', footer: 'Klachten behandeld met Redress', logo: 'Logo van {firm}', website: 'Website', checkDetails: 'Controleer uw gegevens.', nameRequired: 'Uw naam is verplicht.', emailInvalid: 'Voer een geldig e-mailadres in.', countryRequired: 'Selecteer uw land.', languageRequired: 'Selecteer een correspondentietaal.', productRequired: 'Selecteer een product.', categoryRequired: 'Selecteer een categorie.', summaryRequired: 'Beschrijf uw klacht.', privacyRequired: 'Bevestig dat u de privacyverklaring hebt gelezen.', tooLong: 'Dit veld is te lang. Maximum: {max} tekens.', saveError: 'Uw klacht kon niet worden opgeslagen. Probeer het opnieuw.', loadError: 'Het formulier kon niet worden geladen. Probeer het opnieuw.',
    products: options(productKeys, 'Betaalrekening|Kaart|Overboeking|Automatische incasso|Elektronische geldportemonnee|Betaalacceptatie voor handelaren|Overig'), categories: options(categoryKeys, 'Niet-toegestane transactie|Fraude of oplichting|Kosten en vergoedingen|Rekening geblokkeerd of gesloten|Vertraagde of mislukte betaling|Terugbetaling of terugboeking|Klantenservice|Gegevensbescherming|Overig'), countries: options(countryKeys, 'Oostenrijk|België|Bulgarije|Kroatië|Cyprus|Tsjechië|Denemarken|Estland|Finland|Frankrijk|Duitsland|Griekenland|Hongarije|IJsland|Ierland|Italië|Letland|Liechtenstein|Litouwen|Luxemburg|Malta|Nederland|Noorwegen|Polen|Portugal|Roemenië|Slowakije|Slovenië|Spanje|Zweden|Verenigd Koninkrijk|Zwitserland'), languages: baseLanguages('nl', 'Engels|Frans|Spaans|Portugees|Pools|Nederlands'),
  },
} satisfies Record<typeof BASE_LANGUAGES[number], Dictionary>;
const ENGLISH_COUNTRIES = BASE_I18N.en.countries;
function extraDictionary(lang: typeof EXTRA_LANGUAGES[number]): Dictionary {
  const source = EXTRA_FORM_TRANSLATIONS[lang];
  return { ...source.strings, products: options(productKeys, source.products), categories: options(categoryKeys, source.categories), countries: STATIC_NAMES[lang].countries, languages: STATIC_NAMES[lang].languages };
}
const ALL_I18N = { ...BASE_I18N, ...Object.fromEntries(EXTRA_LANGUAGES.map(lang => [lang, extraDictionary(lang)])) as Record<typeof EXTRA_LANGUAGES[number], Dictionary> };
export const SUPPORT_KEYS = ['supportNeeds', 'supportHint', 'supportConsent', ...Object.keys(ADJUSTMENTS).map(key => `adjustment.${key}`)] as const;
type SupportKey = keyof typeof SUPPORT_TEXT | `adjustment.${keyof typeof ADJUSTMENTS}`;
type SupportText = Record<SupportKey, string>;
const SUPPORT_I18N = {
  "fr": {
    "supportNeeds": "Besoins d’accompagnement",
    "supportHint": "Décrivez l’accompagnement dont vous avez besoin, sans détails médicaux.",
    "supportConsent": "J’accepte que l’entreprise enregistre que j’ai besoin d’un accompagnement supplémentaire.",
    "adjustment.extra_time": "Plus de temps pour répondre",
    "adjustment.alternative_format": "Gros caractères ou format audio",
    "adjustment.preferred_channel": "Téléphone, courrier ou e-mail",
    "adjustment.language_support": "Aide linguistique",
    "adjustment.trusted_third_party": "Aide d’une personne de confiance",
    "adjustment.simplified_language": "Langage plus simple",
    "adjustment.other": "Autre accompagnement"
  },
  "es": {
    "supportNeeds": "Necesidades de apoyo",
    "supportHint": "Describa el apoyo que necesita, sin detalles médicos.",
    "supportConsent": "Acepto que la empresa registre que necesito apoyo adicional.",
    "adjustment.extra_time": "Más tiempo para responder",
    "adjustment.alternative_format": "Letra grande o audio",
    "adjustment.preferred_channel": "Teléfono, correo postal o correo electrónico",
    "adjustment.language_support": "Apoyo lingüístico",
    "adjustment.trusted_third_party": "Ayuda de una persona de confianza",
    "adjustment.simplified_language": "Lenguaje más sencillo",
    "adjustment.other": "Otro tipo de apoyo"
  },
  "pt": {
    "supportNeeds": "Necessidades de apoio",
    "supportHint": "Descreva o apoio de que necessita, sem pormenores médicos.",
    "supportConsent": "Aceito que a empresa registe que necessito de apoio adicional.",
    "adjustment.extra_time": "Mais tempo para responder",
    "adjustment.alternative_format": "Letra grande ou áudio",
    "adjustment.preferred_channel": "Telefone, correio ou e-mail",
    "adjustment.language_support": "Apoio linguístico",
    "adjustment.trusted_third_party": "Ajuda de uma pessoa de confiança",
    "adjustment.simplified_language": "Linguagem mais simples",
    "adjustment.other": "Outro tipo de apoio"
  },
  "pl": {
    "supportNeeds": "Potrzebne wsparcie",
    "supportHint": "Opisz, jakiego wsparcia potrzebujesz, bez szczegółów medycznych.",
    "supportConsent": "Zgadzam się, aby firma odnotowała, że potrzebuję dodatkowego wsparcia.",
    "adjustment.extra_time": "Więcej czasu na odpowiedź",
    "adjustment.alternative_format": "Duży druk lub wersja audio",
    "adjustment.preferred_channel": "Telefon, poczta lub e-mail",
    "adjustment.language_support": "Wsparcie językowe",
    "adjustment.trusted_third_party": "Pomoc zaufanej osoby",
    "adjustment.simplified_language": "Prostszy język",
    "adjustment.other": "Inne wsparcie"
  },
  "nl": {
    "supportNeeds": "Benodigde ondersteuning",
    "supportHint": "Beschrijf welke ondersteuning u nodig hebt, zonder medische details.",
    "supportConsent": "Ik ga ermee akkoord dat het bedrijf vastlegt dat ik extra ondersteuning nodig heb.",
    "adjustment.extra_time": "Meer tijd om te reageren",
    "adjustment.alternative_format": "Grote letters of audio",
    "adjustment.preferred_channel": "Telefoon, post of e-mail",
    "adjustment.language_support": "Taalondersteuning",
    "adjustment.trusted_third_party": "Hulp van een vertrouwenspersoon",
    "adjustment.simplified_language": "Eenvoudigere taal",
    "adjustment.other": "Andere ondersteuning"
  },
  "de": {
    "supportNeeds": "Unterstützungsbedarf",
    "supportHint": "Beschreiben Sie, welche Unterstützung Sie benötigen, ohne medizinische Details.",
    "supportConsent": "Ich bin damit einverstanden, dass das Unternehmen festhält, dass ich zusätzliche Unterstützung benötige.",
    "adjustment.extra_time": "Mehr Zeit zum Antworten",
    "adjustment.alternative_format": "Großdruck oder Audio",
    "adjustment.preferred_channel": "Telefon, Post oder E-Mail",
    "adjustment.language_support": "Sprachliche Unterstützung",
    "adjustment.trusted_third_party": "Hilfe durch eine Vertrauensperson",
    "adjustment.simplified_language": "Einfachere Sprache",
    "adjustment.other": "Andere Unterstützung"
  },
  "it": {
    "supportNeeds": "Esigenze di supporto",
    "supportHint": "Descrivi il supporto di cui hai bisogno, senza dettagli medici.",
    "supportConsent": "Acconsento che l’azienda registri che ho bisogno di ulteriore supporto.",
    "adjustment.extra_time": "Più tempo per rispondere",
    "adjustment.alternative_format": "Caratteri grandi o audio",
    "adjustment.preferred_channel": "Telefono, posta o e-mail",
    "adjustment.language_support": "Supporto linguistico",
    "adjustment.trusted_third_party": "Aiuto da una persona di fiducia",
    "adjustment.simplified_language": "Linguaggio più semplice",
    "adjustment.other": "Altro supporto"
  },
  "lt": {
    "supportNeeds": "Pagalbos poreikiai",
    "supportHint": "Aprašykite, kokios pagalbos jums reikia, nenurodydami medicininių detalių.",
    "supportConsent": "Sutinku, kad įmonė užregistruotų, jog man reikalinga papildoma pagalba.",
    "adjustment.extra_time": "Daugiau laiko atsakyti",
    "adjustment.alternative_format": "Didelis šriftas arba garso įrašas",
    "adjustment.preferred_channel": "Telefonu, paštu arba el. paštu",
    "adjustment.language_support": "Kalbinė pagalba",
    "adjustment.trusted_third_party": "Patikimo asmens pagalba",
    "adjustment.simplified_language": "Paprastesnė kalba",
    "adjustment.other": "Kita pagalba"
  },
  "sv": {
    "supportNeeds": "Behov av stöd",
    "supportHint": "Beskriv vilket stöd du behöver, utan medicinska detaljer.",
    "supportConsent": "Jag samtycker till att företaget registrerar att jag behöver extra stöd.",
    "adjustment.extra_time": "Mer tid att svara",
    "adjustment.alternative_format": "Stor stil eller ljud",
    "adjustment.preferred_channel": "Telefon, post eller e-post",
    "adjustment.language_support": "Språkstöd",
    "adjustment.trusted_third_party": "Hjälp från en person du litar på",
    "adjustment.simplified_language": "Enklare språk",
    "adjustment.other": "Annat stöd"
  },
  "da": {
    "supportNeeds": "Behov for støtte",
    "supportHint": "Beskriv, hvilken støtte du har brug for, uden medicinske detaljer.",
    "supportConsent": "Jeg accepterer, at virksomheden registrerer, at jeg har brug for ekstra støtte.",
    "adjustment.extra_time": "Mere tid til at svare",
    "adjustment.alternative_format": "Stor skrift eller lyd",
    "adjustment.preferred_channel": "Telefon, post eller e-mail",
    "adjustment.language_support": "Sproglig støtte",
    "adjustment.trusted_third_party": "Hjælp fra en person, du har tillid til",
    "adjustment.simplified_language": "Enklere sprog",
    "adjustment.other": "Anden støtte"
  },
  "cs": {
    "supportNeeds": "Potřebná podpora",
    "supportHint": "Popište, jakou podporu potřebujete, bez lékařských podrobností.",
    "supportConsent": "Souhlasím s tím, aby společnost zaznamenala, že potřebuji další podporu.",
    "adjustment.extra_time": "Více času na odpověď",
    "adjustment.alternative_format": "Velké písmo nebo zvukový záznam",
    "adjustment.preferred_channel": "Telefon, pošta nebo e-mail",
    "adjustment.language_support": "Jazyková podpora",
    "adjustment.trusted_third_party": "Pomoc důvěryhodné osoby",
    "adjustment.simplified_language": "Jednodušší jazyk",
    "adjustment.other": "Jiná podpora"
  },
  "ro": {
    "supportNeeds": "Nevoi de sprijin",
    "supportHint": "Descrieți sprijinul de care aveți nevoie, fără detalii medicale.",
    "supportConsent": "Sunt de acord ca firma să consemneze că am nevoie de sprijin suplimentar.",
    "adjustment.extra_time": "Mai mult timp pentru a răspunde",
    "adjustment.alternative_format": "Caractere mari sau format audio",
    "adjustment.preferred_channel": "Telefon, poștă sau e-mail",
    "adjustment.language_support": "Sprijin lingvistic",
    "adjustment.trusted_third_party": "Ajutorul unei persoane de încredere",
    "adjustment.simplified_language": "Limbaj mai simplu",
    "adjustment.other": "Alt tip de sprijin"
  },
  "ga": {
    "supportNeeds": "Riachtanais tacaíochta",
    "supportHint": "Déan cur síos ar an tacaíocht atá uait, gan sonraí leighis.",
    "supportConsent": "Aontaím go bhféadfaidh an chuideachta a thaifeadadh go bhfuil tacaíocht bhreise de dhíth orm.",
    "adjustment.extra_time": "Tuilleadh ama le freagairt",
    "adjustment.alternative_format": "Cló mór nó fuaim",
    "adjustment.preferred_channel": "Fón, post nó ríomhphost",
    "adjustment.language_support": "Tacaíocht teanga",
    "adjustment.trusted_third_party": "Cabhair ó dhuine iontaofa",
    "adjustment.simplified_language": "Teanga níos simplí",
    "adjustment.other": "Tacaíocht eile"
  }
} satisfies Record<Exclude<PublicFormLanguage, 'en'>, SupportText>;
const ENGLISH_SUPPORT = { ...SUPPORT_TEXT, ...Object.fromEntries(Object.entries(ADJUSTMENTS).map(([key, label]) => [`adjustment.${key}`, label])) } as SupportText;
// Short formal company wording; owner review pending.
const PRIVACY_FALLBACK: Record<PublicFormLanguage,string> = {
  en: "This privacy notice is only available in the company's default language.",
  fr: 'Cette notice de confidentialité est uniquement disponible dans la langue par défaut de l’entreprise.',
  es: 'Este aviso de privacidad solo está disponible en el idioma predeterminado de la empresa.',
  pt: 'Este aviso de privacidade só está disponível no idioma predefinido da empresa.',
  pl: 'Ta informacja o prywatności jest dostępna tylko w domyślnym języku firmy.',
  nl: 'Deze privacyverklaring is alleen beschikbaar in de standaardtaal van het bedrijf.',
  de: 'Dieser Datenschutzhinweis ist nur in der Standardsprache des Unternehmens verfügbar.',
  it: 'Questa informativa sulla privacy è disponibile solo nella lingua predefinita dell’azienda.',
  lt: 'Šis privatumo pranešimas pateikiamas tik numatytąja įmonės kalba.',
  sv: 'Detta integritetsmeddelande finns endast på företagets standardspråk.',
  da: 'Denne privatlivsmeddelelse er kun tilgængelig på virksomhedens standardsprog.',
  cs: 'Toto oznámení o ochraně soukromí je dostupné pouze ve výchozím jazyce společnosti.',
  ro: 'Această informare privind confidențialitatea este disponibilă doar în limba implicită a companiei.',
  ga: 'Níl an fógra príobháideachais seo ar fáil ach i dteanga réamhshocraithe na cuideachta.',
};
export const PUBLIC_FORM_I18N = Object.fromEntries(PUBLIC_FORM_LANGUAGES.map(lang=>[lang,{...ALL_I18N[lang],...(lang === 'en' ? ENGLISH_SUPPORT : SUPPORT_I18N[lang]),privacyFallback:PRIVACY_FALLBACK[lang]}])) as Record<PublicFormLanguage,Dictionary & SupportText & {privacyFallback:string}>;
export const PUBLIC_FORM_KEYS = keys;
export function isPublicFormLanguage(value: unknown): value is PublicFormLanguage { return typeof value === 'string' && PUBLIC_FORM_LANGUAGES.some(lang => lang === value); }
export function resolvePublicFormLanguage(urlLanguage?: unknown, browserLanguages: readonly string[] = []): PublicFormLanguage {
  if (urlLanguage !== undefined) return isPublicFormLanguage(urlLanguage) ? urlLanguage : 'en';
  for (const locale of browserLanguages) { const base = locale.toLowerCase().split('-')[0]; if (isPublicFormLanguage(base)) return base; }
  return 'en';
}
export function interpolate(text: string, value: string, token = 'firm') { return text.replace(`{${token}}`, value); }
export function publicFormIssueMessage(issue: ZodIssue | undefined, lang: PublicFormLanguage): string {
  const t = PUBLIC_FORM_I18N[lang];
  if (!issue) return t.checkDetails;
  if (issue.code === 'too_big' && issue.path[0] !== 'website') return interpolate(t.tooLong, String(issue.maximum), 'max');
  const fields: Record<string, keyof PublicFormText> = { complainant_name: 'nameRequired', complainant_email: 'emailInvalid', country_code: 'countryRequired', language: 'languageRequired', product: 'productRequired', category: 'categoryRequired', summary: 'summaryRequired', privacy_acknowledged: 'privacyRequired' };
  return t[fields[String(issue.path[0])] ?? 'checkDetails'];
}
// Never expose raw RPC, validation, or infrastructure errors to a complainant.
export function publicFormServerError(lang: PublicFormLanguage, loading = false) { return PUBLIC_FORM_I18N[lang][loading ? 'loadError' : 'saveError']; }
