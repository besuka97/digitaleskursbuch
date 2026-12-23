import { useEffect } from 'react';

export function useSeitentitel(titel: string | null): void {
  useEffect(() => {
    document.title = titel ? `${titel} – Digitales Kursbuch` : 'Digitales Kursbuch';
  }, [titel]);
}
