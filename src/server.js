
const express = require("express");
const crypto = require("crypto");
require("dotenv").config();

const app = express();

const PORT = process.env.PORT || 3000;
const VERIFY_TOKEN = process.env.INSTAGRAM_VERIFY_TOKEN;
const APP_SECRET = process.env.INSTAGRAM_APP_SECRET;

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
    console.log(JSON.stringify(payload, null, 2));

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

            if (message.message) {
                console.log("New Instagram Message:");

                console.log({
                    senderId: message.sender?.id,
                    recipientId: message.recipient?.id,
                    message: message.message.text,
                    timestamp: message.timestamp
                });

                // TODO: Add automatic Instagram DM reply here.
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

app.listen(PORT, () => {
    console.log(`Instagram Webhook Server running on port ${PORT}`);
    console.log(`Webhook URL: http://localhost:${PORT}/webhook/instagram`);
});
