// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseWhatsAppWebhook } from "./parser";

describe("parseWhatsAppWebhook", () => {
  it("normalizes inbound text messages with contact names", () => {
    const parsed = parseWhatsAppWebhook({
      object: "whatsapp_business_account",
      entry: [
        {
          id: "WABA",
          changes: [
            {
              field: "messages",
              value: {
                messaging_product: "whatsapp",
                contacts: [{ wa_id: "919999999999", profile: { name: "Rahul" } }],
                messages: [
                  {
                    id: "wamid.text1",
                    from: "919999999999",
                    timestamp: "1700000000",
                    type: "text",
                    text: { body: "  TODAY  " },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    expect(parsed.statuses).toEqual([]);
    expect(parsed.messages).toHaveLength(1);
    expect(parsed.messages[0]).toMatchObject({
      from: "919999999999",
      waMessageId: "wamid.text1",
      messageType: "text",
      text: "TODAY",
      mediaId: null,
      contactName: "Rahul",
    });
  });

  it("extracts image media ids and captions", () => {
    const parsed = parseWhatsAppWebhook({
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                messages: [
                  {
                    id: "wamid.img1",
                    from: "15551234567",
                    type: "image",
                    image: {
                      id: "media-123",
                      mime_type: "image/jpeg",
                      caption: "my prescription",
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    expect(parsed.messages[0]).toMatchObject({
      messageType: "image",
      text: "my prescription",
      mediaId: "media-123",
      mediaMimeType: "image/jpeg",
    });
  });

  it("does not download documents but keeps their caption", () => {
    const parsed = parseWhatsAppWebhook({
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                messages: [
                  {
                    id: "wamid.doc1",
                    from: "15551234567",
                    type: "document",
                    document: {
                      id: "doc-media",
                      caption: "scan",
                      mime_type: "application/pdf",
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    expect(parsed.messages[0]).toMatchObject({
      messageType: "document",
      text: "scan",
      mediaId: null,
    });
  });

  it("maps interactive button replies and button messages to their ids", () => {
    const parsed = parseWhatsAppWebhook({
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                messages: [
                  {
                    id: "wamid.btn1",
                    from: "15551234567",
                    type: "interactive",
                    interactive: {
                      type: "button_reply",
                      button_reply: { id: "TAKEN", title: "Yes" },
                    },
                  },
                  {
                    id: "wamid.btn2",
                    from: "15551234567",
                    type: "button",
                    button: { payload: "CONFIRM", text: "Confirm" },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    expect(parsed.messages.map((m) => m.text)).toEqual(["TAKEN", "CONFIRM"]);
  });

  it("extracts delivery status updates and ignores non-message fields", () => {
    const parsed = parseWhatsAppWebhook({
      entry: [
        {
          changes: [
            { field: "account_update", value: { messages: [{ id: "ignored" }] } },
            {
              field: "messages",
              value: {
                statuses: [
                  {
                    id: "wamid.out1",
                    status: "delivered",
                    recipient_id: "15551234567",
                    timestamp: "1700000001",
                  },
                  {
                    id: "wamid.out2",
                    status: "failed",
                    errors: [{ code: 131047 }],
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    expect(parsed.messages).toEqual([]);
    expect(parsed.statuses).toHaveLength(2);
    expect(parsed.statuses[0]).toMatchObject({
      waMessageId: "wamid.out1",
      status: "delivered",
    });
    expect(parsed.statuses[1]?.errors).toEqual([{ code: 131047 }]);
  });

  it("returns empty arrays for malformed payloads", () => {
    expect(parseWhatsAppWebhook(null)).toEqual({ messages: [], statuses: [] });
    expect(parseWhatsAppWebhook({ entry: "bad" })).toEqual({
      messages: [],
      statuses: [],
    });
  });
});
