
const express = require("express");
const crypto = require("crypto");
require("dotenv").config();

const app = express();

const PORT = process.env.PORT || 3000;
const VERIFY_TOKEN = process.env.INSTAGRAM_VERIFY_TOKEN;
const APP_SECRET = process.env.INSTAGRAM_APP_SECRET;
const INSTAGRAM_ACCESS_TOKEN = process.env.INSTAGRAM_ACCESS_TOKEN;
const META_GRAPH_API_VERSION = process.env.META_GRAPH_API_VERSION;
const META_GRAPH_API_BASE_URL = (
    process.env.META_GRAPH_API_BASE_URL || "https://graph.facebook.com"
).replace(/\/$/, "");
const AI_PROVIDER = (process.env.AI_PROVIDER || "openrouter").trim().toLowerCase();
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
const OPENROUTER_MODEL = process.env.OPENROUTER_MODEL || "openrouter/free";
const AUTO_REPLY_TEXT = "Thanks for your message! We’ll get back to you soon.";

/*
const AI_PROVIDER = (process.env.AI_PROVIDER || "openai").trim().toLowerCase();
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-4o-mini";
const OLLAMA_URL = (process.env.OLLAMA_URL || "http://localhost:11434").replace(/\/$/, "");
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "llama3.2";
const AI_SYSTEM_PROMPT =
    "You are a helpful assistant replying to an Instagram direct message. " +
    "Be friendly, concise, and conversational. Use only information you know; " +
    "if you do not know something, ask a brief clarifying question. Keep the reply under 1000 characters.";
*/

// Keep the original request body for signature validation.
app.use(
    express.raw({
        type: "application/json",
        limit: "1mb"
    })
);

// Health check
app.get("/", (req, res) => {
    res.status(200).json({
        status: "running",
        service: "Instagram Webhook Server"
    });
});

// 1. Instagram webhook verification
app.get("/webhook/instagram", (req, res) => {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];

    if (mode === "subscribe" && token === VERIFY_TOKEN) {
        console.log("Instagram webhook verified successfully.");

        return res.status(200).send(challenge);
    }

    console.log("Webhook verification failed.");

    return res.sendStatus(403);
});

// 2. Receive Instagram webhook events
app.post("/webhook/instagram", (req, res) => {
    const signature = req.headers["x-hub-signature-256"];

    // Validate Meta's webhook signature
    if (!signature || !APP_SECRET) {
        return res.sendStatus(401);
    }

    const expectedSignature =
        "sha256=" +
        crypto
            .createHmac("sha256", APP_SECRET)
            .update(req.body)
            .digest("hex");

    const signatureBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expectedSignature);

    if (
        signatureBuffer.length !== expectedBuffer.length ||
        !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)
    ) {
        console.log("Invalid webhook signature.");
        return res.sendStatus(401);
    }

    let payload;

    try {
        payload = JSON.parse(req.body.toString("utf8"));
    } catch (error) {
        return res.status(400).send("Invalid JSON");
    }

    // Acknowledge receipt
    res.sendStatus(200);

    console.log("\nInstagram Webhook Received");

    // Process events asynchronously
    processInstagramWebhook(payload).catch(error => {
        console.error("Webhook processing error:", error);
    });
});

// 3. Process Instagram events
async function processInstagramWebhook(payload) {
    if (payload.object !== "instagram") {
        console.log("Ignoring unsupported webhook object.");
        return;
    }

    for (const entry of payload.entry || []) {

        console.log("Instagram Account ID:", entry.id);

        // Process messaging events
        for (const message of entry.messaging || []) {
            const incomingMessage = message.message;
            const messageText =
                typeof incomingMessage?.text === "string" ? incomingMessage.text.trim() : "";
            const imageAttachments = Array.isArray(incomingMessage?.attachments)
                ? incomingMessage.attachments.filter(attachment => attachment?.type === "image")
                : [];
            const imageUrls = imageAttachments
                .map(attachment => attachment?.payload?.url)
                .filter(url => typeof url === "string" && /^https:\/\//i.test(url));

            if (
                incomingMessage &&
                !incomingMessage.is_echo &&
                message.sender?.id &&
                message.sender.id !== entry.id &&
                (messageText || imageAttachments.length > 0)
            ) {
                console.log("New Instagram Message:");

                console.log({
                    senderId: message.sender?.id,
                    recipientId: message.recipient?.id,
                    timestamp: message.timestamp
                });

                if (!messageText && imageUrls.length === 0) {
                    console.error("Cannot reply: image attachment has no usable HTTPS URL.");
                    continue;
                }

                if (imageUrls.length < imageAttachments.length) {
                    console.warn("Some Instagram image attachments had no usable HTTPS URL.");
                }

                try {
                    const reply = await generateReply(messageText, imageUrls);
                    await sendInstagramReply(entry.id, message.sender.id, reply);
                    console.log("Instagram DM reply sent.");
                } catch (error) {
                    console.error(`Could not reply to Instagram sender ${message.sender.id}:`, error);
                }
            }
        }

        // Process comments, mentions, etc.
        for (const change of entry.changes || []) {
            console.log("Instagram Change:", {
                field: change.field,
                value: change.value
            });
        }
    }
}

async function generateReply(messageText, imageUrls = []) {
    switch (AI_PROVIDER) {
        case "openrouter":
            return generateOpenRouterReply(messageText, imageUrls);
        case "static":
            return AUTO_REPLY_TEXT;
        default:
            throw new Error(`Unsupported AI_PROVIDER "${AI_PROVIDER}". Use "openrouter" or "static".`);
    }
}

async function generateOpenRouterReply(messageText, imageUrls) {
    if (!OPENROUTER_API_KEY) {
        throw new Error("OPENROUTER_API_KEY is not configured.");
    }

    const userContent = imageUrls.length
        ? [
              {
                  type: "text",
                  text: messageText || "Please describe the attached image(s)."
              },
              ...imageUrls.map(url => ({
                  type: "image_url",
                  image_url: { url }
              }))
          ]
        : messageText;

    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
            Authorization: `Bearer ${OPENROUTER_API_KEY}`,
            "Content-Type": "application/json",
            "X-Title": "Instagram DM Auto-Reply"
        },
        signal: AbortSignal.timeout(60000),
        body: JSON.stringify({
            model: OPENROUTER_MODEL,
            messages: [
                {
                    role: "system",
                    content:
                        "You are a helpful assistant replying to an Instagram direct message. " +
                        "Answer the sender's question directly and accurately. Be friendly and concise. " +
                        "When images are attached, describe only what is visible and answer questions " +
                        "about the image without guessing hidden details. " +
                        "If you do not know the answer, say so and ask a brief clarifying question. " +
                        "Keep your reply under 1000 characters."
                },
                { role: "user", content: userContent }
            ]
        })
    });

    if (!response.ok) {
        throw new Error(`OpenRouter request failed (${response.status}): ${await response.text()}`);
    }

    const result = await response.json();
    const reply = result.choices?.[0]?.message?.content;

    if (typeof reply !== "string" || !reply.trim()) {
        throw new Error("OpenRouter returned an empty reply.");
    }

    return Array.from(reply.trim()).slice(0, 1000).join("");
}

