import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useParams, useSearchParams } from 'react-router';
import type { AdminSitzung } from '@kursbuch/shared';
import { ApiFehler } from '../api';
import { Hinweis } from '../komponenten/Hinweis';
import { useSeitentitel } from '../seitentitel';
import { beiAbmeldung, ladeSitzung, meldeAb } from './adminApi';
import { Anmeldung } from './Anmeldung';
import { Daten } from './Daten';
import { Import } from './Import';
import { Vorlagen } from './Vorlagen';
import { Zustand } from './Zustand';
import { adminAblage } from '../editor/adminAblage';
import stil from './Admin.module.css';

// Eigener Chunk: Den Editor lädt nur, wer eine Vorlage bearbeitet.
const Editor = lazy(() => import('../editor/Editor'));

/** Editor für eine Vorlage des Servers; ohne Kennung eine neue, auf Wunsch als Kopie (`?von=`). */
function VorlageBearbeiten() {
  const { id } = useParams();
  const [parameter] = useSearchParams();
  return (
    <Suspense fallback={null}>
      {/* Der Schlüssel sorgt für einen frischen Editor, wenn die Vorlage wechselt. */}
      <Editor key={id ?? 'neu'} ablage={adminAblage} id={id ?? null} von={parameter.get('von')} />
    </Suspense>
  );
}

/** Punkte der Kopfleiste; spätere Seiten der Verwaltung kommen hier und in die Unterrouten. */
const NAVIGATION = [
  { pfad: '/admin', text: 'Zustand' },
  { pfad: '/admin/vorlagen', text: 'Vorlagen' },
  { pfad: '/admin/import', text: 'Import' },
  { pfad: '/admin/daten', text: 'Daten' },
];

function useNichtIndizieren(): void {
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.append(meta);
    return () => meta.remove();
  }, []);
}

function Kopfleiste({ children }: { children?: ReactNode }) {
  return (
    <header className={stil.kopf}>
      <div className={stil.kopfInnen}>
        <span className={stil.marke}>Verwaltung</span>
        <Link to="/" className={stil.oeffentlich}>
          Zur öffentlichen Startseite
        </Link>
        {children}
      </div>
    </header>
  );
}

export default function AdminBereich() {
  useSeitentitel('Verwaltung');
  useNichtIndizieren();
  const [sitzung, setSitzung] = useState<AdminSitzung | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);

  useEffect(() => beiAbmeldung(() => setSitzung({ eingerichtet: true, angemeldet: false })), []);

  useEffect(() => {
    ladeSitzung()
      .then(setSitzung)
      .catch((f: ApiFehler) => setFehler(f.meldung));
  }, []);

  async function abmelden() {
    setFehler(null);
    try {
      await meldeAb();
      setSitzung({ eingerichtet: true, angemeldet: false });
    } catch (f) {
      // 401 ist schon abgemeldet; darum kümmert sich beiAbmeldung.
      if ((f as ApiFehler).status !== 401) setFehler((f as ApiFehler).meldung);
    }
  }

  if (!sitzung) {
    return (
      <>
        <Kopfleiste />
        {fehler && <Hinweis titel={fehler} />}
      </>
    );
  }

  if (!sitzung.eingerichtet) {
    return (
      <>
        <Kopfleiste />
        <Hinweis titel="Die Verwaltung ist nicht eingerichtet.">
          <p>
            <code>ADMIN_PASSWORT</code> setzen (mindestens 12 Zeichen) und den Server neu starten.
          </p>
        </Hinweis>
      </>
    );
  }

  // Die Anmeldung erscheint an Ort und Stelle: Die Adresse bleibt, danach steht dieselbe Seite da.
  if (!sitzung.angemeldet) {
    return (
      <>
        <Kopfleiste />
        <Anmeldung
          onAngemeldet={() => {
            setFehler(null);
            setSitzung({ eingerichtet: true, angemeldet: true });
          }}
        />
      </>
    );
  }

  return (
    <>
      <Kopfleiste>
        <nav className={stil.navigation}>
          <ul>
            {NAVIGATION.map((punkt) => (
              <li key={punkt.pfad}>
                <NavLink to={punkt.pfad} end>
                  {punkt.text}
                </NavLink>
              </li>
            ))}
          </ul>
          <button type="button" onClick={abmelden}>
            Abmelden
          </button>
        </nav>
      </Kopfleiste>
      <main className={stil.inhalt}>
        {fehler && (
          <p className={stil.fehler} role="alert">
            {fehler}
          </p>
        )}
        <Routes>
          <Route index element={<Zustand />} />
          <Route path="vorlagen" element={<Vorlagen />} />
          <Route path="import" element={<Import />} />
          <Route path="daten" element={<Daten />} />
          <Route path="vorlagen/neu" element={<VorlageBearbeiten />} />
          <Route path="vorlagen/:id/bearbeiten" element={<VorlageBearbeiten />} />
          <Route path="anmeldung" element={<Navigate to="/admin" replace />} />
          <Route path="*" element={<Hinweis titel="Diese Seite gibt es nicht." />} />
        </Routes>
      </main>
    </>
  );
}
