import { describe, expect, test } from "bun:test";
import { classifyRecurringOccurrences, filterUnpostedOccurrences, recurringOccurrenceKey, recurringOccurrenceKeyFromTerms } from "./recurring-occurrence";

describe("recurring occurrence identity", () => {
  test("is stable across mutable presentation fields", () => {
    const a = recurringOccurrenceKey({templateId:"rent",date:"2027-01-31",walletId:"w",kind:"expense",amountMinor:12345});
    const b = recurringOccurrenceKey({templateId:"rent",date:"2027-01-31",walletId:"w",kind:"expense",amountMinor:999});
    expect(a).toBe(b);
    expect(recurringOccurrenceKeyFromTerms({id:"rent",walletId:"w",kind:"expense"},"2027-01-31")).toBe(a);
  });

  test("filters already posted and duplicate projected rows without mutating input", () => {
    const rows = [
      {templateId:"rent",date:"2027-01-31",walletId:"w",kind:"expense" as const,amountMinor:12345},
      {templateId:"rent",date:"2027-01-31",walletId:"w",kind:"expense" as const,amountMinor:12345},
      {templateId:"rent",date:"2027-02-28",walletId:"w",kind:"expense" as const,amountMinor:12345},
    ];
    const snapshot = JSON.stringify(rows);
    const posted = new Set([recurringOccurrenceKey(rows[2])]);
    expect(filterUnpostedOccurrences(rows, posted)).toEqual([rows[0]]);
    expect(JSON.stringify(rows)).toBe(snapshot);
  });

  test("fails closed on malformed identity inputs", () => {
    expect(() => recurringOccurrenceKey({templateId:"",date:"2027-01-31",walletId:"w",kind:"expense",amountMinor:1})).toThrow();
    expect(() => recurringOccurrenceKey({templateId:"x",date:"2027-02-30",walletId:"w",kind:"expense",amountMinor:1})).toThrow();
    expect(() => recurringOccurrenceKey({templateId:"x",date:"2027-01-31",walletId:"w",kind:"expense",amountMinor:0})).toThrow();
    expect(() => recurringOccurrenceKey({templateId:"x",date:"2028-02-29",walletId:"w",kind:"expense",amountMinor:1})).not.toThrow();
  });

  test("rejects blank identifiers and unknown kinds after trimming", () => {
    expect(() => recurringOccurrenceKey({
      templateId:"  ",
      date:"2027-03-01",
      walletId:"w",
      kind:"income",
      amountMinor:1,
    })).toThrow();
    expect(() => recurringOccurrenceKey({
      templateId:"x",
      date:"2027-03-01",
      walletId:"w",
      kind:"transfer" as any,
      amountMinor:1,
    })).toThrow();
  });

  test("rejects non-finite monetary values", () => {
    for (const amountMinor of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() => recurringOccurrenceKey({
        templateId:"x",
        date:"2027-03-01",
        walletId:"w",
        kind:"income",
        amountMinor,
      })).toThrow();
    }
  });

  test("rejects unsafe monetary integers while preserving valid boundary values", () => {
    expect(() => recurringOccurrenceKey({
      templateId:"x",
      date:"2027-03-01",
      walletId:"w",
      kind:"income",
      amountMinor:Number.MAX_SAFE_INTEGER + 1,
    })).toThrow();
    expect(() => recurringOccurrenceKey({
      templateId:"x",
      date:"2027-03-01",
      walletId:"w",
      kind:"income",
      amountMinor:Number.MAX_SAFE_INTEGER,
    })).not.toThrow();
  });

  test("fails closed when filtering contains a malformed projected row", () => {
    const valid = {templateId:"rent",date:"2027-04-30",walletId:"w",kind:"expense" as const,amountMinor:1};
    const malformed = {templateId:"",date:"2027-04-30",walletId:"w",kind:"expense" as const,amountMinor:1};
    expect(() => filterUnpostedOccurrences([valid, malformed], new Set())).toThrow();
  });

  test("canonicalizes surrounding whitespace in stable identifiers", () => {
    const spaced = recurringOccurrenceKey({
      templateId:"  rent  ",
      date:"2027-01-31",
      walletId:"  w  ",
      kind:"expense",
      amountMinor:1,
    });
    const normalized = recurringOccurrenceKey({
      templateId:"rent",
      date:"2027-01-31",
      walletId:"w",
      kind:"expense",
      amountMinor:1,
    });
    expect(spaced).toBe(normalized);
  });


  test("fails closed when deriving an occurrence key from invalid terms", () => {
    expect(() => recurringOccurrenceKeyFromTerms({ id: " ", walletId: "w", kind: "income" }, "2027-05-01")).toThrow();
    expect(() => recurringOccurrenceKeyFromTerms({ id: "x", walletId: " ", kind: "income" }, "2027-05-01")).toThrow();
    expect(() => recurringOccurrenceKeyFromTerms({ id: "x", walletId: "w", kind: "transfer" as any }, "2027-05-01")).toThrow();
  });
  test("escapes reserved separators in stable identifiers", () => {
    const a = recurringOccurrenceKey({ templateId: "a|b", date: "2027-06-01", walletId: "w", kind: "income", amountMinor: 1 });
    const b = recurringOccurrenceKey({ templateId: "a", date: "2027-06-01", walletId: "b|w", kind: "income", amountMinor: 1 });
    expect(a).not.toBe(b);
  });

  test("filters posted rows using the escaped identity without collisions", () => {
    const rows = [
      {templateId:"a|b",date:"2027-07-01",walletId:"w",kind:"income" as const,amountMinor:1},
      {templateId:"a",date:"2027-07-01",walletId:"b|w",kind:"income" as const,amountMinor:1},
    ];
    const posted = new Set([recurringOccurrenceKey(rows[0])]);
    expect(filterUnpostedOccurrences(rows, posted)).toEqual([rows[1]]);
  });

  test("is deterministic across repeated filtering without mutating the posted set", () => {
    const rows = [
      {templateId:"rent",date:"2027-08-31",walletId:"w",kind:"expense" as const,amountMinor:1},
      {templateId:"rent",date:"2027-09-30",walletId:"w",kind:"expense" as const,amountMinor:1},
    ];
    const posted = new Set([recurringOccurrenceKey(rows[0])]);
    const before = [...posted];
    const first = filterUnpostedOccurrences(rows, posted);
    const second = filterUnpostedOccurrences(rows, posted);
    expect(first).toEqual([rows[1]]);
    expect(second).toEqual(first);
    expect([...posted]).toEqual(before);
  });
  test("prevents a second posting when a concurrent refresh observes a committed occurrence", () => {
    const row = {templateId:"rent",date:"2027-10-31",walletId:"w",kind:"expense" as const,amountMinor:12345};
    const key = recurringOccurrenceKey(row);
    const posted = new Set<string>();
    const first = filterUnpostedOccurrences([row], posted);
    expect(first).toEqual([row]);

    // Another tab or a completed write has committed before the caller posts its preview.
    posted.add(key);
    expect(filterUnpostedOccurrences(first, posted)).toEqual([]);
    expect(filterUnpostedOccurrences([row], posted)).toEqual([]);
    expect(first).toEqual([row]);
  });

  test("distinguishes occurrences across wallets, directions and dates", () => {
    const row = {templateId:"rent",date:"2027-11-30",walletId:"w",kind:"expense" as const,amountMinor:100};
    const rows = [
      row,
      {...row,walletId:"other"},
      {...row,kind:"income" as const},
      {...row,date:"2027-12-30"},
    ];
    expect(new Set(rows.map(recurringOccurrenceKey)).size).toBe(rows.length);
    expect(filterUnpostedOccurrences(rows, new Set([recurringOccurrenceKey(row)]))).toEqual(rows.slice(1));
  });

  test("rejects malformed rows even when posted keys contain that row", () => {
    const malformed = {templateId:" ",date:"2027-12-31",walletId:"w",kind:"expense" as const,amountMinor:1};
    expect(() => filterUnpostedOccurrences([malformed], new Set(["anything"]))).toThrow();
  });

});

describe("recurring occurrence status", () => {
  const row = {templateId:"rent",date:"2027-01-01",walletId:"w",kind:"expense" as const,amountMinor:100};
  test("classifies missed, due, upcoming and posted rows without duplicates", () => {
    const rows = [row, {...row,date:"2027-02-01"}, {...row,date:"2027-03-01"}, {...row,date:"2027-04-01"}, row];
    const posted = new Set([recurringOccurrenceKey(rows[0])]);
    const before = JSON.stringify(rows);
    expect(classifyRecurringOccurrences(rows, posted, "2027-03-01").map(item => item.status)).toEqual(["posted","overdue","due","upcoming"]);
    expect(JSON.stringify(rows)).toBe(before);
    expect(posted.size).toBe(1);
  });
  test("rejects invalid reference dates and malformed duplicate rows", () => {
    expect(() => classifyRecurringOccurrences([row], new Set(), "2027-02-29")).toThrow();
    expect(() => classifyRecurringOccurrences([row,{...row,amountMinor:0}], new Set(), "2027-02-01")).toThrow();
  });
});