/*
async function generateReply(messageText) {
    let reply;

    switch (AI_PROVIDER) {
        case "openai":
            reply = await generateOpenAIReply(messageText);
            break;
        case "ollama":
            reply = await generateOllamaReply(messageText);
            break;
        default:
            throw new Error(`Unsupported AI_PROVIDER "${AI_PROVIDER}". Use "openai" or "ollama".`);
    }

    if (!reply) {
        throw new Error(`${AI_PROVIDER} returned an empty reply.`);
    }

    return Array.from(reply).slice(0, 1000).join("");
}

async function generateOpenAIReply(messageText) {
    if (!OPENAI_API_KEY) {
        throw new Error("OPENAI_API_KEY is not configured.");
    }

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
            Authorization: `Bearer ${OPENAI_API_KEY}`,
            "Content-Type": "application/json"
        },
        signal: AbortSignal.timeout(60000),
        body: JSON.stringify({
            model: OPENAI_MODEL,
            messages: [
                { role: "system", content: AI_SYSTEM_PROMPT },
                { role: "user", content: messageText }
            ]
        })
    });

    if (!response.ok) {
        throw new Error(`OpenAI API request failed (${response.status}): ${await response.text()}`);
    }

    const result = await response.json();
    const reply = result.choices?.[0]?.message?.content;

    if (typeof reply !== "string" || !reply.trim()) {
        throw new Error("OpenAI API returned an empty reply.");
    }

    return reply.trim();
}

async function generateOllamaReply(messageText) {
    const response = await fetch(`${OLLAMA_URL}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(60000),
        body: JSON.stringify({
            model: OLLAMA_MODEL,
            stream: false,
            messages: [
                { role: "system", content: AI_SYSTEM_PROMPT },
                { role: "user", content: messageText }
            ]
        })
    });

    if (!response.ok) {
        throw new Error(`Ollama request failed (${response.status}): ${await response.text()}`);
    }

    const result = await response.json();
    const reply = result.message?.content;

    if (typeof reply !== "string" || !reply.trim()) {
        throw new Error("Ollama returned an empty reply.");
    }

    return reply.trim();
}
*/

async function sendInstagramReply(accountId, recipientId, text) {
    if (!INSTAGRAM_ACCESS_TOKEN) {
        throw new Error("INSTAGRAM_ACCESS_TOKEN is not configured.");
    }

    if (!META_GRAPH_API_VERSION || !/^v\d+\.\d+$/.test(META_GRAPH_API_VERSION)) {
        throw new Error("Set META_GRAPH_API_VERSION to a currently supported Meta Graph API version.");
    }

    const response = await fetch(
        `${META_GRAPH_API_BASE_URL}/${META_GRAPH_API_VERSION}/${encodeURIComponent(accountId)}/messages`,
        {
            method: "POST",
            headers: {
                Authorization: `Bearer ${INSTAGRAM_ACCESS_TOKEN}`,
                "Content-Type": "application/json"
            },
            signal: AbortSignal.timeout(30000),
            body: JSON.stringify({
                recipient: { id: recipientId },
                message: { text }
            })
        }
    );

    if (!response.ok) {
        const errorDetails = await response.text();
        throw new Error(`Instagram message request failed (${response.status}): ${errorDetails}`);
    }
}

app.listen(PORT, () => {
    console.log(`Instagram Webhook Server running on port ${PORT}`);
    console.log(`Webhook URL: http://localhost:${PORT}/webhook/instagram`);
});
