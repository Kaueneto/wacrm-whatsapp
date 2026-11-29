import { describe, expect, it } from "vitest";
import type { Conversation } from "@/types";
import {
  applyInboxFilter,
  filterByAssignee,
  isAwaitingReply,
  isWindowClosing,
  parseInboxFilter,
} from "./inbox-filters";

const NOW = Date.parse("2026-10-16T12:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

function conv(id: string, patch: Partial<Conversation> = {}): Conversation {
  return {
    id,
    user_id: "u",
    contact_id: `c-${id}`,
    status: "open",
    unread_count: 0,
    last_message_at: ago(1),
    created_at: ago(2000),
    updated_at: ago(1),
    ...patch,
  };
}

describe("filterByAssignee", () => {
  const list = [
    conv("mine", { assigned_agent_id: "agent-1", last_inbound_at: ago(90) }),
    conv("colleague", { assigned_agent_id: "agent-2", last_inbound_at: ago(5) }),
    conv("queue", { last_inbound_at: ago(30) }),
    conv("closed", { assigned_agent_id: "agent-1", status: "closed" }),
  ];

  it("shows all assignees when cleared", () => {
    expect(filterByAssignee(list, null, "agent-1")).toBe(list);
  });

  it("filters by a chosen agent independently of the signed-in user", () => {
    expect(filterByAssignee(list, "agent-2", "agent-1").map(c => c.id)).toEqual(["colleague"]);
  });

  it("resolves my conversations from the current user and never matches without a session", () => {
    expect(filterByAssignee(list, "mine", "agent-1").map(c => c.id)).toEqual(["mine", "closed"]);
    expect(filterByAssignee(list, "mine")).toEqual([]);
  });

  it("separates unassigned conversations", () => {
    expect(filterByAssignee(list, "unassigned", "agent-1").map(c => c.id)).toEqual(["queue"]);
  });

  it("combines with waiting and status filters, keeping their ordering and the source intact", () => {
    const before = [...list];
    expect(filterByAssignee(applyInboxFilter(list, "waiting", NOW), "mine", "agent-1").map(c => c.id)).toEqual(["mine"]);
    expect(filterByAssignee(applyInboxFilter(list, "closed", NOW), "mine", "agent-1").map(c => c.id)).toEqual(["closed"]);
    expect(list).toEqual(before);
  });
});

describe("parseInboxFilter", () => {
  it("accepts every known filter and falls back to all", () => {
    expect(parseInboxFilter("waiting")).toBe("waiting");
    expect(parseInboxFilter("expiring")).toBe("expiring");
    expect(parseInboxFilter("bogus")).toBe("all");
    expect(parseInboxFilter(null)).toBe("all");
  });
});

describe("unstarted conversations", () => {
  it("keeps opening-only threads out of every queue filter, including after reload", () => {
    const draft = conv("draft", { last_message_at: undefined });
    const reloaded = JSON.parse(JSON.stringify(draft)) as Conversation;
    for (const filter of ["all", "open", "unassigned", "unread", "waiting", "expiring", "pending", "closed"] as const) {
      expect(applyInboxFilter([draft, reloaded], filter, NOW)).toEqual([]);
    }
    expect(draft.status).toBe("open");
  });
  it("enters the queue on the first inbound or outbound interaction and preserves older history", () => {
    const draft = conv("draft", { last_message_at: undefined });
    expect(applyInboxFilter([draft], "all", NOW)).toEqual([]);
    for (const activity of [{ last_message_at: ago(1) }, { last_inbound_at: ago(1) }, { last_reply_at: ago(1) }]) {
      expect(applyInboxFilter([{ ...draft, ...activity }], "all", NOW)).toHaveLength(1);
    }
    expect(applyInboxFilter([conv("history", { status: "closed" })], "closed", NOW)).toHaveLength(1);
  });
});

describe("isAwaitingReply", () => {
  it("is true when the customer spoke last", () => {
    expect(isAwaitingReply(conv("a", { last_inbound_at: ago(10) }))).toBe(true);
    expect(isAwaitingReply(conv("b", { last_inbound_at: ago(10), last_reply_at: ago(20) }))).toBe(true);
  });

  it("is false once someone replied, or the chat is closed", () => {
    expect(isAwaitingReply(conv("a", { last_inbound_at: ago(20), last_reply_at: ago(10) }))).toBe(false);
    expect(isAwaitingReply(conv("b", { status: "closed", last_inbound_at: ago(10) }))).toBe(false);
    expect(isAwaitingReply(conv("c"))).toBe(false);
  });

  it("does not use unread_count, which resets when anyone opens the chat", () => {
    expect(isAwaitingReply(conv("a", { unread_count: 3 }))).toBe(false);
    expect(isAwaitingReply(conv("b", { unread_count: 0, last_inbound_at: ago(5) }))).toBe(true);
  });
});

describe("isWindowClosing", () => {
  it("flags waiting chats whose 24 h window ends within 2 h", () => {
    expect(isWindowClosing(conv("a", { last_inbound_at: ago(23 * 60) }), NOW)).toBe(true);
    expect(isWindowClosing(conv("b", { last_inbound_at: ago(20 * 60) }), NOW)).toBe(false);
    expect(isWindowClosing(conv("c", { last_inbound_at: ago(25 * 60) }), NOW)).toBe(false);
  });

  it("ignores chats that already got a reply", () => {
    expect(
      isWindowClosing(conv("a", { last_inbound_at: ago(23 * 60), last_reply_at: ago(60) }), NOW),
    ).toBe(false);
  });
});

describe("applyInboxFilter", () => {
  const list = [
    conv("recent", { last_inbound_at: ago(5) }),
    conv("old", { last_inbound_at: ago(90), assigned_agent_id: "agent-1" }),
    conv("answered", { last_inbound_at: ago(60), last_reply_at: ago(30) }),
    conv("pending", { status: "pending", assigned_agent_id: "agent-1" }),
    conv("unread", { unread_count: 2, assigned_agent_id: "agent-1" }),
  ];

  it("lists waiting chats oldest first", () => {
    expect(applyInboxFilter(list, "waiting", NOW).map((c) => c.id)).toEqual(["old", "recent"]);
  });

  it("lists active chats nobody is assigned to, including pending chats", () => {
    const chats = [...list, conv("pending-queue", { status: "pending" }), conv("closed", { status: "closed" })];
    expect(applyInboxFilter(chats, "unassigned", NOW).map((c) => c.id)).toEqual(["recent", "answered", "pending-queue"]);
  });

  it("keeps the existing unread and status filters", () => {
    expect(applyInboxFilter(list, "unread", NOW).map((c) => c.id)).toEqual(["unread"]);
    expect(applyInboxFilter(list, "pending", NOW).map((c) => c.id)).toEqual(["pending"]);
    expect(applyInboxFilter(list, "all", NOW)).toBe(list);
  });

  it("does not reorder the caller's array", () => {
    const before = list.map((c) => c.id);
    applyInboxFilter(list, "waiting", NOW);
    expect(list.map((c) => c.id)).toEqual(before);
  });
});
