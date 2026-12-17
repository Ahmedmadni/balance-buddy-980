import { emptyLedger, ledgerBalances, type LocalLedger } from "../../src/lib/offline/ledger";
import { prepareReviewedRecurringPosting, type ReviewedRecurringOccurrence } from "../../src/lib/offline/recurring-posting";
import { projectRecurringEntries, type RecurringTerms } from "../../src/lib/offline/recurring-projection";

const date = "2027-01-01", createdAt = date + "T00:00:00Z";
const wallet = { id: "demo-wallet", name: "محفظة وهمية", openingMinor: 100_000, createdAt };
let ledger: LocalLedger = { ...emptyLedger(), wallets: [wallet] };
let reviewed: ReviewedRecurringOccurrence | undefined;

const byId = (id: string) => document.getElementById(id)!;
const amount = byId("amount") as HTMLInputElement;
const review = byId("review") as HTMLButtonElement;
const confirm = byId("confirm") as HTMLButtonElement;
const message = (text: string) => { byId("message").textContent = text; };
function terms(): RecurringTerms {
  if (!amount.checkValidity()) throw new Error("أدخل مبلغًا صحيحًا من ١ إلى ١٬٠٠٠ ريال.");
  return { id: "demo-monthly-expense", walletId: wallet.id, kind: "expense",
    amountMinor: amount.valueAsNumber * 100, note: "مصروف شهري وهمي", firstDue: date, frequency: "monthly" };
}

review.addEventListener("click", () => {
  try {
    reviewed = projectRecurringEntries(ledger, terms(), date, date)[0];
    byId("reviewed").textContent = "المبلغ الذي راجعته: " + reviewed.amountMinor / 100 + " ريال.";
    confirm.disabled = false;
    message("راجع المبلغ ثم أكد التسجيل.");
  } catch (error) {
    reviewed = undefined;
    byId("reviewed").textContent = "لم تتم المراجعة.";
    confirm.disabled = true;
    message((error as Error).message);
  }
});

confirm.addEventListener("click", async () => {
  if (confirm.disabled || !reviewed) return;
  confirm.disabled = true;
  review.disabled = true;
  try {
    const current = terms();
    amount.disabled = true;
    const result = await prepareReviewedRecurringPosting(ledger, current, reviewed, date, createdAt);
    ledger = result.ledger;
    byId("count").textContent = String(ledger.entries.length);
    byId("balance").textContent = String(ledgerBalances(ledger).totalMinor / 100);
    message(result.alreadyPosted ? "العملية مسجلة بالفعل. لم يتغير الرصيد." : "تم تسجيل العملية التجريبية.");
  } catch (error) {
    message((error as Error).message);
  } finally {
    amount.disabled = false;
    review.disabled = false;
    confirm.disabled = false;
  }
});
