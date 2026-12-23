import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Ohne die Kurzform: Sie schriebe `Host` um, und der Server hielte die Anmeldung für eine fremde Seite.
  server: { proxy: { '/api': { target: 'http://localhost:3000' } } },
});
