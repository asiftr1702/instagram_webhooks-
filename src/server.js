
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
const AI_PROVIDER = (process.env.AI_PROVIDER || "google_ai_studio").trim().toLowerCase();
const GOOGLE_AI_STUDIO_API_KEY = process.env.GOOGLE_AI_STUDIO_API_KEY;
const GOOGLE_AI_STUDIO_MODEL = process.env.GOOGLE_AI_STUDIO_MODEL || "gemini-3.8-flash";
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
const OPENROUTER_MODEL = process.env.OPENROUTER_MODEL || "openrouter/free";
const AUTO_REPLY_TEXT = "Thanks for your message! We’ll get back to you soon.";
const IMAGE_ERROR_REPLY =
    "Sorry, I couldn't analyze that image right now. Please try sending it again in a little while.";
const REPLY_ERROR_TEXT = "Sorry, I couldn't generate a reply just now. Please try again shortly.";
const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_HOSTS = ["cdninstagram.com", "fbcdn.net", "fbsbx.com", "instagram.com"];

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
                    try {
                        await sendInstagramReply(entry.id, message.sender.id, IMAGE_ERROR_REPLY);
                    } catch (error) {
                        console.error(`Could not send fallback reply to Instagram sender ${message.sender.id}:`, error);
                    }
                    continue;
                }

                if (imageUrls.length < imageAttachments.length) {
                    console.warn("Some Instagram image attachments had no usable HTTPS URL.");
                }

                let reply;
                let productSearchTerms = "";
                try {
                    const generated = await generateReply(messageText, imageUrls);
                    reply = generated.reply;
                    productSearchTerms = generated.productSearchTerms;
                } catch (error) {
                    console.error(`Could not generate an AI reply for Instagram sender ${message.sender.id}:`, error);
                    reply = imageUrls.length > 0 ? IMAGE_ERROR_REPLY : REPLY_ERROR_TEXT;
                }

                try {
                    const myntraUrl = productSearchTerms
                        ? createMyntraSearchUrl(productSearchTerms)
                        : undefined;
                    await sendInstagramReply(entry.id, message.sender.id, reply, myntraUrl);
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
        case "google_ai_studio":
            return generateGoogleAIStudioReply(messageText, imageUrls);
        case "openrouter":
            return generateOpenRouterReply(messageText, imageUrls);
        case "static":
            return { reply: AUTO_REPLY_TEXT, productSearchTerms: "" };
        default:
            throw new Error(
                `Unsupported AI_PROVIDER "${AI_PROVIDER}". Use "google_ai_studio", "openrouter", or "static".`
            );
    }
}

