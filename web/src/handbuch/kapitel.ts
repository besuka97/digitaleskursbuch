/** Kapitel des Handbuchs: Anker auf der Seite `/handbuch`. Der Editor verlinkt darauf, die Seite setzt sie. */
export const KAPITEL = {
  'erste-schritte': 'Erste Schritte',
  'eigene-tabellen': 'Liste „Eigene Tabellen“',
  aufbau: 'Aufbau des Editors',
  kopfleiste: 'Kopfleiste',
  kopf: 'Kopf',
  schalter: 'Schalter für die ganze Tabelle',
  linien: 'Linien',
  signets: 'Signets',
  zeilen: 'Abschnitte und Zeilen',
  bedienungsgruppen: 'Bedienungsgruppen',
  anschluesse: 'Anschlüsse',
  grenzen: 'Grenzen',
  verwaltung: 'Für die Verwaltung',
} as const;

export type Kapitel = keyof typeof KAPITEL;

export const handbuchPfad = (kapitel?: Kapitel): string => (kapitel ? `/handbuch#${kapitel}` : '/handbuch');
