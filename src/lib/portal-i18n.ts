// Customer portal text in the 14 public-form languages. The page opens in the complaint's correspondence
// language (portal_view.language), ?lang= overrides it, and English is the fallback. Non-English text needs a
// native speaker's review before real firms use it (same as the public form).
import { PUBLIC_FORM_LANGUAGES, type PublicFormLanguage } from './public-form-i18n';

export type PortalText = {
  pageTitle: string; yourComplaint: string; invalidTitle: string; invalidText: string; languageLabel: string;
  whereStands: string; done: string; notYet: string;
  steps: { received: string; investigating: string; answered: string };
  status: Record<'received' | 'investigating' | 'answered' | 'closed' | 'ombudsman', { label: string; text: string }>;
  received: string; due: string; lettersHeading: string; none: string; messagesHeading: string;
  messageLabel: string; messageHelp: string; messageSent: string; send: string; sending: string;
  closedNote: string; contact: string; procedure: string; keepPrivate: string;
  tooShort: string; tooLong: string; sendError: string; demoNotice: string;
  survey: { heading: string; question: string; comment: string; submit: string; thanks: string };
  letters: { acknowledgement: string; holding: string; progress_update: string; information_request: string; final: string; summary_resolution: string; closure: string; letter: string };
};

const en: PortalText = {
  pageTitle: 'Your complaint', yourComplaint: 'Your complaint {reference}', invalidTitle: 'This link does not work',
  invalidText: 'It may have expired or been replaced. Please contact the firm that handled your complaint and ask for a new link.', languageLabel: 'Language',
  whereStands: 'Where it stands: {label}', done: '(done)', notYet: '(not yet)',
  steps: { received: 'Received', investigating: 'Looking into it', answered: 'Answered' },
  status: {
    received: { label: 'Received', text: 'We have your complaint and will start looking into it shortly.' },
    investigating: { label: 'Looking into it', text: 'We are investigating your complaint.' },
    answered: { label: 'Answered', text: 'We have sent you our final response. If you are not happy with it, the letter explains what you can do next.' },
    closed: { label: 'Closed', text: 'Your complaint is closed.' },
    ombudsman: { label: 'With the ombudsman', text: 'Your complaint has been referred to the ombudsman. They will contact you about the next steps.' },
  },
  received: 'Received', due: 'We will send our final response by', lettersHeading: 'Letters we have sent you', none: 'None yet.', messagesHeading: 'Messages you have sent',
  messageLabel: 'Send a message to the person handling your complaint', messageHelp: 'For example, information they asked for. Do not include passwords, full card numbers or PINs. Up to 5 messages a day.',
  messageSent: 'Message sent. The person handling your complaint will see it.', send: 'Send message', sending: 'Sending…',
  closedNote: 'This complaint is no longer open, so you cannot send messages here.', contact: 'Contact', procedure: 'How {firm} handles complaints',
  keepPrivate: 'Keep this link private: anyone with it can see your complaint.',
  tooShort: 'Write at least 10 characters.', tooLong: 'Keep it under 3,000 characters.', sendError: 'Your message could not be sent. Please try again.',
  demoNotice: 'This is a demo page for a fictional firm. Do not enter real personal or payment information.',
  survey: { heading: "How did we do?", question: "How satisfied are you with how we handled your complaint? (1 = very unhappy, 5 = very happy)", comment: "Anything you would like to tell us? (optional)", submit: "Send", thanks: "Thank you. Your answer helps us improve." },
  letters: { acknowledgement: 'Acknowledgement', holding: 'Update on the delay', progress_update: 'Progress update', information_request: 'Request for information', final: 'Final response', summary_resolution: 'Resolution confirmation', closure: 'Closure', letter: 'Letter' },
};

const fr: PortalText = {
  pageTitle: 'Votre réclamation', yourComplaint: 'Votre réclamation {reference}', invalidTitle: 'Ce lien ne fonctionne pas',
  invalidText: 'Il a peut-être expiré ou été remplacé. Contactez l’entreprise qui traite votre réclamation et demandez-lui un nouveau lien.', languageLabel: 'Langue',
  whereStands: 'Où en est-elle : {label}', done: '(terminé)', notYet: '(pas encore)',
  steps: { received: 'Reçue', investigating: 'En cours d’examen', answered: 'Réponse envoyée' },
  status: {
    received: { label: 'Reçue', text: 'Nous avons bien reçu votre réclamation et allons l’examiner prochainement.' },
    investigating: { label: 'En cours d’examen', text: 'Nous examinons votre réclamation.' },
    answered: { label: 'Réponse envoyée', text: 'Nous vous avons adressé notre réponse. Si elle ne vous satisfait pas, le courrier indique les recours possibles.' },
    closed: { label: 'Clôturée', text: 'Votre réclamation est clôturée.' },
    ombudsman: { label: 'Chez le médiateur', text: 'Votre réclamation a été transmise au médiateur. Il vous contactera pour la suite.' },
  },
  received: 'Reçue le', due: 'Nous vous répondrons au plus tard le', lettersHeading: 'Courriers que nous vous avons envoyés', none: 'Aucun pour le moment.', messagesHeading: 'Messages que vous avez envoyés',
  messageLabel: 'Envoyer un message à la personne qui traite votre réclamation', messageHelp: 'Par exemple, les informations qu’elle vous a demandées. N’indiquez pas de mot de passe, de numéro de carte complet ni de code PIN. 5 messages par jour au maximum.',
  messageSent: 'Message envoyé. La personne qui traite votre réclamation le verra.', send: 'Envoyer le message', sending: 'Envoi…',
  closedNote: 'Cette réclamation n’est plus ouverte : vous ne pouvez plus envoyer de message ici.', contact: 'Écrivez à', procedure: 'Comment {firm} traite les réclamations',
  keepPrivate: 'Ne partagez pas ce lien : toute personne qui l’a peut consulter votre réclamation.',
  tooShort: 'Écrivez au moins 10 caractères.', tooLong: 'Restez en dessous de 3 000 caractères.', sendError: 'Votre message n’a pas pu être envoyé. Veuillez réessayer.',
  demoNotice: 'Ceci est une page de démonstration pour une entreprise fictive. N’indiquez aucune information personnelle ou de paiement réelle.',
  survey: { heading: "Votre avis", question: "Êtes-vous satisfait du traitement de votre réclamation ? (1 = très insatisfait, 5 = très satisfait)", comment: "Souhaitez-vous ajouter quelque chose ? (facultatif)", submit: "Envoyer", thanks: "Merci. Votre réponse nous aide à nous améliorer." },
  letters: { acknowledgement: 'Accusé de réception', holding: 'Information sur le délai', progress_update: 'Point d’étape', information_request: 'Demande d’informations', final: 'Réponse à votre réclamation', summary_resolution: 'Confirmation de la résolution', closure: 'Clôture', letter: 'Courrier' },
};