async function generateGoogleAIStudioReply(messageText, imageUrls) {
    if (!GOOGLE_AI_STUDIO_API_KEY) {
        throw new Error("GOOGLE_AI_STUDIO_API_KEY is not configured.");
    }

    const imageDataUrls = await Promise.all(imageUrls.map(fetchInstagramImageDataUrl));
    const userParts = [
        {
            text: messageText || "Please describe the attached image(s)."
        },
        ...imageDataUrls.map(dataUrl => {
            const match = dataUrl.match(/^data:(image\/[^;]+);base64,([A-Za-z0-9+/=]+)$/);
            if (!match) {
                throw new Error("Could not prepare an Instagram image for Google AI Studio.");
            }
            return { inlineData: { mimeType: match[1], data: match[2] } };
        })
    ];
    const requestBody = {
        systemInstruction: {
            parts: [
                {
                    text:
                        "You are a helpful assistant replying to an Instagram direct message. " +
                        "Answer the sender's question directly and accurately. Be friendly and concise. " +
                        "When images are attached, describe only what is visible and answer questions " +
                        "about the image without guessing hidden details. If you do not know something, " +
                        "say so and ask a brief clarifying question. " +
                        (imageUrls.length
                            ? "For image messages, return only a JSON object with string fields " +
                              '"reply" and "productSearchTerms". Put the image description and answer in ' +
                              '"reply". Put concise product keywords based only on visible details in ' +
                              '"productSearchTerms"; use an empty string if no product is identifiable. ' +
                              "Do not claim an exact match from the image."
                            : "Keep your reply under 1000 characters.")
                }
            ]
        },
        contents: [{ role: "user", parts: userParts }]
    };

    if (imageUrls.length) {
        requestBody.generationConfig = { responseMimeType: "application/json" };
    }

    let response;
    for (let attempt = 0; attempt < 2; attempt++) {
        response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GOOGLE_AI_STUDIO_MODEL)}:generateContent`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "x-goog-api-key": GOOGLE_AI_STUDIO_API_KEY
                },
                signal: AbortSignal.timeout(60000),
                body: JSON.stringify(requestBody)
            }
        );

        if (response.ok) {
            break;
        }

        const errorDetails = await response.text();
        const retryableStatus = [429, 500, 502, 503, 504].includes(response.status);
        if (attempt === 0 && retryableStatus) {
            console.warn(`Google AI Studio returned ${response.status}; retrying once.`);
            await new Promise(resolve => setTimeout(resolve, 1000));
            continue;
        }

        throw new Error(`Google AI Studio request failed (${response.status}): ${errorDetails}`);
    }

    const result = await response.json();
    const reply = result.candidates?.[0]?.content?.parts
        ?.filter(part => typeof part.text === "string" && !part.thought)
        .map(part => part.text)
        .join("")
        .trim();

    if (!reply) {
        throw new Error("Google AI Studio returned an empty reply or blocked the request.");
    }

    if (imageUrls.length) {
        return parseImageAnalysis(reply);
    }

    return { reply: Array.from(reply).slice(0, 1000).join(""), productSearchTerms: "" };
}

async function generateOpenRouterReply(messageText, imageUrls) {
    if (!OPENROUTER_API_KEY) {
        throw new Error("OPENROUTER_API_KEY is not configured.");
    }

    const imageDataUrls = await Promise.all(imageUrls.map(fetchInstagramImageDataUrl));
    const userContent = imageUrls.length
        ? [
              {
                  type: "text",
                  text: messageText || "Please describe the attached image(s)."
              },
              ...imageDataUrls.map(url => ({
                  type: "image_url",
                  image_url: { url }
              }))
          ]
        : messageText;

    const requestBody = {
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
                    (imageUrls.length
                        ? "For image messages, return only a JSON object with string fields " +
                          '"reply" and "productSearchTerms". Put the image description and answer in ' +
                          '"reply". Put concise product keywords based only on visible details in ' +
                          '"productSearchTerms"; use an empty string if no product is identifiable. ' +
                          "Do not claim an exact match from the image."
                        : "Keep your reply under 1000 characters.")
            },
            { role: "user", content: userContent }
        ]
    };

    let response;
    for (let attempt = 0; attempt < 2; attempt++) {
        response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
            method: "POST",
            headers: {
                Authorization: `Bearer ${OPENROUTER_API_KEY}`,
                "Content-Type": "application/json",
                "X-Title": "Instagram DM Auto-Reply"
            },
            signal: AbortSignal.timeout(60000),
            body: JSON.stringify(requestBody)
        });

        if (response.ok) {
            break;
        }

        const errorDetails = await response.text();
        const retryableStatus = [422, 429, 502, 503, 504].includes(response.status);
        if (attempt === 0 && retryableStatus) {
            console.warn(`OpenRouter returned ${response.status}; retrying once.`);
            await new Promise(resolve => setTimeout(resolve, 1000));
            continue;
        }

        throw new Error(`OpenRouter request failed (${response.status}): ${errorDetails}`);
    }

    const result = await response.json();
    const reply = result.choices?.[0]?.message?.content;

    if (typeof reply !== "string" || !reply.trim()) {
        throw new Error("OpenRouter returned an empty reply.");
    }

    if (imageUrls.length) {
        return parseImageAnalysis(reply.trim());
    }

    return { reply: Array.from(reply.trim()).slice(0, 1000).join(""), productSearchTerms: "" };
}

function parseImageAnalysis(responseText) {
    let parsed;

    try {
        const start = responseText.indexOf("{");
        const end = responseText.lastIndexOf("}");
        if (start < 0 || end <= start) {
            throw new Error("No JSON object in response.");
        }
        parsed = JSON.parse(responseText.slice(start, end + 1));
    } catch (error) {
        const replyMatch = responseText.match(
            /(?:^|\n)\s*REPLY:\s*([\s\S]*?)(?=\n\s*PRODUCT_SEARCH_TERMS:|$)/i
        );
        const termsMatch = responseText.match(/(?:^|\n)\s*PRODUCT_SEARCH_TERMS:\s*(.+)$/im);
        if (replyMatch) {
            return {
                reply: Array.from(replyMatch[1].trim()).slice(0, 1000).join(""),
                productSearchTerms: (termsMatch?.[1] || "").trim().slice(0, 100)
            };
        }
        return {
            reply: Array.from(responseText.trim()).slice(0, 1000).join(""),
            productSearchTerms: ""
        };
    }

    return {
        reply:
            typeof parsed.reply === "string" && parsed.reply.trim()
                ? Array.from(parsed.reply.trim()).slice(0, 1000).join("")
                : Array.from(responseText).slice(0, 1000).join(""),
        productSearchTerms:
            typeof parsed.productSearchTerms === "string"
                ? parsed.productSearchTerms.replace(/\s+/g, " ").trim().slice(0, 100)
                : ""
    };
}

function createMyntraSearchUrl(searchTerms) {
    return `https://www.myntra.com/search?rawQuery=${encodeURIComponent(searchTerms.slice(0, 100))}`;
}

