import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  srcDir: ".",
  manifest: {
    name: "Facebook Publisher",
    description:
      "Control panel for the local Facebook Publisher backend. Does not store Google or Meta tokens.",
    version: "0.1.0",
    permissions: ["storage", "tabs"],
    host_permissions: ["http://127.0.0.1/*", "http://localhost/*"],
  },
});