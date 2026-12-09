import { describe, expect, test } from "bun:test";
import { filterUnpostedOccurrences, recurringOccurrenceKey, recurringOccurrenceKeyFromTerms } from "./recurring-occurrence";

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

  test("fails closed when filtering contains a malformed projected row", () => {    const valid = {templateId:"rent",date:"2027-04-30",walletId:"w",kind:"expense" as const,amountMinor:1};    const malformed = {templateId:"",date:"2027-04-30",walletId:"w",kind:"expense" as const,amountMinor:1};    expect(() => filterUnpostedOccurrences([valid, malformed], new Set())).toThrow();  });  test("canonicalizes surrounding whitespace in stable identifiers", () => {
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
});
