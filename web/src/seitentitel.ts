import { useEffect } from 'react';

export function useSeitentitel(titel: string | null): void {
  useEffect(() => {
    document.title = titel ? `${titel} – Kursbuch` : 'Kursbuch';
  }, [titel]);
}
