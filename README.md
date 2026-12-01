# Instagram Webhook Auto-Replies

This server sends an automatic fixed reply to incoming Instagram text DMs
through the Instagram Messaging API. AI reply code for OpenAI and Ollama is
retained but commented out in `src/server.js`.

## Setup

1. Install Node.js 18.17 or newer.
2. Copy `.env.example` to `.env` and set the webhook verify token, Meta app
   secret, Instagram access token, and a currently supported Meta Graph API
   version (for example, replace the placeholder with `vXX.0`). The example
   uses `https://graph.facebook.com`; if your app uses Instagram Login, set
   `META_GRAPH_API_BASE_URL=https://graph.instagram.com`.
3. Configure your Meta app's Instagram Messaging API and subscribe its webhook
   to message events. The Instagram account must meet Meta's messaging
   requirements, and the access token must have the messaging permission
   required by the login method you configured.
4. Start the server:

   ```sh
   npm start
   ```

Incoming text DMs receive the fixed reply configured by `AUTO_REPLY_TEXT` in
`src/server.js`. Echoes, non-text events, and messages from the Instagram
account itself are ignored. Instagram API errors are written to the server log.