const es: PortalText = {
  pageTitle: 'Su reclamación', yourComplaint: 'Su reclamación {reference}', invalidTitle: 'Este enlace no funciona',
  invalidText: 'Puede haber caducado o haber sido sustituido. Póngase en contacto con la entidad que gestiona su reclamación y solicite un nuevo enlace.', languageLabel: 'Idioma',
  whereStands: 'Estado: {label}', done: '(hecho)', notYet: '(pendiente)',
  steps: { received: 'Recibida', investigating: 'En estudio', answered: 'Respondida' },
  status: {
    received: { label: 'Recibida', text: 'Hemos recibido su reclamación y empezaremos a estudiarla en breve.' },
    investigating: { label: 'En estudio', text: 'Estamos estudiando su reclamación.' },
    answered: { label: 'Respondida', text: 'Le hemos enviado nuestra respuesta definitiva. Si no está conforme, la carta explica qué puede hacer.' },
    closed: { label: 'Cerrada', text: 'Su reclamación está cerrada.' },
    ombudsman: { label: 'En el servicio de reclamaciones', text: 'Su reclamación se ha remitido al servicio de reclamaciones competente. Se pondrán en contacto con usted.' },
  },
  received: 'Recibida el', due: 'Le enviaremos nuestra respuesta definitiva a más tardar el', lettersHeading: 'Cartas que le hemos enviado', none: 'Ninguna por ahora.', messagesHeading: 'Mensajes que ha enviado',
  messageLabel: 'Enviar un mensaje a la persona que gestiona su reclamación', messageHelp: 'Por ejemplo, la información que le han pedido. No incluya contraseñas, números de tarjeta completos ni PIN. Hasta 5 mensajes al día.',
  messageSent: 'Mensaje enviado. La persona que gestiona su reclamación lo verá.', send: 'Enviar mensaje', sending: 'Enviando…',
  closedNote: 'Esta reclamación ya no está abierta, por lo que no puede enviar mensajes aquí.', contact: 'Escriba a', procedure: 'Cómo gestiona {firm} las reclamaciones',
  keepPrivate: 'No comparta este enlace: cualquier persona que lo tenga puede ver su reclamación.',
  tooShort: 'Escriba al menos 10 caracteres.', tooLong: 'No supere los 3.000 caracteres.', sendError: 'No se ha podido enviar su mensaje. Inténtelo de nuevo.',
  demoNotice: 'Esta es una página de demostración de una entidad ficticia. No introduzca datos personales ni de pago reales.',
  survey: { heading: "Su opinión", question: "¿Está satisfecho con la gestión de su reclamación? (1 = muy insatisfecho, 5 = muy satisfecho)", comment: "¿Quiere añadir algo? (opcional)", submit: "Enviar", thanks: "Gracias. Su respuesta nos ayuda a mejorar." },
  letters: { acknowledgement: 'Acuse de recibo', holding: 'Información sobre el retraso', progress_update: 'Información sobre el avance', information_request: 'Solicitud de información', final: 'Respuesta definitiva', summary_resolution: 'Confirmación de la resolución', closure: 'Cierre', letter: 'Carta' },
};

const pt: PortalText = {
  pageTitle: 'A sua reclamação', yourComplaint: 'A sua reclamação {reference}', invalidTitle: 'Esta ligação não funciona',
  invalidText: 'Pode ter expirado ou sido substituída. Contacte a empresa que trata a sua reclamação e peça uma nova ligação.', languageLabel: 'Idioma',
  whereStands: 'Ponto de situação: {label}', done: '(concluído)', notYet: '(ainda não)',
  steps: { received: 'Recebida', investigating: 'Em análise', answered: 'Respondida' },
  status: {
    received: { label: 'Recebida', text: 'Recebemos a sua reclamação e vamos começar a analisá-la em breve.' },
    investigating: { label: 'Em análise', text: 'Estamos a analisar a sua reclamação.' },
    answered: { label: 'Respondida', text: 'Enviámos-lhe a nossa resposta final. Se não estiver satisfeito, a carta explica o que pode fazer.' },
    closed: { label: 'Encerrada', text: 'A sua reclamação está encerrada.' },
    ombudsman: { label: 'Na entidade de resolução de litígios', text: 'A sua reclamação foi enviada à entidade de resolução alternativa de litígios, que o contactará sobre os próximos passos.' },
  },
  received: 'Recebida em', due: 'Enviaremos a nossa resposta final até', lettersHeading: 'Cartas que lhe enviámos', none: 'Nenhuma por enquanto.', messagesHeading: 'Mensagens que enviou',
  messageLabel: 'Enviar uma mensagem à pessoa que trata a sua reclamação', messageHelp: 'Por exemplo, informações que lhe pediram. Não inclua palavras-passe, números de cartão completos nem PIN. Até 5 mensagens por dia.',
  messageSent: 'Mensagem enviada. A pessoa que trata a sua reclamação vai vê-la.', send: 'Enviar mensagem', sending: 'A enviar…',
  closedNote: 'Esta reclamação já não está aberta, por isso não pode enviar mensagens aqui.', contact: 'Contacte', procedure: 'Como a {firm} trata as reclamações',
  keepPrivate: 'Mantenha esta ligação privada: quem a tiver pode ver a sua reclamação.',
  tooShort: 'Escreva pelo menos 10 caracteres.', tooLong: 'Não ultrapasse 3000 caracteres.', sendError: 'Não foi possível enviar a sua mensagem. Tente novamente.',
  demoNotice: 'Esta é uma página de demonstração de uma empresa fictícia. Não introduza dados pessoais ou de pagamento reais.',
  survey: { heading: "A sua opinião", question: "Está satisfeito com o tratamento da sua reclamação? (1 = muito insatisfeito, 5 = muito satisfeito)", comment: "Quer acrescentar alguma coisa? (opcional)", submit: "Enviar", thanks: "Obrigado. A sua resposta ajuda-nos a melhorar." },
  letters: { acknowledgement: 'Aviso de receção', holding: 'Informação sobre o atraso', progress_update: 'Ponto de situação', information_request: 'Pedido de informações', final: 'Resposta final', summary_resolution: 'Confirmação da resolução', closure: 'Encerramento', letter: 'Carta' },
};

