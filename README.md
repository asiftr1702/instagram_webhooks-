# Instagram Webhook Auto-Replies

This server can generate replies to incoming Instagram text DMs using either
the OpenAI API or a locally running Ollama model, then send them through the
Instagram Messaging API.

## Setup

1. Install Node.js 18.17 or newer.
2. Copy `.env.example` to `.env` and set the webhook verify token, Meta app
   secret, Instagram access token, and a currently supported Meta Graph API
   version (for example, replace the placeholder with `vXX.0`). The example
   uses `https://graph.facebook.com`; if your app uses Instagram Login, set
   `META_GRAPH_API_BASE_URL=https://graph.instagram.com`.
3. Choose an AI provider by setting `AI_PROVIDER`:
   - `openai`: set `OPENAI_API_KEY` and optionally `OPENAI_MODEL`. API use is
     billed separately from a ChatGPT subscription.
   - `ollama`: install Ollama, run `ollama pull llama3.2`, keep Ollama running,
     then set `OLLAMA_MODEL` if you want a different installed model. This
     option does not require an OpenAI API key.
4. Configure your Meta app's Instagram Messaging API and subscribe its webhook
   to message events. The Instagram account must meet Meta's messaging
   requirements, and the access token must have the messaging permission
   required by the login method you configured.
5. Start the server:

   ```sh
   npm start
   ```

Incoming text DMs are sent to the selected provider and the generated response
is sent back to the sender. Echoes, non-text events, and messages from the
Instagram account itself are ignored. AI or Instagram API errors are written to
the server log.
