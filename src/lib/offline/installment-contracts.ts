/** Pure local-sale installment contracts. Amounts are integer minor units; dates are calendar dates. */
export type InstallmentTerms = {
  customerId: string;
  customerContactId?: string;
  saleId: string;
  saleMinor: number;
  downPaymentMinor: number;
  markupBps: number;
  installmentCount: number;
  cadence: "weekly" | "monthly";
  firstDueDate: string;
};
type Dated = { id: string; date: string };
export type InstallmentCommand = Dated & (
  | { kind: "payment"; amountMinor: number }
  | { kind: "reversal"; paymentId: string }
  | { kind: "edit"; terms: InstallmentTerms }
  | { kind: "cancel" }
);
export type InstallmentPlan = {
  id: string;
  createdDate: string;
  createCommandId: string;
  terms: InstallmentTerms;
  commands: InstallmentCommand[];
};
export type InstallmentRow = {
  id: string;
  dueDate: string;
  amountMinor: number;
  paidMinor: number;
  balanceMinor: number;
  status: "paid" | "overdue" | "due" | "upcoming" | "cancelled";
};
const fail = (message: string): never => { throw new Error(message); };
const asObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : fail("Invalid installment record");
const id = (value: unknown): string =>
  typeof value === "string" && value.trim() === value && value.length > 0 && value.length <= 160
    ? value : fail("Invalid installment identifier");
function integer(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max
    ? value : fail("Invalid or out-of-range installment amount or count");
}
function date(value: unknown): string {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) {
    return fail("Expected a calendar date in YYYY-MM-DD format");
  }
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? value : fail("Invalid installment calendar date");
}
export function isInstallmentContactId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function installmentCustomerKey(terms: Pick<InstallmentTerms, "customerId" | "customerContactId">): string {
  return terms.customerContactId ? "contact:" + terms.customerContactId : "manual:" + terms.customerId;
}