const pl: PortalText = {
  pageTitle: 'Twoja reklamacja', yourComplaint: 'Reklamacja {reference}', invalidTitle: 'Ten link nie działa',
  invalidText: 'Mógł wygasnąć lub zostać zastąpiony. Skontaktuj się z firmą, która rozpatruje Twoją reklamację, i poproś o nowy link.', languageLabel: 'Język',
  whereStands: 'Status: {label}', done: '(zakończono)', notYet: '(jeszcze nie)',
  steps: { received: 'Przyjęta', investigating: 'W trakcie rozpatrywania', answered: 'Udzielono odpowiedzi' },
  status: {
    received: { label: 'Przyjęta', text: 'Otrzymaliśmy Twoją reklamację i wkrótce zaczniemy ją rozpatrywać.' },
    investigating: { label: 'W trakcie rozpatrywania', text: 'Rozpatrujemy Twoją reklamację.' },
    answered: { label: 'Udzielono odpowiedzi', text: 'Wysłaliśmy Ci naszą ostateczną odpowiedź. Jeśli nie jesteś z niej zadowolony, pismo wyjaśnia, co możesz zrobić dalej.' },
    closed: { label: 'Zamknięta', text: 'Twoja reklamacja została zamknięta.' },
    ombudsman: { label: 'U rzecznika', text: 'Twoja reklamacja została przekazana do rzecznika. Skontaktuje się on z Tobą w sprawie dalszych kroków.' },
  },
  received: 'Data otrzymania', due: 'Ostateczną odpowiedź wyślemy najpóźniej', lettersHeading: 'Pisma, które do Ciebie wysłaliśmy', none: 'Na razie brak.', messagesHeading: 'Wysłane przez Ciebie wiadomości',
  messageLabel: 'Wyślij wiadomość do osoby rozpatrującej Twoją reklamację', messageHelp: 'Na przykład informacje, o które Cię poproszono. Nie podawaj haseł, pełnych numerów kart ani kodów PIN. Maksymalnie 5 wiadomości dziennie.',
  messageSent: 'Wiadomość wysłana. Osoba rozpatrująca Twoją reklamację ją zobaczy.', send: 'Wyślij wiadomość', sending: 'Wysyłanie…',
  closedNote: 'Ta reklamacja nie jest już otwarta, więc nie możesz tu wysyłać wiadomości.', contact: 'Napisz na adres', procedure: 'Jak {firm} rozpatruje reklamacje',
  keepPrivate: 'Nie udostępniaj tego linku: każdy, kto go ma, może zobaczyć Twoją reklamację.',
  tooShort: 'Wpisz co najmniej 10 znaków.', tooLong: 'Maksymalnie 3000 znaków.', sendError: 'Nie udało się wysłać wiadomości. Spróbuj ponownie.',
  demoNotice: 'To strona demonstracyjna fikcyjnej firmy. Nie podawaj prawdziwych danych osobowych ani płatniczych.',
  survey: { heading: "Twoja opinia", question: "Jak bardzo jesteś zadowolony z rozpatrzenia reklamacji? (1 = bardzo niezadowolony, 5 = bardzo zadowolony)", comment: "Czy chcesz coś dodać? (opcjonalnie)", submit: "Wyślij", thanks: "Dziękujemy. Twoja odpowiedź pomaga nam się doskonalić." },
  letters: { acknowledgement: 'Potwierdzenie otrzymania', holding: 'Informacja o opóźnieniu', progress_update: 'Informacja o postępach', information_request: 'Prośba o informacje', final: 'Ostateczna odpowiedź', summary_resolution: 'Potwierdzenie rozwiązania', closure: 'Zamknięcie', letter: 'Pismo' },
};

