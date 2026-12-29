import { defineConfig } from "vite";
import tailwind from "@tailwindcss/vite";
export default defineConfig({
  plugins: [tailwind()],
  server: {
    proxy: {
      "/api/search": {
        target: "http://127.0.0.1:5186",
        changeOrigin: true,
        headers: { origin: "http://127.0.0.1:5186" },
      },
    },
  },
});
