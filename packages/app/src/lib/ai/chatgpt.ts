import {
  createOpenAIOAuthRequest,
  createOpenAIOAuthTransport,
  exchangeOpenAIOAuthCode,
  parseJwtClaims,
  refreshOpenAIOAuthTokens,
  type OpenAIOAuthTokenResponse,
} from "@openai-oauth/core";
import { chatgptCredentials, type ChatgptCredentials } from "@/lib/storage";

/**
 * The Codex CLI's local callback. OpenAI only accepts this redirect for its
 * client ID. The extension watches its sign-in tab navigate there and reads the
 * code from the address bar; the desktop app listens on the port itself.
 */
export const CALLBACK = "http://localhost:1455/auth/callback";
/** Refresh this long before expiry so a request never starts on a dying token. */
const REFRESH_EARLY_MS = 5 * 60_000;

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

/**
 * Opens OpenAI's login at `authorizationUrl` and resolves with the full
 * callback URL once the browser is sent to CALLBACK. Each platform catches it
 * its own way (a tab it watches, a port it listens on).
 */
export type CatchRedirect = (authorizationUrl: string) => Promise<string>;

/** Signs in through `catchRedirect`, then trades the code for tokens and stores them. */
export async function signIn(catchRedirect: CatchRedirect): Promise<ChatgptCredentials> {
  const req = await createOpenAIOAuthRequest({ redirectUri: CALLBACK });
  const redirect = await catchRedirect(req.authorizationUrl);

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

const EXPIRED = "Your ChatGPT sign-in expired. Sign in again.";
/** The Web Lock every window and worker of this app takes around a refresh. */
const LOCK = "pebble-chatgpt-refresh";

const expiring = (c: ChatgptCredentials) => c.expiresAt !== undefined && c.expiresAt - Date.now() < REFRESH_EARLY_MS;

/**
 * Runs `job` while no other window or worker of this app refreshes. OpenAI
 * rotates refresh tokens, so two refreshes with one token fail (and reuse can
 * revoke the sign-in). Every page of the extension shares one origin, and the
 * desktop windows share one webview environment, so a Web Lock spans them all.
 */
function exclusive<T>(job: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request(LOCK, job) : job();
}

/** One refresh at a time in this context too; callers meanwhile share it. */
let refreshing: Promise<ChatgptCredentials> | null = null;

/** Current credentials, refreshed first when close to expiry (or when `force`d after a 401). */
export async function freshCredentials(force = false): Promise<ChatgptCredentials> {
  const current = await chatgptCredentials.getValue();
  if (!current) throw new NotSignedInError();
  if (!force && !expiring(current)) return current;
  refreshing ??= exclusive(() => refresh(current, force)).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function refresh(seen: ChatgptCredentials, force: boolean): Promise<ChatgptCredentials> {
  // Another window may have refreshed while this one waited for the lock: use its tokens.
  const stored = await chatgptCredentials.getValue();
  if (!stored) throw new NotSignedInError();
  if (stored.refreshToken !== seen.refreshToken || stored.accessToken !== seen.accessToken) return stored;
  if (!force && !expiring(stored)) return stored;
  if (!stored.refreshToken) throw new NotSignedInError(EXPIRED);

  let status: number | undefined;
  let tokens: OpenAIOAuthTokenResponse;
  try {
    tokens = await refreshOpenAIOAuthTokens({
      refreshToken: stored.refreshToken,
      fetch: async (input, init) => {
        const response = await fetch(input, init);
        status = response.status;
        return response;
      },
    });
  } catch {
    const now = await chatgptCredentials.getValue();
    if (!now) throw new NotSignedInError();
    // Rotated meanwhile by something that didn't take the lock: its tokens stand.
    if (now.refreshToken !== stored.refreshToken) return now;
    // OpenAI turned the refresh token down: the sign-in is over.
    if (status === 400 || status === 401 || status === 403) throw new NotSignedInError(EXPIRED);
    // Offline, or OpenAI having trouble: the sign-in stands. A token that hasn't run out yet still works.
    if (!force && (now.expiresAt === undefined || now.expiresAt > Date.now())) return now;
    throw new Error("Couldn't reach ChatGPT to renew your sign-in. Check your connection and try again.");
  }

  // Signed out, or into another account, while this was in flight: don't bring the old account back.
  const now = await chatgptCredentials.getValue();
  if (now?.refreshToken !== stored.refreshToken) {
    if (!now) throw new NotSignedInError();
    return now;
  }
  const next = toCredentials(tokens, stored);
  await chatgptCredentials.setValue(next);
  return next;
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
