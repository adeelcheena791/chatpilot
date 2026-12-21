/** The second address of the app. Some networks block workers.dev, so the same app is also served from pages.dev.
 *  Everything under /api goes to the one real server, including the live connection, so both addresses share all accounts. */
export const onRequest = ({ request, env }) => env.CHATPILOT.fetch(request);
