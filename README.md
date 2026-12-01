# Instagram Webhook Auto-Replies

This server generates replies to incoming Instagram text DMs using the OpenAI
API, then sends them through the Instagram Messaging API. OpenAI API usage
requires an API key and is billed separately from a ChatGPT subscription; check
your OpenAI API account for current pricing and any available credits.

## Setup

1. Install Node.js 18.17 or newer.
2. Create an OpenAI API key and set up billing or available API credits in your
   OpenAI API account. A ChatGPT Plus subscription does not include API usage.
3. Copy `.env.example` to `.env` and set the OpenAI API key, webhook verify
   token, Meta app secret, Instagram access token, and a currently supported
   Meta Graph API version (for example, replace the placeholder with `vXX.0`).
   The example uses `https://graph.facebook.com`; if your app uses Instagram
   Login, set `META_GRAPH_API_BASE_URL=https://graph.instagram.com`.
4. Configure your Meta app's Instagram Messaging API and subscribe its webhook
   to message events. The Instagram account must meet Meta's messaging
   requirements, and the access token must have the messaging permission
   required by the login method you configured.
5. Start the server:

   ```sh
   npm start
   ```

Incoming text DMs are sent to the OpenAI API and the generated response is sent
back to the sender. Echoes, non-text events, and messages from the Instagram
account itself are ignored. AI or Instagram API errors are written to the server
log.
