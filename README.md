# Instagram Webhook Auto-Replies

This server replies to incoming Instagram text and image DMs using Google AI
Studio's Gemini API, then sends the answer through the Instagram Messaging API.
OpenRouter is available as an alternative provider.

## Setup

1. Install Node.js 18.17 or newer.
2. Copy `.env.example` to `.env` and set the webhook verify token, Meta app
   secret, Instagram access token, and a currently supported Meta Graph API
   version (for example, replace the placeholder with `vXX.0`). The example
   uses `https://graph.facebook.com`; if your app uses Instagram Login, set
   `META_GRAPH_API_BASE_URL=https://graph.instagram.com`.
3. Create a Google AI Studio API key and set `GOOGLE_AI_STUDIO_API_KEY` in
   `.env` for local runs or in Render's Environment settings. Set
   `AI_PROVIDER=google_ai_studio`; the default model is `gemini-3.8-flash` and
   can be changed with `GOOGLE_AI_STUDIO_MODEL`. You can use
   `AI_PROVIDER=openrouter` with its corresponding API key and model as an
   alternative, or `AI_PROVIDER=static` for a fixed reply. API access and
   usage limits depend on Google's current plan and availability.
4. Image replies include a Myntra search URL in the message and a clickable
   **Shop on Myntra** button, based on product keywords inferred from the image.
   The URL is sent as plain text (Instagram may linkify it automatically); the
   button remains the reliable clickable option. It is not a guaranteed exact
   product match and does not require Myntra API credentials.
5. Configure your Meta app's Instagram Messaging API and subscribe its webhook
   to message events. The Instagram account must meet Meta's messaging
   requirements, and the access token must have the messaging permission
   required by the login method you configured.
6. Start the server:

   ```sh
   npm start
   ```

Incoming text and image DMs are sent to the selected reply provider. With
Google AI Studio selected, Instagram images are downloaded from Meta's CDN and
sent to Gemini as inline image data. Transient upstream failures are retried
once; if analysis still fails, the sender receives a brief retry message.
Echoes, unsupported attachments, and messages from the Instagram account
itself are ignored.
