// Einstellungen für die Veröffentlichung.
//
// Google (Anmelden mit Google + Sicherung in Google Drive): Hier die OAuth-Client-ID
// (Typ „Webanwendung“) aus der Google Cloud Console eintragen, z. B.
// '1234567890-abc123.apps.googleusercontent.com'. Anleitung: README.md → „Google-Konto“.
// Alternativ kann die ID in der App unter Einstellungen → Google-Konto eingetragen werden.
export const GOOGLE_CLIENT_ID = '';

// Nur für den OneNote-Import (Microsoft): „Anwendungs-ID (Client-ID)“ einer eigenen
// App-Registrierung (Azure-Portal, Plattform „Single-Page-Anwendung“). Optional.
export const ONEDRIVE_CLIENT_ID = '';

// Anmeldecode: wird gebraucht, um ein neues Konto zu erstellen (zentral für alle).
export const REGISTER_CODE = '1111';

// Angaben für Impressum und Datenschutzerklärung (Einstellungen → Rechtliches).
// Vor einer öffentlichen Veröffentlichung ausfüllen (§ 5 DDG, Art. 13 DSGVO)!
export const LEGAL = {
  name: '',        // Vor- und Nachname bzw. Firma
  street: '',      // Straße und Hausnummer
  city: '',        // PLZ und Ort
  email: '',       // E-Mail-Adresse für Kontakt und Datenschutzanfragen
  phone: '',       // optional
};

// Freunde & Status (optional): Firebase Realtime Database (kostenloser Spark-Tarif reicht).
// Anleitung: README.md → „Freunde einrichten“. Leer = Funktion ausgeblendet.
export const FIREBASE = {
  apiKey: '',      // Web-API-Schlüssel des Firebase-Projekts
  dbUrl: '',       // z. B. 'https://fingernote-xxxx-default-rtdb.europe-west1.firebasedatabase.app'
};
