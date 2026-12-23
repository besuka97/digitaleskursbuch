import { useRef, useState, type FormEvent } from 'react';
import type { ApiFehler } from '../api';
import { meldeAn } from './adminApi';
import stil from './Admin.module.css';

export function Anmeldung({ onAngemeldet }: { onAngemeldet: () => void }) {
  const [passwort, setPasswort] = useState('');
  const [meldung, setMeldung] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const feld = useRef<HTMLInputElement>(null);

  async function absenden(ereignis: FormEvent) {
    ereignis.preventDefault();
    setLaeuft(true);
    setMeldung(null);
    try {
      await meldeAn(passwort);
      onAngemeldet();
    } catch (f) {
      setMeldung((f as ApiFehler).meldung);
      setLaeuft(false);
      feld.current?.select();
    }
  }

  return (
    <main className={stil.inhalt}>
      <form className={stil.anmeldung} onSubmit={absenden}>
        <label htmlFor="admin-passwort">Passwort</label>
        <input
          id="admin-passwort"
          ref={feld}
          type="password"
          autoComplete="current-password"
          autoFocus
          required
          value={passwort}
          onChange={(e) => setPasswort(e.target.value)}
        />
        {meldung && (
          <p className={stil.fehler} role="alert">
            {meldung}
          </p>
        )}
        <button type="submit" className={stil.knopf} disabled={laeuft}>
          Anmelden
        </button>
      </form>
    </main>
  );
}