async function fetchInstagramImageDataUrl(imageUrl) {
    let url = new URL(imageUrl);

    for (let redirectCount = 0; redirectCount <= 3; redirectCount++) {
        const allowedHost = ALLOWED_IMAGE_HOSTS.some(
            host => url.hostname === host || url.hostname.endsWith(`.${host}`)
        );
        if (url.protocol !== "https:" || !allowedHost || url.username || url.password) {
            throw new Error("Instagram image URL is not from an allowed HTTPS host.");
        }

        const response = await fetch(url, {
            redirect: "manual",
            signal: AbortSignal.timeout(15000)
        });

        if (response.status >= 300 && response.status < 400) {
            const location = response.headers.get("location");
            if (!location) {
                throw new Error("Instagram image redirect did not include a location.");
            }
            url = new URL(location, url);
            continue;
        }

        if (!response.ok) {
            throw new Error(`Instagram image download failed (${response.status}).`);
        }

        const contentType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
        if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(contentType)) {
            throw new Error(`Instagram image has unsupported content type "${contentType}".`);
        }

        const contentLength = Number(response.headers.get("content-length"));
        if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_SIZE_BYTES) {
            throw new Error("Instagram image exceeds the 10 MB size limit.");
        }

        const reader = response.body?.getReader();
        if (!reader) {
            throw new Error("Instagram image response had no body.");
        }

        const chunks = [];
        let totalBytes = 0;
        while (true) {
            const { done, value } = await reader.read();
            if (done) {
                break;
            }

            totalBytes += value.byteLength;
            if (totalBytes > MAX_IMAGE_SIZE_BYTES) {
                await reader.cancel();
                throw new Error("Instagram image exceeds the 10 MB size limit.");
            }
            chunks.push(Buffer.from(value));
        }

        return `data:${contentType};base64,${Buffer.concat(chunks).toString("base64")}`;
    }

    throw new Error("Instagram image redirected too many times.");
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

async function sendInstagramReply(accountId, recipientId, text, myntraUrl) {
    if (!INSTAGRAM_ACCESS_TOKEN) {
        throw new Error("INSTAGRAM_ACCESS_TOKEN is not configured.");
    }

    if (!META_GRAPH_API_VERSION || !/^v\d+\.\d+$/.test(META_GRAPH_API_VERSION)) {
        throw new Error("Set META_GRAPH_API_VERSION to a currently supported Meta Graph API version.");
    }

    let message = { text };
    if (myntraUrl) {
        const linkText = `Shop on Myntra: ${myntraUrl}`;
        const linkTextLength = Array.from(linkText).length + 2;
        const templateText =
            linkTextLength <= 640
                ? `${Array.from(text).slice(0, 640 - linkTextLength).join("")}\n\n${linkText}`
                : Array.from(text).slice(0, 640).join("");

        message = {
            attachment: {
                type: "template",
                payload: {
                    template_type: "button",
                    text: templateText,
                    buttons: [{ type: "web_url", url: myntraUrl, title: "Shop on Myntra" }]
                }
            }
        };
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
                message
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