const nl: PortalText = {
  pageTitle: 'Uw klacht', yourComplaint: 'Uw klacht {reference}', invalidTitle: 'Deze link werkt niet',
  invalidText: 'De link is misschien verlopen of vervangen. Neem contact op met het bedrijf dat uw klacht behandelt en vraag om een nieuwe link.', languageLabel: 'Taal',
  whereStands: 'Stand van zaken: {label}', done: '(klaar)', notYet: '(nog niet)',
  steps: { received: 'Ontvangen', investigating: 'In behandeling', answered: 'Beantwoord' },
  status: {
    received: { label: 'Ontvangen', text: 'Wij hebben uw klacht ontvangen en gaan deze binnenkort onderzoeken.' },
    investigating: { label: 'In behandeling', text: 'Wij onderzoeken uw klacht.' },
    answered: { label: 'Beantwoord', text: 'Wij hebben u ons definitieve antwoord gestuurd. Bent u het er niet mee eens, dan staat in de brief wat u kunt doen.' },
    closed: { label: 'Gesloten', text: 'Uw klacht is gesloten.' },
    ombudsman: { label: 'Bij de geschillencommissie', text: 'Uw klacht is doorgestuurd naar de geschillencommissie. Zij nemen contact met u op over de volgende stappen.' },
  },
  received: 'Ontvangen op', due: 'Wij sturen ons definitieve antwoord uiterlijk op', lettersHeading: 'Brieven die wij u hebben gestuurd', none: 'Nog geen.', messagesHeading: 'Berichten die u hebt gestuurd',
  messageLabel: 'Stuur een bericht aan de behandelaar van uw klacht', messageHelp: 'Bijvoorbeeld informatie waarom is gevraagd. Vermeld geen wachtwoorden, volledige kaartnummers of pincodes. Maximaal 5 berichten per dag.',
  messageSent: 'Bericht verstuurd. De behandelaar van uw klacht ziet het.', send: 'Bericht versturen', sending: 'Bezig met versturen…',
  closedNote: 'Deze klacht is niet meer open, dus u kunt hier geen berichten meer sturen.', contact: 'Mail naar', procedure: 'Hoe {firm} klachten behandelt',
  keepPrivate: 'Deel deze link niet: iedereen met de link kan uw klacht zien.',
  tooShort: 'Schrijf minstens 10 tekens.', tooLong: 'Gebruik maximaal 3.000 tekens.', sendError: 'Uw bericht kon niet worden verstuurd. Probeer het opnieuw.',
  demoNotice: 'Dit is een demopagina van een fictief bedrijf. Vul geen echte persoons- of betaalgegevens in.',
  survey: { heading: "Uw mening", question: "Hoe tevreden bent u over de behandeling van uw klacht? (1 = zeer ontevreden, 5 = zeer tevreden)", comment: "Wilt u nog iets kwijt? (optioneel)", submit: "Versturen", thanks: "Bedankt. Uw antwoord helpt ons beter te worden." },
  letters: { acknowledgement: 'Ontvangstbevestiging', holding: 'Bericht over de vertraging', progress_update: 'Voortgangsbericht', information_request: 'Verzoek om informatie', final: 'Definitief antwoord', summary_resolution: 'Bevestiging van de oplossing', closure: 'Afsluiting', letter: 'Brief' },
};

const de: PortalText = {
  pageTitle: 'Ihre Beschwerde', yourComplaint: 'Ihre Beschwerde {reference}', invalidTitle: 'Dieser Link funktioniert nicht',
  invalidText: 'Er ist möglicherweise abgelaufen oder wurde ersetzt. Bitte wenden Sie sich an das Unternehmen, das Ihre Beschwerde bearbeitet, und fordern Sie einen neuen Link an.', languageLabel: 'Sprache',
  whereStands: 'Stand: {label}', done: '(erledigt)', notYet: '(noch nicht)',
  steps: { received: 'Eingegangen', investigating: 'In Bearbeitung', answered: 'Beantwortet' },
  status: {
    received: { label: 'Eingegangen', text: 'Ihre Beschwerde ist bei uns eingegangen und wird in Kürze geprüft.' },
    investigating: { label: 'In Bearbeitung', text: 'Wir prüfen Ihre Beschwerde.' },
    answered: { label: 'Beantwortet', text: 'Wir haben Ihnen unsere abschließende Antwort geschickt. Wenn Sie damit nicht zufrieden sind, erklärt das Schreiben, welche Möglichkeiten Sie haben.' },
    closed: { label: 'Abgeschlossen', text: 'Ihre Beschwerde ist abgeschlossen.' },
    ombudsman: { label: 'Bei der Schlichtungsstelle', text: 'Ihre Beschwerde wurde an die Schlichtungsstelle weitergeleitet. Diese meldet sich wegen der nächsten Schritte bei Ihnen.' },
  },
  received: 'Eingegangen am', due: 'Unsere abschließende Antwort erhalten Sie spätestens am', lettersHeading: 'Schreiben, die wir Ihnen geschickt haben', none: 'Noch keine.', messagesHeading: 'Ihre gesendeten Nachrichten',
  messageLabel: 'Nachricht an die Person senden, die Ihre Beschwerde bearbeitet', messageHelp: 'Zum Beispiel Informationen, um die Sie gebeten wurden. Geben Sie keine Passwörter, vollständigen Kartennummern oder PINs an. Höchstens 5 Nachrichten pro Tag.',
  messageSent: 'Nachricht gesendet. Die Person, die Ihre Beschwerde bearbeitet, sieht sie.', send: 'Nachricht senden', sending: 'Wird gesendet…',
  closedNote: 'Diese Beschwerde ist nicht mehr offen, daher können Sie hier keine Nachrichten mehr senden.', contact: 'Schreiben Sie an', procedure: 'So bearbeitet {firm} Beschwerden',
  keepPrivate: 'Geben Sie diesen Link nicht weiter: Jeder, der ihn hat, kann Ihre Beschwerde sehen.',
  tooShort: 'Schreiben Sie mindestens 10 Zeichen.', tooLong: 'Höchstens 3.000 Zeichen.', sendError: 'Ihre Nachricht konnte nicht gesendet werden. Bitte versuchen Sie es erneut.',
  demoNotice: 'Dies ist eine Demoseite eines fiktiven Unternehmens. Geben Sie keine echten persönlichen Daten oder Zahlungsdaten ein.',
  survey: { heading: "Ihre Meinung", question: "Wie zufrieden sind Sie mit der Bearbeitung Ihrer Beschwerde? (1 = sehr unzufrieden, 5 = sehr zufrieden)", comment: "Möchten Sie uns noch etwas mitteilen? (optional)", submit: "Senden", thanks: "Vielen Dank. Ihre Antwort hilft uns, besser zu werden." },
  letters: { acknowledgement: 'Eingangsbestätigung', holding: 'Information zur Verzögerung', progress_update: 'Zwischenbericht', information_request: 'Bitte um Informationen', final: 'Abschließende Antwort', summary_resolution: 'Bestätigung der Lösung', closure: 'Abschluss', letter: 'Schreiben' },
};

