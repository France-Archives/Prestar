import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";

// Local HTTPS when Client/.cert has a certificate: Xendit only accepts https return links,
// and it accepts https://localhost. Without the files the dev site stays on http.
const cert = fileURLToPath(new URL("./.cert/localhost.pem", import.meta.url));
const key = fileURLToPath(new URL("./.cert/localhost-key.pem", import.meta.url));
const https = existsSync(cert) && existsSync(key) ? { cert: readFileSync(cert), key: readFileSync(key) } : undefined;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    https,
    proxy: {
      "/api": {
        target: "http://localhost:3000",
        changeOrigin: true,
      },
    },
  },
});