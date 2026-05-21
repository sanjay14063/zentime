import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;

          if (id.includes('react-dom') || id.includes('/react/')) return 'react-core';
          if (id.includes('firebase')) return 'firebase';
          if (id.includes('framer-motion')) return 'motion';
          if (id.includes('@dnd-kit')) return 'dnd-kit';
          if (id.includes('@fullcalendar')) return 'calendar';
          if (id.includes('date-fns')) return 'date-fns';
          if (id.includes('react-icons')) return 'icons';
          return 'vendor';
        },
      },
    },
  },
})