const it: PortalText = {
  pageTitle: 'Il suo reclamo', yourComplaint: 'Il suo reclamo {reference}', invalidTitle: 'Questo link non funziona',
  invalidText: 'Potrebbe essere scaduto o essere stato sostituito. Contatti la società che gestisce il suo reclamo e chieda un nuovo link.', languageLabel: 'Lingua',
  whereStands: 'Stato: {label}', done: '(fatto)', notYet: '(non ancora)',
  steps: { received: 'Ricevuto', investigating: 'In esame', answered: 'Risposto' },
  status: {
    received: { label: 'Ricevuto', text: 'Abbiamo ricevuto il suo reclamo e inizieremo a esaminarlo a breve.' },
    investigating: { label: 'In esame', text: 'Stiamo esaminando il suo reclamo.' },
    answered: { label: 'Risposto', text: 'Le abbiamo inviato la nostra risposta definitiva. Se non è soddisfatto, la lettera spiega cosa può fare.' },
    closed: { label: 'Chiuso', text: 'Il suo reclamo è chiuso.' },
    ombudsman: { label: 'Presso l’organismo di risoluzione', text: 'Il suo reclamo è stato trasmesso all’organismo di risoluzione delle controversie, che la contatterà per i prossimi passi.' },
  },
  received: 'Ricevuto il', due: 'Le invieremo la risposta definitiva entro il', lettersHeading: 'Lettere che le abbiamo inviato', none: 'Nessuna per ora.', messagesHeading: 'Messaggi che ha inviato',
  messageLabel: 'Invii un messaggio alla persona che gestisce il suo reclamo', messageHelp: 'Ad esempio, le informazioni che le sono state chieste. Non inserisca password, numeri di carta completi o PIN. Massimo 5 messaggi al giorno.',
  messageSent: 'Messaggio inviato. La persona che gestisce il suo reclamo lo vedrà.', send: 'Invia messaggio', sending: 'Invio in corso…',
  closedNote: 'Questo reclamo non è più aperto, quindi non può inviare messaggi qui.', contact: 'Scriva a', procedure: 'Come {firm} gestisce i reclami',
  keepPrivate: 'Non condivida questo link: chiunque lo abbia può vedere il suo reclamo.',
  tooShort: 'Scriva almeno 10 caratteri.', tooLong: 'Non superi i 3.000 caratteri.', sendError: 'Non è stato possibile inviare il messaggio. Riprovi.',
  demoNotice: 'Questa è una pagina dimostrativa di una società fittizia. Non inserisca dati personali o di pagamento reali.',
  survey: { heading: "La sua opinione", question: "Quanto è soddisfatto della gestione del suo reclamo? (1 = per niente, 5 = molto soddisfatto)", comment: "Vuole aggiungere qualcosa? (facoltativo)", submit: "Invia", thanks: "Grazie. La sua risposta ci aiuta a migliorare." },
  letters: { acknowledgement: 'Conferma di ricezione', holding: 'Informazioni sul ritardo', progress_update: 'Aggiornamento', information_request: 'Richiesta di informazioni', final: 'Risposta definitiva', summary_resolution: 'Conferma della soluzione', closure: 'Chiusura', letter: 'Lettera' },
};

const lt: PortalText = {
  pageTitle: 'Jūsų skundas', yourComplaint: 'Jūsų skundas {reference}', invalidTitle: 'Ši nuoroda neveikia',
  invalidText: 'Jos galiojimas galėjo baigtis arba ji buvo pakeista. Susisiekite su įmone, nagrinėjančia jūsų skundą, ir paprašykite naujos nuorodos.', languageLabel: 'Kalba',
  whereStands: 'Būsena: {label}', done: '(atlikta)', notYet: '(dar ne)',
  steps: { received: 'Gautas', investigating: 'Nagrinėjamas', answered: 'Atsakyta' },
  status: {
    received: { label: 'Gautas', text: 'Gavome jūsų skundą ir netrukus pradėsime jį nagrinėti.' },
    investigating: { label: 'Nagrinėjamas', text: 'Nagrinėjame jūsų skundą.' },
    answered: { label: 'Atsakyta', text: 'Išsiuntėme jums galutinį atsakymą. Jei jis jūsų netenkina, laiške paaiškinta, ką galite daryti toliau.' },
    closed: { label: 'Užbaigtas', text: 'Jūsų skundas užbaigtas.' },
    ombudsman: { label: 'Perduotas ginčų sprendimo institucijai', text: 'Jūsų skundas perduotas ginčų sprendimo institucijai. Ji susisieks su jumis dėl tolesnių veiksmų.' },
  },
  received: 'Gautas', due: 'Galutinį atsakymą išsiųsime ne vėliau kaip', lettersHeading: 'Jums išsiųsti laiškai', none: 'Kol kas nėra.', messagesHeading: 'Jūsų išsiųstos žinutės',
  messageLabel: 'Parašykite žinutę jūsų skundą nagrinėjančiam asmeniui', messageHelp: 'Pavyzdžiui, informaciją, kurios jūsų paprašė. Nenurodykite slaptažodžių, pilnų kortelės numerių ar PIN kodų. Ne daugiau kaip 5 žinutės per dieną.',
  messageSent: 'Žinutė išsiųsta. Jūsų skundą nagrinėjantis asmuo ją pamatys.', send: 'Siųsti žinutę', sending: 'Siunčiama…',
  closedNote: 'Šis skundas nebėra atviras, todėl čia nebegalite siųsti žinučių.', contact: 'Rašykite', procedure: 'Kaip {firm} nagrinėja skundus',
  keepPrivate: 'Niekam neperduokite šios nuorodos: kiekvienas, turintis ją, gali matyti jūsų skundą.',
  tooShort: 'Parašykite bent 10 simbolių.', tooLong: 'Ne daugiau kaip 3 000 simbolių.', sendError: 'Žinutės išsiųsti nepavyko. Bandykite dar kartą.',
  demoNotice: 'Tai išgalvotos įmonės demonstracinis puslapis. Neįveskite tikrų asmens ar mokėjimo duomenų.',
  survey: { heading: "Jūsų nuomonė", question: "Ar esate patenkinti, kaip išnagrinėjome jūsų skundą? (1 = labai nepatenkintas, 5 = labai patenkintas)", comment: "Ar norėtumėte ką nors pridurti? (neprivaloma)", submit: "Siųsti", thanks: "Ačiū. Jūsų atsakymas padeda mums tobulėti." },
  letters: { acknowledgement: 'Gavimo patvirtinimas', holding: 'Informacija apie vėlavimą', progress_update: 'Eigos informacija', information_request: 'Informacijos prašymas', final: 'Galutinis atsakymas', summary_resolution: 'Sprendimo patvirtinimas', closure: 'Užbaigimas', letter: 'Laiškas' },
};

