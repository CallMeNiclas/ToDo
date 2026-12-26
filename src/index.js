import { OAuthProvider, AuthorizationError, CimdFetchError } from '@cloudflare/workers-oauth-provider';
import { handleApi } from './api.js';
import { handleAuth, getSession, devLogin } from './auth.js';
import { handleMcp } from './mcp.js';
import { handleLocationHook, runDueNotifications, deliver, log } from './notify.js';
import { habitCron } from './habits.js';
import { healthCron, bedCron } from './health.js';
import { maybeAnnounceWrapped } from './stats.js';
import { focusCron } from './focus.js';
import { handleNativeAuth, handleNativeApi, nativeDevice, nativeRefreshWidgets, liveTaskCron, widgetCron, badgeSync } from './native.js';
import { page, esc, requestEnv } from './util.js';

const SCOPES = ['tasks'];

// /authorize: the owner (signed in with Google) approves Claude's access.
async function authorize(request, env) {
  const oauth = env.OAUTH_PROVIDER;
  const session = await getSession(request, env);
  if (!session) {
    const u = new URL(request.url);
    return Response.redirect(`${u.origin}/auth/login?next=${encodeURIComponent(u.pathname + u.search)}`, 302);
  }
  try {
    if (request.method === 'GET') {
      const req = await oauth.parseAuthRequest(request);
      const details = await oauth.describeConsent(req);
      const consent = await oauth.beginConsent(req);
      return page('Zugriff erlauben', `
<h1>${esc(details.clientName)} Zugriff auf deine To-Dos geben?</h1>
<p>${details.clientDomain ? `Herausgeber: <strong>${esc(details.clientDomain)}</strong>.` : 'Diese App hat sich selbst registriert, ihr Name ist nicht geprüft.'}
Der Zugang wird an <strong>${esc(details.redirectHost)}</strong> gesendet.</p>
${details.redirectIsLoopback ? '<p class="warn">Der Zugang geht an ein Programm auf deinem Computer. Nur fortfahren, wenn du das gerade selbst gestartet hast.</p>' : ''}
<p>Erlaubt: Aufgaben, Projekte und Orte lesen und ändern, Kalendertermine lesen.</p>
<form method="post"><input type="hidden" name="handle" value="${esc(consent.handle)}">
<div class="row"><button name="decision" value="deny">Ablehnen</button><button class="primary" name="decision" value="approve">Erlauben</button></div></form>`, { headers: consent.headers });
    }
    if (request.method === 'POST') {
      const form = await request.formData();
      const handle = String(form.get('handle'));
      if (form.get('decision') !== 'approve') {
        const denied = await oauth.denyConsent(request, handle);
        return new Response(null, { status: 302, headers: denied.headers });
      }
      const approved = await oauth.approveConsent(request, handle, { scope: SCOPES });
      const { redirectTo } = await oauth.completeAuthorization({
        request: approved.request,
        userId: session.email,
        metadata: {},
        scope: approved.request.scope,
        props: { email: session.email },
      });
      approved.headers.set('Location', redirectTo);
      return new Response(null, { status: 302, headers: approved.headers });
    }
    return new Response('Method Not Allowed', { status: 405 });
  } catch (error) {
    if (error instanceof AuthorizationError && error.redirectTo) return Response.redirect(error.redirectTo, 302);
    if (error instanceof AuthorizationError || error instanceof CimdFetchError) {
      const message = error instanceof AuthorizationError ? error.description : 'Diese App konnte nicht verifiziert werden.';
      return page('Fehler', `<h1>Autorisierung fehlgeschlagen</h1><p>${esc(message)}</p>`, { status: 400 });
    }
    throw error;
  }
}

const defaultHandler = {
  async fetch(request, env, ctx) {
    try {
      return await handleDefault(request, requestEnv(env, ctx));
    } catch (e) {
      console.error(e);
      const msg = String(e?.message || e);
      const hint = /no such table/i.test(msg)
        ? 'Die Datenbank ist noch nicht eingerichtet (Migration fehlt).'
        : /invalid_client|unauthorized_client/i.test(msg)
          ? 'Client-ID oder Clientschlüssel stimmen nicht. Bitte in Cloudflare prüfen.'
          : '';
      if (new URL(request.url).pathname.startsWith('/api/')) return Response.json({ error: msg }, { status: 500 });
      return page('Fehler', `<h1>Da ist etwas schiefgelaufen</h1>${hint ? `<p><b>${esc(hint)}</b></p>` : ''}<p>Technische Meldung:</p><pre>${esc(msg)}</pre><a class="b primary" href="/">Erneut versuchen</a>`, { status: 500 });
    }
  },
};

async function handleDefault(request, env) {
  const url = new URL(request.url);
  const p = url.pathname;
  if (p === '/authorize') return authorize(request, env);
  if (p === '/auth/dev') return (await devLogin(request, env)) || new Response('Not found', { status: 404 });
  if (p.startsWith('/auth/native/')) return handleNativeAuth(request, env);
  if (p.startsWith('/auth/')) return handleAuth(request, env);
  if (p.startsWith('/hooks/location')) return handleLocationHook(request, env);
  if (!p.startsWith('/api/')) return env.ASSETS.fetch(request);
  // CSRF: mutating API calls must come from our own origin
  const origin = request.headers.get('Origin');
  if (request.method !== 'GET' && origin && origin !== url.origin) return Response.json({ error: 'bad origin' }, { status: 403 });
  if (p.startsWith('/api/native/')) return handleNativeApi(request, env);
  // the iOS app (widgets, Live Activity buttons, notification actions) uses its device token
  const authed = request.headers.has('Authorization') ? await nativeDevice(request, env) : await getSession(request, env);
  if (!authed) return Response.json({ error: 'unauthorized' }, { status: 401 });
  return handleApi(request, env);
}

const mcpHandler = {
  async fetch(request, env, ctx) {
    if (ctx.props?.email !== env.OWNER_EMAIL.toLowerCase()) return new Response('Forbidden', { status: 403 });
    return handleMcp(request, requestEnv(env, ctx));
  },
};

const providers = new Map();
function provider(origin) {
  if (!providers.has(origin)) {
    providers.set(origin, new OAuthProvider({
      apiRoute: '/mcp',
      apiHandler: mcpHandler,
      defaultHandler,
      authorizeEndpoint: '/authorize',
      tokenEndpoint: '/oauth/token',
      clientRegistrationEndpoint: '/oauth/register',
      scopesSupported: SCOPES,
      requiredScopes: SCOPES,
      clientIdMetadataDocumentEnabled: true,
      resourceMetadata: { resource: origin + '/mcp', authorization_servers: [origin] },
    }));
  }
  return providers.get(origin);
}

export default {
  fetch(request, env, ctx) {
    return provider(new URL(request.url).origin).fetch(request, env, ctx);
  },
  scheduled(controller, bindings, ctx) {
    const env = requestEnv(bindings, ctx);
    const jobs = {
      reminders: runDueNotifications(env), wrapped: maybeAnnounceWrapped(env, deliver, log), 'live task': liveTaskCron(env), badge: badgeSync(env), widgets: widgetCron(env),
      habits: habitCron(env, deliver, log), health: healthCron(env, (e) => nativeRefreshWidgets(e, { health: 1 })), bed: bedCron(env, deliver, log), focus: focusCron(env, deliver),
    };
    for (const [name, job] of Object.entries(jobs)) ctx.waitUntil(job.catch((e) => console.error(name, e)));
  },
};
