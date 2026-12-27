import { Tafel } from './seiten/Tafel';
import { lazy, Suspense } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { Start } from './seiten/Start';
import { Linien } from './seiten/Linien';
import { Gesamt } from './seiten/Gesamt';
import { Impressum } from './seiten/Impressum';
import { Lizenzen } from './seiten/Lizenzen';
import { TabelleSeite } from './seiten/TabelleSeite';
import { Fehlergrenze } from './komponenten/Fehlergrenze';
import { Hinweis } from './komponenten/Hinweis';
import { Kopf } from './komponenten/Kopf';
import { Reiseplan } from './komponenten/Reiseplan';
import { useScrollMerker } from './scrollmerker';

// Eigener Chunk: Fahrgäste laden die Verwaltung nicht mit.
const AdminBereich = lazy(() => import('./admin/AdminBereich'));
// Eigener Chunk: Die Kartenbibliothek ist größer als der ganze Rest.
const Karte = lazy(() => import('./seiten/Karte'));
// Eigener Chunk: Wer nur Fahrpläne liest, lädt den Editor nicht mit.
const EigeneBereich = lazy(() => import('./eigene/EigeneBereich'));
// Eigener Chunk: Das Handbuch liest nur, wer Tabellen bearbeitet.
const Handbuch = lazy(() => import('./handbuch/Handbuch'));

export function App() {
  useScrollMerker();
  const { pathname } = useLocation();
  return (
    <>
    <Reiseplan />
    <Fehlergrenze ort={pathname}>
    <Routes>
      <Route path="/" element={<Start />} />
      <Route path="/v/:verkehrsmittel" element={<Linien />} />
      <Route path="/u/:unternehmen" element={<Linien />} />
      <Route path="/s/:system" element={<Linien />} />
      <Route path="/gesamt" element={<Gesamt />} />
      <Route path="/l/:land" element={<Start />} />
      <Route path="/l/:land/v/:verkehrsmittel" element={<Linien />} />
      <Route path="/l/:land/u/:unternehmen" element={<Linien />} />
      <Route path="/l/:land/s/:system" element={<Linien />} />
      <Route path="/l/:land/gesamt" element={<Gesamt />} />
      <Route path="/tabelle/:vorlageId" element={<TabelleSeite />} />
      <Route path="/tafel" element={<Tafel />} />
      <Route path="/lizenzen" element={<Lizenzen />} />
      <Route path="/impressum" element={<Impressum />} />
      <Route
        path="/karte"
        element={
          <Suspense fallback={null}>
            <Karte />
          </Suspense>
        }
      />
      <Route
        path="/admin/*"
        element={
          <Suspense fallback={null}>
            <AdminBereich />
          </Suspense>
        }
      />
      <Route
        path="/eigene/*"
        element={
          <Suspense fallback={null}>
            <EigeneBereich />
          </Suspense>
        }
      />
      <Route
        path="/handbuch"
        element={
          <Suspense fallback={null}>
            <Handbuch />
          </Suspense>
        }
      />
      <Route
        path="*"
        element={
          <>
            <Kopf />
            <Hinweis titel="Diese Seite gibt es nicht." zurStartseite />
          </>
        }
      />
    </Routes>
    </Fehlergrenze>
    </>
  );
}