const sv: PortalText = {
  pageTitle: 'Ditt klagomål', yourComplaint: 'Ditt klagomål {reference}', invalidTitle: 'Länken fungerar inte',
  invalidText: 'Den kan ha gått ut eller ersatts. Kontakta företaget som handlägger ditt klagomål och be om en ny länk.', languageLabel: 'Språk',
  whereStands: 'Status: {label}', done: '(klart)', notYet: '(inte än)',
  steps: { received: 'Mottaget', investigating: 'Under utredning', answered: 'Besvarat' },
  status: {
    received: { label: 'Mottaget', text: 'Vi har tagit emot ditt klagomål och börjar snart utreda det.' },
    investigating: { label: 'Under utredning', text: 'Vi utreder ditt klagomål.' },
    answered: { label: 'Besvarat', text: 'Vi har skickat vårt slutliga svar till dig. Om du inte är nöjd förklarar brevet vad du kan göra.' },
    closed: { label: 'Avslutat', text: 'Ditt klagomål är avslutat.' },
    ombudsman: { label: 'Hos tvistlösningsorganet', text: 'Ditt klagomål har skickats till tvistlösningsorganet. De kontaktar dig om nästa steg.' },
  },
  received: 'Mottaget', due: 'Vi skickar vårt slutliga svar senast', lettersHeading: 'Brev vi har skickat till dig', none: 'Inga ännu.', messagesHeading: 'Meddelanden du har skickat',
  messageLabel: 'Skicka ett meddelande till den som handlägger ditt klagomål', messageHelp: 'Till exempel information som du har ombetts lämna. Skriv inte lösenord, fullständiga kortnummer eller pinkoder. Högst 5 meddelanden per dag.',
  messageSent: 'Meddelandet har skickats. Den som handlägger ditt klagomål kommer att se det.', send: 'Skicka meddelande', sending: 'Skickar…',
  closedNote: 'Klagomålet är inte längre öppet, så du kan inte skicka meddelanden här.', contact: 'Skriv till', procedure: 'Så hanterar {firm} klagomål',
  keepPrivate: 'Dela inte länken: alla som har den kan se ditt klagomål.',
  tooShort: 'Skriv minst 10 tecken.', tooLong: 'Högst 3 000 tecken.', sendError: 'Meddelandet kunde inte skickas. Försök igen.',
  demoNotice: 'Det här är en demosida för ett påhittat företag. Ange inga riktiga person- eller betalningsuppgifter.',
  survey: { heading: "Ditt omdöme", question: "Hur nöjd är du med hur vi hanterade ditt klagomål? (1 = mycket missnöjd, 5 = mycket nöjd)", comment: "Vill du lägga till något? (valfritt)", submit: "Skicka", thanks: "Tack. Ditt svar hjälper oss att bli bättre." },
  letters: { acknowledgement: 'Mottagningsbekräftelse', holding: 'Information om förseningen', progress_update: 'Lägesrapport', information_request: 'Begäran om uppgifter', final: 'Slutligt svar', summary_resolution: 'Bekräftelse av lösningen', closure: 'Avslut', letter: 'Brev' },
};

const da: PortalText = {
  pageTitle: 'Din klage', yourComplaint: 'Din klage {reference}', invalidTitle: 'Linket virker ikke',
  invalidText: 'Det kan være udløbet eller erstattet. Kontakt den virksomhed, der behandler din klage, og bed om et nyt link.', languageLabel: 'Sprog',
  whereStands: 'Status: {label}', done: '(færdig)', notYet: '(ikke endnu)',
  steps: { received: 'Modtaget', investigating: 'Under behandling', answered: 'Besvaret' },
  status: {
    received: { label: 'Modtaget', text: 'Vi har modtaget din klage og begynder snart at undersøge den.' },
    investigating: { label: 'Under behandling', text: 'Vi undersøger din klage.' },
    answered: { label: 'Besvaret', text: 'Vi har sendt dig vores endelige svar. Hvis du ikke er tilfreds, forklarer brevet, hvad du kan gøre.' },
    closed: { label: 'Afsluttet', text: 'Din klage er afsluttet.' },
    ombudsman: { label: 'Hos klagenævnet', text: 'Din klage er sendt videre til klagenævnet. De kontakter dig om de næste skridt.' },
  },
  received: 'Modtaget', due: 'Vi sender vores endelige svar senest', lettersHeading: 'Breve, vi har sendt dig', none: 'Ingen endnu.', messagesHeading: 'Beskeder, du har sendt',
  messageLabel: 'Send en besked til den, der behandler din klage', messageHelp: 'For eksempel oplysninger, du er blevet bedt om. Skriv ikke adgangskoder, fulde kortnumre eller pinkoder. Højst 5 beskeder om dagen.',
  messageSent: 'Beskeden er sendt. Den, der behandler din klage, vil se den.', send: 'Send besked', sending: 'Sender…',
  closedNote: 'Klagen er ikke længere åben, så du kan ikke sende beskeder her.', contact: 'Skriv til', procedure: 'Sådan behandler {firm} klager',
  keepPrivate: 'Del ikke dette link: alle med linket kan se din klage.',
  tooShort: 'Skriv mindst 10 tegn.', tooLong: 'Højst 3.000 tegn.', sendError: 'Beskeden kunne ikke sendes. Prøv igen.',
  demoNotice: 'Dette er en demoside for en fiktiv virksomhed. Indtast ikke rigtige person- eller betalingsoplysninger.',
  survey: { heading: "Din mening", question: "Hvor tilfreds er du med vores behandling af din klage? (1 = meget utilfreds, 5 = meget tilfreds)", comment: "Vil du tilføje noget? (valgfrit)", submit: "Send", thanks: "Tak. Dit svar hjælper os med at blive bedre." },
  letters: { acknowledgement: 'Kvittering for modtagelse', holding: 'Besked om forsinkelse', progress_update: 'Statusopdatering', information_request: 'Anmodning om oplysninger', final: 'Endeligt svar', summary_resolution: 'Bekræftelse af løsningen', closure: 'Afslutning', letter: 'Brev' },
};

