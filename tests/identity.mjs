import { registerHooks } from "node:module";

// Only the direct route tests replace Clerk. Browser tests use a real dev session.
export const identity = {
  user: null,
  signIn(id = "user_sample", username = "sample", externalId = null) {
    this.user = { id, username, externalId };
  },
  signOut() {
    this.user = null;
  },
};
export const authHooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== "@clerk/nextjs/server") return next(specifier, context);
    const source =
      'import {identity} from "' +
      import.meta.url +
      '";' +
      "export const auth = async () => ({userId:identity.user?.id ?? null});" +
      "export const currentUser = async () => identity.user;";
    return {
      url: "data:text/javascript," + encodeURIComponent(source),
      shortCircuit: true,
    };
  },
});
