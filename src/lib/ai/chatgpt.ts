import {
  createOpenAIOAuthRequest,
  createOpenAIOAuthTransport,
  exchangeOpenAIOAuthCode,
  parseJwtClaims,
  refreshOpenAIOAuthTokens,
  type OpenAIOAuthTokenResponse,
} from "@openai-oauth/core";
import { browser } from "#imports";
import { chatgptCredentials, type ChatgptCredentials } from "@/lib/storage";

/**
 * The Codex CLI's local callback. OpenAI only accepts this redirect for its
 * client ID; nothing listens there, so we watch the sign-in tab navigate to
 * it and read the code from the address bar.
 */
const CALLBACK = "http://localhost:1455/auth/callback";
/** Refresh this long before expiry so a request never starts on a dying token. */
const REFRESH_EARLY_MS = 5 * 60_000;
const SIGN_IN_TIMEOUT_MS = 10 * 60_000;

function toCredentials(tokens: OpenAIOAuthTokenResponse, previous?: ChatgptCredentials): ChatgptCredentials {
  const accountId = tokens.accountId ?? previous?.accountId;
  if (!accountId) throw new Error("ChatGPT did not return an account. Sign in again.");
  const claims = parseJwtClaims(tokens.idToken ?? previous?.idToken);
  return {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken ?? previous?.refreshToken,
    idToken: tokens.idToken ?? previous?.idToken,
    accountId,
    expiresAt: tokens.expiresIn ? Date.now() + tokens.expiresIn * 1000 : undefined,
    email: typeof claims?.email === "string" ? claims.email : previous?.email,
  };
}

/** Opens OpenAI's login in a tab and resolves once the redirect is caught. */
export async function signIn(): Promise<ChatgptCredentials> {
  const req = await createOpenAIOAuthRequest({ redirectUri: CALLBACK });
  const opener = await browser.tabs.query({ active: true, currentWindow: true });
  const tab = await browser.tabs.create({ url: req.authorizationUrl });

  const redirect = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Sign-in took too long. Try again."));
    }, SIGN_IN_TIMEOUT_MS);
    const onUpdated = (tabId: number, change: { url?: string }) => {
      if (tabId !== tab.id || !change.url?.startsWith(CALLBACK)) return;
      cleanup();
      resolve(change.url);
    };
    const onRemoved = (tabId: number) => {
      if (tabId !== tab.id) return;
      cleanup();
      reject(new Error("The sign-in tab was closed before signing in finished."));
    };
    const cleanup = () => {
      clearTimeout(timer);
      browser.tabs.onUpdated.removeListener(onUpdated);
      browser.tabs.onRemoved.removeListener(onRemoved);
    };
    browser.tabs.onUpdated.addListener(onUpdated);
    browser.tabs.onRemoved.addListener(onRemoved);
  });

  if (tab.id !== undefined) void browser.tabs.remove(tab.id).catch(() => {});
  const back = opener[0];
  if (back?.id !== undefined) void browser.tabs.update(back.id, { active: true }).catch(() => {});

  const url = new URL(redirect);
  const error = url.searchParams.get("error_description") ?? url.searchParams.get("error");
  if (error) throw new Error(error);
  if (url.searchParams.get("state") !== req.state) {
    throw new Error("That sign-in did not match. Start again.");
  }
  const code = url.searchParams.get("code");
  if (!code) throw new Error("OpenAI did not return a sign-in code.");

  const tokens = await exchangeOpenAIOAuthCode({
    code,
    codeVerifier: req.codeVerifier,
    redirectUri: CALLBACK,
  });
  const credentials = toCredentials(tokens);
  await chatgptCredentials.setValue(credentials);
  return credentials;
}

let refreshing: Promise<ChatgptCredentials> | null = null;

/** Current credentials, refreshed first when close to expiry (or when `force`d after a 401). */
export async function freshCredentials(force = false): Promise<ChatgptCredentials> {
  const current = await chatgptCredentials.getValue();
  if (!current) throw new NotSignedInError();
  const expiring = current.expiresAt !== undefined && current.expiresAt - Date.now() < REFRESH_EARLY_MS;
  if (!force && !expiring) return current;
  if (!current.refreshToken) throw new NotSignedInError("Your ChatGPT sign-in expired. Sign in again.");
  // One refresh at a time: OpenAI rotates refresh tokens, so a second would fail.
  refreshing ??= refreshOpenAIOAuthTokens({ refreshToken: current.refreshToken })
    .then(
      async (tokens) => {
        // Signed out, or into another account, while this was in flight: don't
        // bring the old account back.
        const now = await chatgptCredentials.getValue();
        if (now?.refreshToken !== current.refreshToken) {
          if (!now) throw new NotSignedInError();
          return now;
        }
        const next = toCredentials(tokens, current);
        await chatgptCredentials.setValue(next);
        return next;
      },
      () => {
        throw new NotSignedInError("Your ChatGPT sign-in expired. Sign in again.");
      },
    )
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

export class NotSignedInError extends Error {
  constructor(message = "Sign in with ChatGPT in settings.") {
    super(message);
    this.name = "NotSignedInError";
  }
}

/** A Codex transport that always uses fresh credentials. */
export function chatgptTransport() {
  return createOpenAIOAuthTransport({
    auth: async () => {
      const c = await freshCredentials();
      return {
        accessToken: c.accessToken,
        accountId: c.accountId,
        refreshToken: c.refreshToken,
        idToken: c.idToken,
      };
    },
  });
}