function termsOf(value: unknown): InstallmentTerms {
  const t = asObject(value);
  const contactId = t.customerContactId;
  if (contactId !== undefined && !isInstallmentContactId(contactId)) return fail("Invalid installment contact");
  return {
    ...(contactId === undefined ? {} : { customerContactId: contactId.toLowerCase() }),
    customerId: id(t.customerId), saleId: id(t.saleId), saleMinor: integer(t.saleMinor, 1),
    downPaymentMinor: integer(t.downPaymentMinor, 0), markupBps: integer(t.markupBps, 0),
    installmentCount: integer(t.installmentCount, 1, 600),
    cadence: t.cadence === "monthly" || t.cadence === "weekly"
      ? t.cadence : fail("Unsupported installment cadence"),
    firstDueDate: date(t.firstDueDate),
  };
}
function calculate(t: InstallmentTerms) {
  const principalMinor = integer(t.saleMinor - t.downPaymentMinor, 1);
  const markup = (BigInt(t.saleMinor) * BigInt(t.markupBps) + 5000n) / 10000n;
  const exactTotal = BigInt(principalMinor) + markup;
  const exactGross = BigInt(t.saleMinor) + markup;
  if (exactGross > BigInt(Number.MAX_SAFE_INTEGER)) return fail("Installment agreement is too large");
  const totalMinor = Number(exactTotal);
  if (t.installmentCount > totalMinor) return fail("Each installment must be at least one minor unit");
  return { principalMinor, markupMinor: Number(markup), grossAgreementMinor: Number(exactGross), totalMinor };
}
function due(first: string, cadence: InstallmentTerms["cadence"], offset: number) {
  const [year, month, day] = first.split("-").map(Number);
  const d = cadence === "weekly"
    ? new Date(Date.UTC(year, month - 1, day + offset * 7))
    : new Date(Date.UTC(year, month - 1 + offset, Math.min(
      day, new Date(Date.UTC(year, month + offset, 0)).getUTCDate(),
    )));
  return date(d.toISOString().split("T")[0]);
}
function validateTerms(terms: InstallmentTerms) {
  const totals = calculate(terms);
  due(terms.firstDueDate, terms.cadence, terms.installmentCount - 1);
  return totals;
}
function commandOf(value: unknown): InstallmentCommand {
  const c = asObject(value);
  const D = { id: id(c.id), date: date(c.date) };
  switch (c.kind) {
    case "payment": return { ...D, kind: c.kind, amountMinor: integer(c.amountMinor, 1) };
    case "reversal": return { ...D, kind: c.kind, paymentId: id(c.paymentId) };
    case "edit": return { ...D, kind: c.kind, terms: termsOf(c.terms) };
    case "cancel": return { ...D, kind: c.kind };
    default: return fail("Unknown installment command");
  }
}
export function createInstallmentPlan(
  value: InstallmentTerms & { id: string; createdDate: string },
  commandId: string,
): InstallmentPlan {
  const terms = termsOf(value);
  const createdDate = date(value.createdDate);
  if (terms.firstDueDate < createdDate) return fail("First due date precedes the plan");
  validateTerms(terms);
  return { id: id(value.id), createdDate, createCommandId: id(commandId), terms, commands: [] };
}
type Replay = {
  terms: InstallmentTerms;
  paidMinor: number;
  cancelled: boolean;
  hasPayment: boolean;
  lastDate: string;
  payments: Map<string, { amount: number; reversed: boolean }>;
};
function initial(plan: InstallmentPlan): Replay {
  return {
    terms: plan.terms, paidMinor: 0, cancelled: false, hasPayment: false,
    lastDate: plan.createdDate, payments: new Map(),
  };
}
function observe(s: Replay, c: InstallmentCommand) {
  if (c.date < s.lastDate) return fail("Installment history dates cannot move backwards");
  if (s.cancelled) return fail("The installment plan is cancelled");
  switch (c.kind) {
    case "payment": {
      if (c.amountMinor > calculate(s.terms).totalMinor - s.paidMinor) return fail("Payment exceeds balance");
      s.paidMinor += c.amountMinor;
      s.hasPayment = true;
      s.payments.set(c.id, { amount: c.amountMinor, reversed: false });
      break;
    }
    case "reversal": {
      const payment = s.payments.get(c.paymentId);
      if (!payment || payment.reversed) return fail("Payment was not found or is already reversed");
      s.paidMinor -= payment.amount;
      payment.reversed = true;
      break;
    }
    case "edit":
      if (s.hasPayment) return fail("Terms cannot be edited after payment activity");
      if (c.terms.customerId !== s.terms.customerId || c.terms.customerContactId !== s.terms.customerContactId || c.terms.saleId !== s.terms.saleId) {
        return fail("Customer and sale cannot be changed in place");
      }
      if (c.terms.firstDueDate < c.date) return fail("Revised schedule must not start before the edit date");
      validateTerms(c.terms);
      s.terms = c.terms;
      break;
    case "cancel":
      if (s.paidMinor !== 0) return fail("Reverse active payments before cancelling");
      s.cancelled = true;
      break;
  }
  s.lastDate = c.date;
}
export function decodeInstallmentPlan(value: unknown): InstallmentPlan {
  const o = asObject(value);
  const plan = createInstallmentPlan({ ...termsOf(o.terms), id: id(o.id), createdDate: date(o.createdDate) }, id(o.createCommandId));
  if (!Array.isArray(o.commands)) return fail("Missing installment history");
  const commands = new Set([plan.createCommandId]);
  const s = initial(plan);
  for (const raw of o.commands) {
    const c = commandOf(raw);
    if (commands.has(c.id)) return fail("Duplicate command in stored installment history");
    observe(s, c);
    commands.add(c.id);
    plan.commands.push(c);
  }
  return plan;
}
export function applyInstallmentCommand(plan: InstallmentPlan, command: InstallmentCommand): InstallmentPlan {
  const valid = decodeInstallmentPlan(plan);
  const c = commandOf(command);
  if (valid.createCommandId === c.id) return fail("Command identifier already used for creation");
  const previous = valid.commands.find(entry => entry.id === c.id);
  if (previous) {
    if (JSON.stringify(previous) !== JSON.stringify(c)) return fail("Command identifier conflict");
    return valid;
  }
  const s = initial(valid);
  for (const entry of valid.commands) observe(s, entry);
  observe(s, c);
  return { ...valid, commands: [...valid.commands, c] };
}
export function summarizeInstallmentPlan(plan: InstallmentPlan, asOf: string) {
  const valid = decodeInstallmentPlan(plan);
  const snapshot = date(asOf);
  if (snapshot < valid.createdDate) return fail("Snapshot predates installment creation");
  const s = initial(valid);
  for (const c of valid.commands) {
    if (c.date > snapshot) break;
    observe(s, c);
  }
  const t = s.terms;
  const totals = calculate(t);
  const divisor = BigInt(t.installmentCount);
  const exact = BigInt(totals.totalMinor);
  const regular = Number(exact / divisor);
  const extra = Number(exact % divisor);
  let unallocated = s.paidMinor;
  let currentMinor = 0;
  let overdueMinor = 0;
  const schedule: InstallmentRow[] = Array.from({ length: t.installmentCount }, (_, i) => {
    const dueDate = due(t.firstDueDate, t.cadence, i);
    const amountMinor = regular + (i === t.installmentCount - 1 ? extra : 0);
    const paidMinor = Math.min(amountMinor, unallocated);
    unallocated -= paidMinor;
    const balanceMinor = s.cancelled ? 0 : amountMinor - paidMinor;
    if (dueDate === snapshot) currentMinor += balanceMinor;
    if (dueDate < snapshot) overdueMinor += balanceMinor;
    const status = s.cancelled ? "cancelled" : balanceMinor === 0 ? "paid"
      : dueDate < snapshot ? "overdue" : dueDate === snapshot ? "due" : "upcoming";
    return { id: valid.id + ":" + (i + 1), dueDate, amountMinor, paidMinor, balanceMinor, status };
  });
  const balanceMinor = s.cancelled ? 0 : totals.totalMinor - s.paidMinor;
  const status: "cancelled" | "paid" | "active" = s.cancelled ? "cancelled" : balanceMinor === 0 ? "paid" : "active";
  return {
    ...totals, terms: t, status, paidMinor: s.paidMinor, balanceMinor,
    dueMinor: currentMinor + overdueMinor, overdueMinor, currentMinor, schedule,
  };
}