const cs: PortalText = {
  pageTitle: 'Vaše stížnost', yourComplaint: 'Vaše stížnost {reference}', invalidTitle: 'Tento odkaz nefunguje',
  invalidText: 'Mohla vypršet jeho platnost nebo byl nahrazen. Obraťte se na společnost, která vaši stížnost vyřizuje, a požádejte o nový odkaz.', languageLabel: 'Jazyk',
  whereStands: 'Stav: {label}', done: '(hotovo)', notYet: '(zatím ne)',
  steps: { received: 'Přijata', investigating: 'V šetření', answered: 'Zodpovězena' },
  status: {
    received: { label: 'Přijata', text: 'Vaši stížnost jsme přijali a brzy ji začneme prošetřovat.' },
    investigating: { label: 'V šetření', text: 'Vaši stížnost prošetřujeme.' },
    answered: { label: 'Zodpovězena', text: 'Poslali jsme vám naši konečnou odpověď. Pokud s ní nejste spokojeni, dopis vysvětluje, co můžete dělat dál.' },
    closed: { label: 'Uzavřena', text: 'Vaše stížnost je uzavřena.' },
    ombudsman: { label: 'U subjektu pro řešení sporů', text: 'Vaše stížnost byla předána subjektu pro mimosoudní řešení sporů. Ozve se vám ohledně dalšího postupu.' },
  },
  received: 'Přijata dne', due: 'Konečnou odpověď vám zašleme nejpozději do', lettersHeading: 'Dopisy, které jsme vám poslali', none: 'Zatím žádné.', messagesHeading: 'Zprávy, které jste poslali',
  messageLabel: 'Pošlete zprávu osobě, která vaši stížnost vyřizuje', messageHelp: 'Například informace, o které vás požádali. Neuvádějte hesla, celá čísla karet ani PIN. Nejvýše 5 zpráv denně.',
  messageSent: 'Zpráva odeslána. Osoba, která vaši stížnost vyřizuje, ji uvidí.', send: 'Odeslat zprávu', sending: 'Odesílání…',
  closedNote: 'Tato stížnost už není otevřená, proto zde nemůžete posílat zprávy.', contact: 'Napište na', procedure: 'Jak {firm} vyřizuje stížnosti',
  keepPrivate: 'Tento odkaz nikomu nedávejte: kdokoli, kdo ho má, může vaši stížnost vidět.',
  tooShort: 'Napište alespoň 10 znaků.', tooLong: 'Nejvýše 3 000 znaků.', sendError: 'Zprávu se nepodařilo odeslat. Zkuste to znovu.',
  demoNotice: 'Toto je ukázková stránka fiktivní společnosti. Nezadávejte skutečné osobní ani platební údaje.',
  survey: { heading: "Váš názor", question: "Jak jste spokojeni s vyřízením stížnosti? (1 = velmi nespokojen, 5 = velmi spokojen)", comment: "Chcete něco dodat? (nepovinné)", submit: "Odeslat", thanks: "Děkujeme. Vaše odpověď nám pomáhá zlepšovat se." },
  letters: { acknowledgement: 'Potvrzení přijetí', holding: 'Informace o zpoždění', progress_update: 'Informace o průběhu', information_request: 'Žádost o informace', final: 'Konečná odpověď', summary_resolution: 'Potvrzení vyřešení', closure: 'Uzavření', letter: 'Dopis' },
};

const ro: PortalText = {
  pageTitle: 'Reclamația dumneavoastră', yourComplaint: 'Reclamația dumneavoastră {reference}', invalidTitle: 'Acest link nu funcționează',
  invalidText: 'Este posibil să fi expirat sau să fi fost înlocuit. Contactați compania care vă soluționează reclamația și cereți un link nou.', languageLabel: 'Limba',
  whereStands: 'Stadiu: {label}', done: '(finalizat)', notYet: '(încă nu)',
  steps: { received: 'Primită', investigating: 'În analiză', answered: 'Răspuns trimis' },
  status: {
    received: { label: 'Primită', text: 'Am primit reclamația dumneavoastră și vom începe în curând să o analizăm.' },
    investigating: { label: 'În analiză', text: 'Analizăm reclamația dumneavoastră.' },
    answered: { label: 'Răspuns trimis', text: 'V-am trimis răspunsul nostru final. Dacă nu sunteți mulțumit, scrisoarea explică ce puteți face în continuare.' },
    closed: { label: 'Închisă', text: 'Reclamația dumneavoastră este închisă.' },
    ombudsman: { label: 'La entitatea de soluționare a litigiilor', text: 'Reclamația dumneavoastră a fost transmisă entității de soluționare alternativă a litigiilor, care vă va contacta pentru pașii următori.' },
  },
  received: 'Primită la', due: 'Vă vom trimite răspunsul final cel târziu la', lettersHeading: 'Scrisori pe care vi le-am trimis', none: 'Niciuna deocamdată.', messagesHeading: 'Mesaje trimise de dumneavoastră',
  messageLabel: 'Trimiteți un mesaj persoanei care vă soluționează reclamația', messageHelp: 'De exemplu, informațiile care vi s-au cerut. Nu includeți parole, numere complete de card sau coduri PIN. Cel mult 5 mesaje pe zi.',
  messageSent: 'Mesaj trimis. Persoana care vă soluționează reclamația îl va vedea.', send: 'Trimiteți mesajul', sending: 'Se trimite…',
  closedNote: 'Această reclamație nu mai este deschisă, așa că nu mai puteți trimite mesaje aici.', contact: 'Scrieți la', procedure: 'Cum soluționează {firm} reclamațiile',
  keepPrivate: 'Nu distribuiți acest link: oricine îl are poate vedea reclamația dumneavoastră.',
  tooShort: 'Scrieți cel puțin 10 caractere.', tooLong: 'Cel mult 3.000 de caractere.', sendError: 'Mesajul nu a putut fi trimis. Încercați din nou.',
  demoNotice: 'Aceasta este o pagină demonstrativă a unei companii fictive. Nu introduceți date personale sau de plată reale.',
  survey: { heading: "Părerea dumneavoastră", question: "Cât de mulțumit sunteți de modul în care am tratat reclamația? (1 = foarte nemulțumit, 5 = foarte mulțumit)", comment: "Doriți să adăugați ceva? (opțional)", submit: "Trimite", thanks: "Vă mulțumim. Răspunsul dumneavoastră ne ajută să ne îmbunătățim." },
  letters: { acknowledgement: 'Confirmare de primire', holding: 'Informare privind întârzierea', progress_update: 'Informare privind stadiul', information_request: 'Solicitare de informații', final: 'Răspuns final', summary_resolution: 'Confirmarea soluționării', closure: 'Închidere', letter: 'Scrisoare' },
};

