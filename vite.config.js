import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import { defineConfig } from "vite";

// https://vite.dev/config/
export default defineConfig({
    plugins: [react(), babel({ presets: [reactCompilerPreset()] })],
    build: {
        rollupOptions: {
            output: {
                manualChunks: (id) => {
                    if (id.includes("node_modules")) {
                        if (id.includes("react-router-dom") || id.includes("react-dom") || id.includes("\\react\\") || id.includes("/react/")) {
                            return "react-vendor";
                        }
                        if (id.includes("axios")) {
                            return "axios-vendor";
                        }
                        if (id.includes("bootstrap")) {
                            return "bootstrap-vendor";
                        }
                    }
                },
            },
        },
    },
});