const ga: PortalText = {
  pageTitle: 'Do ghearán', yourComplaint: 'Do ghearán {reference}', invalidTitle: 'Níl an nasc seo ag obair',
  invalidText: 'B’fhéidir go bhfuil sé imithe in éag nó gur cuireadh nasc eile ina áit. Déan teagmháil leis an ngnólacht atá ag plé le do ghearán agus iarr nasc nua.', languageLabel: 'Teanga',
  whereStands: 'Stádas: {label}', done: '(déanta)', notYet: '(níl fós)',
  steps: { received: 'Faighte', investigating: 'Á fhiosrú', answered: 'Freagartha' },
  status: {
    received: { label: 'Faighte', text: 'Tá do ghearán faighte againn agus tosóimid á fhiosrú go luath.' },
    investigating: { label: 'Á fhiosrú', text: 'Táimid ag fiosrú do ghearáin.' },
    answered: { label: 'Freagartha', text: 'Chuireamar ár bhfreagra deiridh chugat. Mura bhfuil tú sásta leis, míníonn an litir cad is féidir leat a dhéanamh.' },
    closed: { label: 'Dúnta', text: 'Tá do ghearán dúnta.' },
    ombudsman: { label: 'Leis an Ombudsman', text: 'Seoladh do ghearán chuig an Ombudsman. Déanfaidh siad teagmháil leat faoi na chéad chéimeanna eile.' },
  },
  received: 'Faighte', due: 'Seolfaimid ár bhfreagra deiridh chugat faoi', lettersHeading: 'Litreacha a sheolamar chugat', none: 'Níl aon cheann fós.', messagesHeading: 'Teachtaireachtaí a sheol tú',
  messageLabel: 'Seol teachtaireacht chuig an duine atá ag plé le do ghearán', messageHelp: 'Mar shampla, faisnéis a iarradh ort. Ná cuir pasfhocail, uimhreacha iomlána cárta ná UAP isteach. Suas le 5 theachtaireacht in aghaidh an lae.',
  messageSent: 'Seoladh an teachtaireacht. Feicfidh an duine atá ag plé le do ghearán í.', send: 'Seol teachtaireacht', sending: 'Á seoladh…',
  closedNote: 'Níl an gearán seo oscailte a thuilleadh, mar sin ní féidir leat teachtaireachtaí a sheoladh anseo.', contact: 'Scríobh chuig', procedure: 'Conas a phléann {firm} le gearáin',
  keepPrivate: 'Coinnigh an nasc seo príobháideach: is féidir le duine ar bith a bhfuil sé aige do ghearán a fheiceáil.',
  tooShort: 'Scríobh 10 gcarachtar ar a laghad.', tooLong: '3,000 carachtar ar a mhéad.', sendError: 'Níorbh fhéidir do theachtaireacht a sheoladh. Bain triail eile as.',
  demoNotice: 'Is leathanach taispeána é seo do ghnólacht fhicseanúil. Ná cuir isteach fíorshonraí pearsanta ná íocaíochta.',
  survey: { heading: "Do thuairim", question: "Cé chomh sásta is atá tú leis an gcaoi ar láimhseálamar do ghearán? (1 = an-mhíshásta, 5 = an-sásta)", comment: "Ar mhaith leat aon rud a lua? (roghnach)", submit: "Seol", thanks: "Go raibh maith agat. Cabhraíonn do fhreagra linn feabhas a chur ar ár seirbhís." },
  letters: { acknowledgement: 'Admháil', holding: 'Nuashonrú faoin moill', progress_update: 'Nuashonrú ar dhul chun cinn', information_request: 'Iarratas ar fhaisnéis', final: 'Freagra deiridh', summary_resolution: 'Dearbhú réitigh', closure: 'Dúnadh', letter: 'Litir' },
};

export const PORTAL_TEXT: Record<PublicFormLanguage, PortalText> = { en, fr, es, pt, pl, nl, de, it, lt, sv, da, cs, ro, ga };

const isLang = (v: unknown): v is PublicFormLanguage => typeof v === 'string' && (PUBLIC_FORM_LANGUAGES as readonly string[]).includes(v);
/** ?lang= first, then the complaint's correspondence language, then English. */
export function portalLanguage(urlLanguage: unknown, complaintLanguage: unknown): PublicFormLanguage {
  if (isLang(urlLanguage)) return urlLanguage;
  if (isLang(complaintLanguage)) return complaintLanguage;
  return 'en';
}
export const fill = (s: string, values: Record<string, string>) => s.replace(/\{(\w+)\}/g, (m, k: string) => values[k] ?? m);
/** Letter label for the customer: the three final-response kinds read the same. */
export function portalLetterName(t: PortalText, kind: string) {
  if (kind.startsWith('final_')) return t.letters.final;
  return (t.letters as Record<string, string>)[kind] ?? t.letters.letter;
}
/** A date in the customer's language, e.g. "3 décembre 2026". Always in UTC, so the server render and the browser agree (no hydration mismatch). */
export function portalDate(value: string, language: PublicFormLanguage) {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const d = new Date(dateOnly ? `${value}T12:00:00Z` : value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(language === 'en' ? 'en-GB' : language === 'ga' ? 'ga-IE' : language, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
